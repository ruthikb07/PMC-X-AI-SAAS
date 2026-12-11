import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import { hashPassword } from "better-auth/crypto";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import { access } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import {
  audit,
  identity,
  passwordSession,
  sessionNeedsMfa,
  projectAccess,
  transaction,
} from "./access.ts";
import { pool } from "./config.ts";
import {
  deliverToLocalMailbox,
  resendConfig,
  sendEmail,
} from "./email-delivery.ts";
export { consumeLastRecoveryTokenForTest } from "./email-delivery.ts";
import { qualityOperation } from "./quality-operation.ts";

const id = z.uuid();
const mfaCodeSchema = z.strictObject({
  code: z.string().trim().min(6).max(20),
});
const recoveryRequestSchema = z.strictObject({
  email: z.string().trim().email().max(254),
});
const recoveryConfirmSchema = z.strictObject({
  token: z.string().trim().min(20).max(200),
  newPassword: z.string().min(12).max(256),
});

function recoveryWebhook() {
  const raw = process.env.COS_RECOVERY_WEBHOOK_URL?.trim();
  if (!raw) return null;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  const signingKey = process.env.COS_RECOVERY_WEBHOOK_SECRET;
  const localHttp =
    url?.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    !url ||
    (url.protocol !== "https:" && !localHttp) ||
    url.username ||
    url.password ||
    !signingKey ||
    Buffer.byteLength(signingKey.trim()) < 32 ||
    signingKey === process.env.BETTER_AUTH_SECRET
  ) {
    throw new ServiceUnavailableException(
      "Password recovery delivery configuration is invalid.",
    );
  }
  return { url, signingKey };
}

type RecoveryWebhookConfig = NonNullable<ReturnType<typeof recoveryWebhook>>;

function recoveryProviders() {
  const webhook = recoveryWebhook();
  const resend = resendConfig();
  if (!webhook && !resend && process.env.NODE_ENV === "production")
    throw new ServiceUnavailableException(
      "Password recovery delivery provider is not configured.",
    );
  return { webhook, resend };
}

// Migration 098 has one remote delivery mode. Tag new Resend envelopes so retries
// keep their original transport. Existing untagged ciphertext belongs to the webhook or mailbox.
const resendEnvelope = "resend:";

async function sendRecoveryWebhook(
  webhook: RecoveryWebhookConfig,
  payload: Record<string, unknown>,
): Promise<{
  delivered: boolean;
  httpStatus: number | null;
  errorCode: string | null;
}> {
  const body = JSON.stringify(payload);
  const headers = {
    "content-type": "application/json",
    "x-cos-recovery-signature": createHmac("sha256", webhook.signingKey)
      .update(body)
      .digest("hex"),
  };
  let res: Response;
  try {
    res = await fetch(webhook.url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return {
      delivered: false,
      httpStatus: null,
      errorCode:
        name === "TimeoutError" || name === "AbortError"
          ? "webhook_timeout"
          : "webhook_unreachable",
    };
  }
  if (!res.ok) {
    return {
      delivered: false,
      httpStatus: res.status,
      errorCode: "webhook_http_error",
    };
  }
  return {
    delivered: true,
    httpStatus: res.status,
    errorCode: null,
  };
}

async function expireStaleRecoveryDeliveries(
  db: {
    query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
  },
  scope?: { companyId: string } | { userId: string },
) {
  const predicate = scope
    ? " AND " +
      ("companyId" in scope ? companyRecoveryAccess("$1") : "d.user_id=$1")
    : "";
  await db.query(
    `WITH expired AS (
       UPDATE identity_recovery_deliveries d
       SET status='expired',
           token_ciphertext=NULL,
           last_error_code=COALESCE(last_error_code, 'expired_before_delivery'),
           updated_at=clock_timestamp()
       WHERE status IN ('pending', 'failed', 'dispatching') AND expires_at <= clock_timestamp() ${predicate}
       RETURNING token_id
     )
     UPDATE identity_recovery_tokens t
     SET used_at=COALESCE(t.used_at, clock_timestamp())
     FROM expired e
     WHERE t.id=e.token_id`,
    scope ? ["companyId" in scope ? scope.companyId : scope.userId] : [],
  );
}

// A normal provider call has a 2.5 second timeout. Preserve live claims while allowing
// another worker to recover a process crash using the original delivery ID.
const claimableRecoveryDelivery = `(d.status IN ('pending', 'failed') OR
  (d.status='dispatching' AND d.last_attempt_at <= clock_timestamp() - interval '1 minute'))`;

function companyRecoveryAccess(companyParameter: "$1" | "$2") {
  return `(d.user_id IN (SELECT owner_id FROM companies WHERE id=${companyParameter})
    OR EXISTS (
      SELECT 1 FROM members m JOIN projects p ON p.id=m.project_id
      WHERE p.company_id=${companyParameter} AND m.user_id=d.user_id AND m.revoked_at IS NULL
    ))`;
}

async function attemptRecoveryDelivery(
  deliveryId: string,
  { webhook, resend }: ReturnType<typeof recoveryProviders>,
  companyId?: string,
): Promise<"delivered" | "failed" | "skipped"> {
  const claimed = await transaction(async (db) => {
    const row = (
      await db.query(
        `SELECT d.id, d.token_id, d.user_id, d.email, d.delivery_mode,
                d.token_ciphertext, d.expires_at, t.created_at AS token_created_at,
                (d.expires_at <= clock_timestamp()) AS expired_now
         FROM identity_recovery_deliveries d
         JOIN identity_recovery_tokens t ON t.id=d.token_id
         WHERE d.id=$1 AND ${claimableRecoveryDelivery}
           ${companyId ? "AND " + companyRecoveryAccess("$2") : ""}
         FOR UPDATE OF d`,
        companyId ? [deliveryId, companyId] : [deliveryId],
      )
    ).rows[0] as
      | {
          id: string;
          token_id: string;
          user_id: string;
          email: string;
          delivery_mode: string;
          token_ciphertext: string | null;
          expires_at: string;
          token_created_at: string;
          expired_now: boolean;
        }
      | undefined;
    if (!row) return null;
    if (row.expired_now || !row.token_ciphertext) {
      await db.query(
        `UPDATE identity_recovery_deliveries
         SET status='expired',
             token_ciphertext=NULL,
             last_error_code=COALESCE(last_error_code, 'expired_before_delivery'),
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [deliveryId],
      );
      await db.query(
        `UPDATE identity_recovery_tokens
         SET used_at=COALESCE(used_at, clock_timestamp())
         WHERE id=$1`,
        [row.token_id],
      );
      return null;
    }
    const claim = await db.query(
      `UPDATE identity_recovery_deliveries
       SET status='dispatching',
           attempts=attempts+1,
           last_attempt_at=clock_timestamp(),
           updated_at=clock_timestamp()
       WHERE id=$1 RETURNING attempts`,
      [deliveryId],
    );
    return { ...row, attempt: claim.rows[0].attempts };
  });

  if (!claimed) return "skipped";

  let delivered = false;
  let httpStatus: number | null = null;
  let errorCode: string | null = "dispatch_failed";

  try {
    const encrypted = String(claimed.token_ciphertext);
    const isResend = encrypted.startsWith(resendEnvelope);
    const plainToken = decryptSecret(
      isResend ? encrypted.slice(resendEnvelope.length) : encrypted,
    );
    if (claimed.delivery_mode === "local-mailbox") {
      ({ delivered, httpStatus, errorCode } = deliverToLocalMailbox(
        claimed.email,
        plainToken,
      ));
    } else if (isResend && resend) {
      ({ delivered, httpStatus, errorCode } = await sendEmail(
        resend,
        {
          to: claimed.email,
          subject: "Construction OS password recovery",
          text: `Enter this one-time token on the Construction OS password recovery screen to reset your password. It expires in 15 minutes.\n\n${plainToken}`,
        },
        claimed.id,
      ));
    } else if (!isResend && webhook) {
      ({ delivered, httpStatus, errorCode } = await sendRecoveryWebhook(
        webhook,
        {
          channel: "password_recovery",
          deliveryId: claimed.id,
          email: String(claimed.email),
          token: plainToken,
          expiresAt: claimed.expires_at,
        },
      ));
    } else {
      errorCode = "provider_unconfigured";
    }
  } catch {
    delivered = false;
    httpStatus = null;
    errorCode = "unexpected_dispatch_error";
  }

  return transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 903))", [
      claimed.user_id,
    ]);
    const activeClaim = await db.query(
      `SELECT id FROM identity_recovery_deliveries
       WHERE id=$1 AND status='dispatching' AND attempts=$2
         AND expires_at > clock_timestamp() FOR UPDATE`,
      [deliveryId, claimed.attempt],
    );
    if (!activeClaim.rowCount) return "skipped" as const;
    if (delivered) {
      await db.query(
        `UPDATE identity_recovery_deliveries
         SET status='delivered',
             token_ciphertext=NULL,
             delivered_at=clock_timestamp(),
             last_http_status=$2,
             last_error_code=NULL,
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [deliveryId, httpStatus],
      );
      // Supersede older outstanding tokens only after this delivery actually succeeded
      await db.query(
        `UPDATE identity_recovery_tokens
         SET used_at=clock_timestamp()
         WHERE user_id=$1 AND id<>$2 AND used_at IS NULL AND created_at <= $3`,
        [claimed.user_id, claimed.token_id, claimed.token_created_at],
      );
      await db.query(
        `UPDATE identity_recovery_deliveries
         SET status='cancelled',
             token_ciphertext=NULL,
             last_error_code='superseded_after_newer_delivery',
             updated_at=clock_timestamp()
         WHERE user_id=$1 AND id<>$2 AND status IN ('pending','failed','dispatching') AND created_at <= $3`,
        [claimed.user_id, deliveryId, claimed.token_created_at],
      );
    } else {
      await db.query(
        `UPDATE identity_recovery_deliveries
         SET status='failed',
             last_http_status=$2,
             last_error_code=$3,
             next_attempt_at=clock_timestamp() + (interval '15 seconds' * LEAST(GREATEST(attempts, 1), 8)),
             updated_at=clock_timestamp()
         WHERE id=$1 AND status='dispatching'`,
        [deliveryId, httpStatus, errorCode ?? "dispatch_failed"],
      );
    }
    return delivered ? ("delivered" as const) : ("failed" as const);
  });
}

export async function processPendingRecoveryDeliveries(options?: {
  limit?: number;
  companyId?: string;
  ignoreSchedule?: boolean;
}) {
  const providers = recoveryProviders();
  const limit = Math.min(Math.max(options?.limit ?? 25, 1), 100);
  const companyFilterSql = options?.companyId
    ? "AND " + companyRecoveryAccess("$2")
    : "";
  const scheduleSql = options?.ignoreSchedule
    ? ""
    : "AND d.next_attempt_at <= clock_timestamp()";

  const dueIds = await transaction(async (db) => {
    await expireStaleRecoveryDeliveries(
      db,
      options?.companyId ? { companyId: options.companyId } : undefined,
    );
    const params: unknown[] = options?.companyId
      ? [limit, options.companyId]
      : [limit];
    return (
      await db.query(
        `SELECT d.id
         FROM identity_recovery_deliveries d
         WHERE ${claimableRecoveryDelivery}
           AND d.expires_at > clock_timestamp()
           ${scheduleSql}
           ${companyFilterSql}
         ORDER BY d.created_at ASC
         LIMIT $1`,
        params,
      )
    ).rows.map((r) => String(r.id));
  });

  let delivered = 0;
  let failed = 0;
  let skipped = 0;
  for (const deliveryId of dueIds) {
    const res = await attemptRecoveryDelivery(
      deliveryId,
      providers,
      options?.companyId,
    );
    if (res === "delivered") delivered++;
    else if (res === "failed") failed++;
    else skipped++;
  }

  const remainingPending = await transaction(async (db) => {
    const params: unknown[] = options?.companyId ? [options.companyId] : [];
    const scopeSql = options?.companyId
      ? "AND " + companyRecoveryAccess("$1")
      : "";
    return Number(
      (
        await db.query(
          `SELECT count(*)::int AS cnt
           FROM identity_recovery_deliveries d
           WHERE ${claimableRecoveryDelivery}
             AND d.expires_at > clock_timestamp()
             ${scopeSql}`,
          params,
        )
      ).rows[0]?.cnt ?? 0,
    );
  });

  return {
    attempted: dueIds.length,
    delivered,
    failed,
    skipped,
    remainingPending,
  };
}
const legalHoldSchema = z.strictObject({
  operation: id,
  active: z.boolean(),
  reason: z.string().trim().min(1).max(2000),
});
const retentionRunSchema = z.strictObject({
  operation: id,
  dryRun: z.boolean().default(true),
  overrideRetentionDays: z.number().int().min(1).max(36500).optional(),
});
const anonymizeSchema = z.strictObject({
  confirmEmail: z.string().trim().email(),
  reason: z.string().trim().min(1).max(1000),
});

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function decodeBase32(str: string): Buffer {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of str.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    const idx = BASE32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function mfaKey(): Buffer {
  const s = process.env.BETTER_AUTH_SECRET ?? "";
  return createHash("sha256").update(`${s}:cos-mfa-v1`).digest();
}

function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", mfaKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

function decryptSecret(packed: string): string {
  const [ivHex, tagHex, encHex] = packed.split(":");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    mfaKey(),
    Buffer.from(ivHex, "hex"),
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return (
    decipher.update(Buffer.from(encHex, "hex")).toString("utf8") +
    decipher.final("utf8")
  );
}

export function generateTotpCode(
  base32Secret: string,
  timestampMs = Date.now(),
  stepOffset = 0,
): string {
  const counter = Math.floor(timestampMs / 30000) + stepOffset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const digest = createHmac("sha1", decodeBase32(base32Secret))
    .update(msg)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const bin =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(bin % 1_000_000).padStart(6, "0");
}

function sha256Hex(v: string): string {
  return createHash("sha256").update(v).digest("hex");
}

// Serialize challenges by account so concurrent requests cannot reuse a TOTP or backup code.
async function verifySessionFactor(
  userId: string,
  sessionId: string,
  code: string,
  action: "enable" | "challenge" | "disable",
) {
  const verified = await transaction(async (db) => {
    const {
      rows: [device],
    } = await db.query(
      `SELECT *, failure_window_start > clock_timestamp() - interval '5 minutes' AS recent_failures
       FROM identity_mfa_devices WHERE user_id=$1 FOR UPDATE`,
      [userId],
    );
    if (!device || device.enabled !== (action !== "enable"))
      throw new BadRequestException(
        "This operation is unavailable for the current authenticator enrollment.",
      );
    if (device.recent_failures && device.failure_count >= 5) return null;
    const remaining = device.backup_code_digests as string[];
    const backupIndex = remaining.indexOf(sha256Hex(code.toUpperCase()));
    let acceptedStep: number | null = null;
    if (/^\d{6}$/.test(code)) {
      const now = Date.now();
      const secret = decryptSecret(device.secret_ciphertext);
      for (const offset of [0, -1, 1]) {
        const step = Math.floor(now / 30000) + offset;
        if (
          (device.last_totp_step === null ||
            step > Number(device.last_totp_step)) &&
          generateTotpCode(secret, now, offset) === code
        ) {
          acceptedStep = step;
          break;
        }
      }
    }
    if (acceptedStep === null && backupIndex < 0) {
      await db.query(
        `UPDATE identity_mfa_devices SET
        failure_count=CASE WHEN $2 THEN failure_count+1 ELSE 1 END,
        failure_window_start=CASE WHEN $2 THEN failure_window_start ELSE clock_timestamp() END
        WHERE id=$1`,
        [device.id, Boolean(device.recent_failures)],
      );
      return null;
    }
    const backups = remaining.filter((_, i) => i !== backupIndex);
    await db.query(
      `UPDATE identity_mfa_devices SET
      enabled=$2<>'disable', verified_at=CASE WHEN $2='enable' THEN clock_timestamp() ELSE verified_at END,
      disabled_at=CASE WHEN $2='disable' THEN clock_timestamp() ELSE NULL END,
      backup_code_digests=$3, last_totp_step=COALESCE($4,last_totp_step),
      failure_count=0, failure_window_start=NULL,updated_at=clock_timestamp() WHERE id=$1`,
      [device.id, action, backups, acceptedStep],
    );
    if (action === "disable") {
      await db.query(
        "DELETE FROM identity_mfa_session_proofs WHERE device_id=$1",
        [device.id],
      );
      // A different password-only session must not become authorized as a side effect of disabling MFA.
      await db.query('DELETE FROM "session" WHERE "userId"=$1 AND id<>$2', [
        userId,
        sessionId,
      ]);
    } else {
      await db.query(
        `INSERT INTO identity_mfa_session_proofs(session_id,device_id)
        VALUES($1,$2) ON CONFLICT(session_id) DO UPDATE SET device_id=excluded.device_id,verified_at=clock_timestamp()`,
        [sessionId, device.id],
      );
    }
    return {
      enabled: action !== "disable",
      verified: true,
      usedBackupCode: backupIndex >= 0,
      backupCodesRemaining: backups.length,
    };
  });
  if (!verified)
    throw new ForbiddenException(
      "Verification failed. Use a fresh code or try again later.",
    );
  return verified;
}

@Controller("v1/security")
export class SecurityOpsController {
  @Get("session")
  @Header("Cache-Control", "private, no-store")
  async session(@Req() req: IncomingMessage) {
    const session = await passwordSession(req);
    return {
      challengeRequired: await sessionNeedsMfa(
        session.user.id,
        session.session.id,
      ),
    };
  }

  @Get("mfa")
  @Header("Cache-Control", "private, no-store")
  async status(@Req() req: IncomingMessage) {
    const user = await identity(req);
    return transaction(async (db) => {
      const row = (
        await db.query(
          `SELECT enabled,verified_at::text,disabled_at::text,cardinality(backup_code_digests) AS backup_remaining
           FROM identity_mfa_devices WHERE user_id=$1`,
          [user.id],
        )
      ).rows[0];
      return {
        enrolled: Boolean(row),
        enabled: Boolean(row?.enabled),
        verifiedAt: row?.verified_at ?? null,
        disabledAt: row?.disabled_at ?? null,
        backupCodesRemaining: Number(row?.backup_remaining ?? 0),
      };
    });
  }

  @Post("mfa/enroll")
  async enrollMfa(@Req() req: IncomingMessage) {
    const user = await identity(req);
    const rawSecret = randomBytes(20);
    const base32 = encodeBase32(rawSecret);
    const backupCodes = Array.from({ length: 4 }, () =>
      randomBytes(4).toString("hex").toUpperCase(),
    );
    const backupDigests = backupCodes.map(sha256Hex);
    const ciphertext = encryptSecret(base32);

    return transaction(async (db) => {
      const enrolled = await db.query(
        `INSERT INTO identity_mfa_devices(user_id,secret_ciphertext,backup_code_digests,enabled,verified_at,disabled_at,updated_at)
         VALUES($1,$2,$3,false,NULL,NULL,clock_timestamp())
         ON CONFLICT(user_id) DO UPDATE
         SET secret_ciphertext=EXCLUDED.secret_ciphertext,
             backup_code_digests=EXCLUDED.backup_code_digests,
             enabled=false,
             verified_at=NULL,
             disabled_at=NULL,
             updated_at=clock_timestamp(),failure_count=0,failure_window_start=NULL,last_totp_step=NULL
         WHERE NOT identity_mfa_devices.enabled RETURNING id`,
        [user.id, ciphertext, backupDigests],
      );
      if (!enrolled.rowCount)
        throw new BadRequestException(
          "Disable the current authenticator before replacing it.",
        );
      const otpauthUri = `otpauth://totp/ConstructionOS:${encodeURIComponent(user.email)}?secret=${base32}&issuer=ConstructionOS`;
      return {
        secret: base32,
        otpauthUri,
        backupCodes,
        enabled: false,
      };
    });
  }

  @Post("mfa/verify")
  async verifyAndEnableMfa(@Req() req: IncomingMessage, @Body() raw: unknown) {
    const session = await passwordSession(req);
    return verifySessionFactor(
      session.user.id,
      session.session.id,
      mfaCodeSchema.parse(raw).code,
      "enable",
    );
  }
  @Post("mfa/challenge")
  async challengeMfa(@Req() req: IncomingMessage, @Body() raw: unknown) {
    const session = await passwordSession(req);
    return verifySessionFactor(
      session.user.id,
      session.session.id,
      mfaCodeSchema.parse(raw).code,
      "challenge",
    );
  }
  @Post("mfa/disable")
  async disableMfa(@Req() req: IncomingMessage, @Body() raw: unknown) {
    const session = await passwordSession(req);
    return verifySessionFactor(
      session.user.id,
      session.session.id,
      mfaCodeSchema.parse(raw).code,
      "disable",
    );
  }

  @Post("recovery/request")
  async requestRecovery(@Body() raw: unknown) {
    const v = recoveryRequestSchema.parse(raw);
    const providers = recoveryProviders();
    const { webhook, resend } = providers;
    const deliveryMode = webhook
      ? "webhook"
      : resend
        ? "resend"
        : "local-mailbox";
    const destinationHost = (webhook ?? resend)?.url.host ?? null;

    const queued = await transaction(async (db) => {
      const u = (
        await db.query(
          `SELECT u.id, u.email
           FROM "user" u
           JOIN "account" a ON a."userId"=u.id AND a."providerId"='credential'
           WHERE lower(u.email)=lower($1)
           LIMIT 1`,
          [v.email],
        )
      ).rows[0];
      if (!u) return null;

      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 903))",
        [u.id],
      );
      await expireStaleRecoveryDeliveries(db, { userId: u.id });

      // Cancel un-delivered retries before creating a new outbox entry; keep already-delivered valid tokens intact until new dispatch succeeds
      await db.query(
        `WITH cancelled AS (
           UPDATE identity_recovery_deliveries
           SET status='cancelled',
               token_ciphertext=NULL,
               last_error_code='superseded_before_delivery',
               updated_at=clock_timestamp()
           WHERE user_id=$1 AND status IN ('pending', 'failed')
           RETURNING token_id
         )
         UPDATE identity_recovery_tokens t
         SET used_at=clock_timestamp()
         FROM cancelled c
         WHERE t.id=c.token_id AND t.used_at IS NULL`,
        [u.id],
      );

      const plainToken = `cosrec_${randomBytes(24).toString("hex")}`;
      const tokenDigest = sha256Hex(plainToken);
      const tokRow = (
        await db.query(
          `INSERT INTO identity_recovery_tokens(user_id,token_digest,expires_at)
           VALUES($1,$2,clock_timestamp() + interval '15 minutes')
           RETURNING id, expires_at`,
          [u.id, tokenDigest],
        )
      ).rows[0];
      const delRow = (
        await db.query(
          `INSERT INTO identity_recovery_deliveries(
             token_id, user_id, email, delivery_mode, destination_host,
             status, token_ciphertext, expires_at
           )
           VALUES($1,$2,$3,$4,$5,'pending',$6,$7)
           RETURNING id`,
          [
            tokRow.id,
            u.id,
            String(u.email),
            deliveryMode === "resend" ? "webhook" : deliveryMode,
            destinationHost,
            (deliveryMode === "resend" ? resendEnvelope : "") +
              encryptSecret(plainToken),
            tokRow.expires_at,
          ],
        )
      ).rows[0];
      return { deliveryId: String(delRow.id) };
    });

    // The local developer mailbox is synchronous so its contents are immediately
    // available. Network delivery belongs to the durable recovery worker.
    if (queued && deliveryMode === "local-mailbox") {
      try {
        await attemptRecoveryDelivery(queued.deliveryId, providers);
      } catch {
        // Delivery failure stays recorded in identity_recovery_deliveries for private operator retry;
        // public response must stay identical regardless of email existence or provider outage.
      }
    }

    // Constant non-enumerating response without leaking email existence, token, or delivery status
    return {
      accepted: true,
      deliveryMode,
      message:
        "If an eligible account matches that email, recovery instructions will be sent.",
    };
  }

  @Post("recovery/confirm")
  async confirmRecovery(@Body() raw: unknown) {
    const v = recoveryConfirmSchema.parse(raw);
    const digest = sha256Hex(v.token);
    const passwordHash = await hashPassword(v.newPassword);
    return transaction(async (db) => {
      const tok = (
        await db.query(
          `SELECT * FROM identity_recovery_tokens
           WHERE token_digest=$1 AND used_at IS NULL AND expires_at > clock_timestamp()
           FOR UPDATE`,
          [digest],
        )
      ).rows[0];
      if (!tok) {
        throw new BadRequestException("Invalid or expired recovery token.");
      }
      const updatedAcct = await db.query(
        `UPDATE "account" SET password=$2, "updatedAt"=clock_timestamp()
         WHERE "userId"=$1 AND "providerId"='credential'`,
        [tok.user_id, passwordHash],
      );
      if (!updatedAcct.rowCount) {
        throw new BadRequestException("Credential account unavailable.");
      }
      await db.query(
        "UPDATE identity_recovery_tokens SET used_at=clock_timestamp() WHERE user_id=$1 AND used_at IS NULL",
        [tok.user_id],
      );
      await db.query(
        `UPDATE identity_recovery_deliveries
         SET status='cancelled',
             token_ciphertext=NULL,
             last_error_code='confirmed_with_existing_token',
             updated_at=clock_timestamp()
         WHERE user_id=$1 AND status IN ('pending', 'failed', 'dispatching')`,
        [tok.user_id],
      );
      // Revoke ALL active sessions for that identity on password recovery
      const revoked = await db.query(
        'DELETE FROM "session" WHERE "userId"=$1',
        [tok.user_id],
      );
      return {
        recovered: true,
        revokedSessions: revoked.rowCount ?? 0,
      };
    });
  }

  @Post("account/anonymize")
  async anonymizeSelf(@Req() req: IncomingMessage, @Body() raw: unknown) {
    const session = await passwordSession(req);
    const user = await identity(req);
    const v = anonymizeSchema.parse(raw);
    if (v.confirmEmail.toLowerCase() !== String(user.email).toLowerCase()) {
      throw new BadRequestException(
        "Confirmation email does not match signed-in identity.",
      );
    }
    return transaction(async (db) => {
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 903))",
        [user.id],
      );
      // Serialize against new credentials and prevent a stale request from
      // deleting a newly created account with a recycled email.
      const locked = await db.query(
        'SELECT email FROM "user" WHERE id=$1 FOR UPDATE',
        [user.id],
      );
      const fresh = await db.query(
        `SELECT 1 FROM "session" WHERE id=$1 AND "userId"=$2
        AND "createdAt">clock_timestamp()-interval '5 minutes' AND "expiresAt">clock_timestamp() FOR UPDATE`,
        [session.session.id, user.id],
      );
      if (!fresh.rowCount || locked.rows[0]?.email !== user.email)
        throw new ForbiddenException(
          "Sign in again before deleting this account.",
        );
      const owned = (
        await db.query("SELECT 1 FROM companies WHERE owner_id=$1 LIMIT 1", [
          user.id,
        ])
      ).rowCount;
      if (owned) {
        throw new ForbiddenException(
          "Company owners must transfer ownership or close companies before self-anonymization.",
        );
      }
      const origDigest = sha256Hex(user.email);
      const anonTag = sha256Hex(user.id).slice(0, 24);
      await db.query(
        `INSERT INTO account_anonymizations(user_id,original_digest,reason,actor)
         VALUES($1,$2,$3,$1)`,
        [user.id, origDigest, v.reason],
      );
      await db.query(
        `UPDATE "user" SET name=$2, email=$3, image=NULL, "emailVerified"=false, "updatedAt"=clock_timestamp() WHERE id=$1`,
        [user.id, `Erased User ${anonTag}`, `erased-${anonTag}@erased.invalid`],
      );
      await db.query(
        "UPDATE members SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE user_id=$1",
        [user.id],
      );
      await db.query('DELETE FROM "account" WHERE "userId"=$1', [user.id]);
      await db.query("DELETE FROM identity_mfa_devices WHERE user_id=$1", [
        user.id,
      ]);
      await db.query(
        "DELETE FROM identity_recovery_deliveries WHERE user_id=$1",
        [user.id],
      );
      await db.query("DELETE FROM identity_recovery_tokens WHERE user_id=$1", [
        user.id,
      ]);
      await db.query("DELETE FROM invitations WHERE lower(email)=lower($1)", [
        user.email,
      ]);
      await db.query('DELETE FROM "session" WHERE "userId"=$1', [user.id]);
      return {
        anonymized: true,
        erasedAlias: `erased-${anonTag}@erased.invalid`,
      };
    });
  }
}

@Controller("v1/ops")
export class OpsController {
  @Get("health")
  @Header("Cache-Control", "no-store")
  async operationalHealth() {
    const t0 = performance.now();
    await pool.query("SELECT 1");
    const dbLatencyMs = Number((performance.now() - t0).toFixed(2));
    const migrations = (
      await pool.query("SELECT count(*)::int AS count FROM schema_migrations")
    ).rows[0].count;
    const evidenceDir = process.env.EVIDENCE_DIR ?? ".local/evidence";
    let storageAccessible = Boolean(
      process.env.COS_FIREBASE_BUCKET || process.env.S3_BUCKET,
    );
    if (!storageAccessible) {
      try {
        await access(evidenceDir);
        storageAccessible = true;
      } catch {
        storageAccessible = false;
      }
    }
    const mem = process.memoryUsage();
    return {
      status: "ok",
      dbLatencyMs,
      migrationsApplied: migrations,
      storageAccessible,
      uptimeSeconds: Math.round(process.uptime()),
      memoryRssMb: Math.round(mem.rss / (1024 * 1024)),
      poolTotal: pool.totalCount,
      poolIdle: pool.idleCount,
    };
  }

  @Get("companies/:c/metrics")
  @Header("Cache-Control", "private, no-store")
  async companyMetrics(@Req() req: IncomingMessage, @Param("c") c: string) {
    id.parse(c);
    const user = await identity(req);
    return transaction(async (db) => {
      const co = (
        await db.query("SELECT owner_id FROM companies WHERE id=$1", [c])
      ).rows[0];
      if (!co) throw new NotFoundException("Organization unavailable.");
      if (co.owner_id !== user.id) {
        throw new ForbiddenException("Organization owner required.");
      }
      const counts = (
        await db.query(
          `SELECT
             (SELECT count(*)::int FROM projects p LEFT JOIN current_project_archive_state a ON a.project_id=p.id WHERE p.company_id=$1 AND NOT coalesce(a.archived,false)) AS active_projects,
             (SELECT count(*)::int FROM projects p JOIN current_project_archive_state a ON a.project_id=p.id WHERE p.company_id=$1 AND a.archived=true) AS archived_projects,
             (SELECT count(*)::int FROM projects p JOIN current_project_legal_holds lh ON lh.project_id=p.id WHERE p.company_id=$1 AND lh.active=true) AS legal_hold_projects,
             (SELECT count(*)::int FROM audit WHERE company_id=$1) AS audit_events,
             (SELECT count(*)::int FROM enterprise_webhook_deliveries WHERE company_id=$1 AND status='failed') AS failed_webhooks`,
          [c],
        )
      ).rows[0];
      return {
        companyId: c,
        activeProjects: counts.active_projects,
        archivedProjects: counts.archived_projects,
        legalHoldProjects: counts.legal_hold_projects,
        auditEvents: counts.audit_events,
        failedWebhooks: counts.failed_webhooks,
      };
    });
  }

  @Post("projects/:p/legal-hold")
  async setLegalHold(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = legalHoldSchema.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      if (ac.owner_id !== user.id) {
        throw new ForbiddenException(
          "Only organization owner may set/lift project legal holds.",
        );
      }
      // Serialize company-wide legal-hold transitions against retention execution batches
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 902))",
        [ac.company_id],
      );
      const op = await qualityOperation(
        db,
        "project_legal_holds",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const prev = (
        await db.query(
          "SELECT coalesce(max(revision),0)::int AS rev FROM project_legal_holds WHERE project_id=$1",
          [p],
        )
      ).rows[0];
      const nextRev = Number(prev.rev) + 1;
      const row = (
        await db.query(
          `INSERT INTO project_legal_holds(project_id,revision,active,reason,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [
            p,
            nextRev,
            v.active,
            v.reason,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        v.active ? "project.legal_hold.placed" : "project.legal_hold.lifted",
        row.id,
        nextRev,
      );
      return row;
    });
  }

  @Post("companies/:c/retention-run")
  async runRetention(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    id.parse(c);
    const user = await identity(req);
    const v = retentionRunSchema.parse(raw);
    return transaction(async (db) => {
      const co = (
        await db.query("SELECT id,owner_id FROM companies WHERE id=$1", [c])
      ).rows[0];
      if (!co) throw new NotFoundException("Organization unavailable.");
      if (co.owner_id !== user.id) {
        throw new ForbiddenException("Organization owner required.");
      }
      // Lock company-wide hold & disposal critical section before checking replay or reading active holds
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 902))",
        [c],
      );
      const fp = sha256Hex(
        JSON.stringify({
          operation: v.operation,
          dryRun: v.dryRun,
          overrideRetentionDays: v.overrideRetentionDays,
        }),
      );
      const setting = (
        await db.query(
          "SELECT retention_days FROM current_organization_settings WHERE company_id=$1",
          [c],
        )
      ).rows[0];
      const retentionDays =
        v.overrideRetentionDays ?? Number(setting?.retention_days ?? 3650);
      if (!Number.isInteger(retentionDays) || retentionDays < 1) {
        throw new BadRequestException("Effective retention_days must be >= 1.");
      }
      const replay = (
        await db.query(
          "SELECT * FROM data_disposal_batches WHERE company_id=$1 AND actor=$2 AND operation=$3",
          [c, user.id, v.operation],
        )
      ).rows[0];
      if (replay) {
        const legacyFp = sha256Hex(JSON.stringify(v));
        const fpMatches =
          replay.fingerprint === fp || replay.fingerprint === legacyFp;
        const effectiveChanged =
          replay.dry_run !== v.dryRun ||
          (v.overrideRetentionDays === undefined &&
            Number(replay.retention_days) !== retentionDays);
        if (!fpMatches || effectiveChanged) {
          throw new ConflictException(
            "This retry changed its original retention parameters or effective policy.",
          );
        }
        return replay;
      }

      const holdProjects = (
        await db.query(
          `SELECT lh.project_id FROM current_project_legal_holds lh
           JOIN projects p ON p.id = lh.project_id
           WHERE p.company_id=$1 AND lh.active=true ORDER BY lh.project_id`,
          [c],
        )
      ).rows.map((r) => String(r.project_id));

      // Eligible transient invitations outside legal-hold projects past retention threshold
      // (ai_intelligence_logs and audit ledgers remain strictly immutable)
      let prunedInv = 0;
      const prunedAi = 0;
      if (v.dryRun) {
        prunedInv = (
          await db.query(
            `SELECT count(*)::int AS cnt FROM invitations i
             JOIN projects p ON p.id=i.project_id
             WHERE p.company_id=$1
               AND NOT (p.id = ANY($2::uuid[]))
               AND i.redeemed_at IS NULL
               AND i.expires_at < clock_timestamp() - make_interval(days => $3)`,
            [c, holdProjects, retentionDays],
          )
        ).rows[0].cnt;
      } else {
        prunedInv =
          (
            await db.query(
              `DELETE FROM invitations i USING projects p
               WHERE p.id=i.project_id AND p.company_id=$1
                 AND NOT (p.id = ANY($2::uuid[]))
                 AND i.redeemed_at IS NULL
                 AND i.expires_at < clock_timestamp() - make_interval(days => $3)`,
              [c, holdProjects, retentionDays],
            )
          ).rowCount ?? 0;
      }

      const batch = (
        await db.query(
          `INSERT INTO data_disposal_batches(company_id,dry_run,retention_days,pruned_invitations,pruned_ai_logs,blocked_by_legal_hold_projects,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [
            c,
            v.dryRun,
            retentionDays,
            prunedInv,
            prunedAi,
            holdProjects,
            user.id,
            v.operation,
            fp,
          ],
        )
      ).rows[0];
      await audit(
        db,
        c,
        null,
        user.id,
        v.dryRun ? "ops.retention.dry_run" : "ops.retention.executed",
        batch.id,
      );
      return batch;
    });
  }

  @Get("companies/:c/recovery-deliveries")
  @Header("Cache-Control", "private, no-store")
  async listRecoveryDeliveries(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
  ) {
    id.parse(c);
    const user = await identity(req);
    return transaction(async (db) => {
      const co = (
        await db.query("SELECT owner_id FROM companies WHERE id=$1", [c])
      ).rows[0];
      if (!co) throw new NotFoundException("Organization unavailable.");
      if (co.owner_id !== user.id) {
        throw new ForbiddenException("Organization owner required.");
      }
      await expireStaleRecoveryDeliveries(db, { companyId: c });
      const rows = (
        await db.query(
          `SELECT d.id, d.user_id, d.delivery_mode, d.destination_host, d.status,
                  d.attempts, d.last_http_status, d.last_error_code,
                  d.created_at::text, d.last_attempt_at::text,
                  d.next_attempt_at::text, d.delivered_at::text,
                  d.expires_at::text
           FROM identity_recovery_deliveries d
           WHERE ${companyRecoveryAccess("$1")}
           ORDER BY d.created_at DESC
           LIMIT 50`,
          [c],
        )
      ).rows;
      return rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        deliveryMode: r.delivery_mode,
        destinationHost: r.destination_host,
        status: r.status,
        attempts: Number(r.attempts),
        lastHttpStatus:
          r.last_http_status === null ? null : Number(r.last_http_status),
        lastErrorCode: r.last_error_code,
        createdAt: r.created_at,
        lastAttemptAt: r.last_attempt_at,
        nextAttemptAt: r.next_attempt_at,
        deliveredAt: r.delivered_at,
        expiresAt: r.expires_at,
      }));
    });
  }

  @Post("companies/:c/recovery-deliveries/retry")
  async retryRecoveryDeliveries(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
  ) {
    id.parse(c);
    const user = await identity(req);
    await transaction(async (db) => {
      const co = (
        await db.query("SELECT owner_id FROM companies WHERE id=$1", [c])
      ).rows[0];
      if (!co) throw new NotFoundException("Organization unavailable.");
      if (co.owner_id !== user.id) {
        throw new ForbiddenException("Organization owner required.");
      }
    });
    const summary = await processPendingRecoveryDeliveries({
      companyId: c,
      ignoreSchedule: true,
      limit: 25,
    });
    await transaction(async (db) => {
      await audit(db, c, null, user.id, "ops.recovery.retry", c, 1, {
        attempted: String(summary.attempted),
        delivered: String(summary.delivered),
        failed: String(summary.failed),
        remainingPending: String(summary.remainingPending),
      });
    });
    return summary;
  }
}
