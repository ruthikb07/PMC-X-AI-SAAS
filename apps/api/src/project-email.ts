import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  transaction,
} from "./access.ts";
import { webOrigin } from "./config.ts";
import { qualityOperation } from "./quality-operation.ts";
import { inspectImage } from "./storage.ts";

const photo = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(150)
    .regex(/^[^/\\\x00-\x1f\x7f]+$/)
    .refine((v) => !["", ".", ".."].includes(v.trim())),
  type: z.enum(["image/jpeg", "image/png"]),
  data: z.string().min(1).max(5_333_336),
});
const draft = z.strictObject({
  operation: z.uuid().toLowerCase(),
  expectedSender: z.string().min(1).max(128),
  recipientIds: z
    .array(
      z
        .string()
        .min(1)
        .max(128)
        .regex(/^[^\x00]+$/),
    )
    .min(1)
    .max(30)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Remove duplicate recipients.",
    ),
  subject: z
    .string()
    .regex(/^[^\x00-\x1f\x7f]+$/)
    .trim()
    .min(1)
    .max(160),
  message: z
    .string()
    .trim()
    .min(1)
    .max(5000)
    .regex(/^[^\x00]+$/),
  photos: z.array(photo).max(6),
});

// Isolate the capture adapter from invitations, recovery and live mail jobs.
// Check the actual connection, never a client-supplied forwarding header.
async function localSender(req: IncomingMessage) {
  const loopback = ["127.0.0.1", "localhost", "[::1]"];
  const database = new URL(process.env.DATABASE_URL!);
  if (
    process.env.NODE_ENV === "production" ||
    process.env.RESEND_API_KEY ||
    process.env.EMAIL_FROM ||
    !loopback.includes(new URL(webOrigin).hostname) ||
    !loopback.includes(database.hostname) ||
    database.searchParams.has("host") ||
    !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    ) ||
    (req.headers.origin && req.headers.origin !== webOrigin)
  )
    throw new NotFoundException("Local email capture is unavailable.");
  return (await identity(req)).id;
}

export async function emailRecipients(req: IncomingMessage, project: string) {
  const sender = await localSender(req);
  return transaction(async (db) => {
    await projectAccess(db, project, sender, true);
    return (
      await db.query(
        `SELECT u.id, CASE WHEN u.name LIKE '%@%' THEN 'Member ' || right(u.id,6)
                            ELSE u.name END AS name
         FROM members m JOIN "user" u ON u.id=m.user_id
         WHERE m.project_id=$1 AND m.revoked_at IS NULL AND m.user_id<>$2
         ORDER BY name, u.id`,
        [project, sender],
      )
    ).rows;
  });
}

// No existing file identifiers, URLs or storage keys are accepted. The sender's
// uploaded originals live only in their private capture, in the same transaction.
async function inspectPhotos(photos: z.infer<typeof photo>[]) {
  let total = 0;
  const seen = new Set<string>();
  for (const { data, type } of photos) {
    const bytes = Buffer.from(data, "base64");
    total += bytes.length;
    if (total > 4_000_000)
      throw new BadRequestException(
        "Keep the combined photo size at or below 4 MB.",
      );
    if (bytes.toString("base64") !== data)
      throw new BadRequestException("Invalid photo encoding.");
    if (seen.has(data))
      throw new BadRequestException("Remove duplicate photos.");
    seen.add(data);
    const { format } = await inspectImage(bytes);
    if (type !== "image/" + format)
      throw new BadRequestException("Photo type does not match its contents.");
  }
}

export async function captureProjectEmail(
  req: IncomingMessage,
  project: string,
  body: unknown,
) {
  const sender = await localSender(req);
  const v = draft.parse(body);
  if (v.expectedSender !== sender)
    throw new ConflictException(
      "The signed-in account changed. Return to the original account before retrying.",
    );
  if (v.photos.length) {
    await transaction((db) => projectAccess(db, project, sender, true));
    // Release the connection during pixel decoding, then check fresh permissions.
    await inspectPhotos(v.photos);
  }
  return transaction(async (db) => {
    await lockMembership(db, project);
    const access = await projectAccess(db, project, sender, true);
    const archived = await db.query(
      "SELECT 1 FROM current_project_archive_state WHERE project_id=$1 AND archived",
      [project],
    );
    if (archived.rowCount)
      throw new ConflictException("The project is archived and read-only.");
    const recipients = await db.query(
      `SELECT user_id FROM members WHERE project_id=$1 AND user_id<>$2
       AND revoked_at IS NULL AND user_id=ANY($3::text[]) FOR SHARE`,
      [project, sender, v.recipientIds],
    );
    if (recipients.rowCount !== v.recipientIds.length)
      throw new ForbiddenException(
        "Refresh the project recipients and check your selection.",
      );

    const op = await qualityOperation(
      db,
      "project_email_captures",
      project,
      sender,
      v.operation,
      v,
    );
    if (op.existing) return { id: op.existing.id, status: "captured" };
    const { id } = (
      await db.query(
        `INSERT INTO project_email_captures(project_id,actor,operation,fingerprint,subject,message,photos)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          project,
          sender,
          v.operation,
          op.fingerprint,
          v.subject,
          v.message,
          JSON.stringify(v.photos),
        ],
      )
    ).rows[0];
    await db.query(
      `INSERT INTO project_email_recipients(project_id,capture_id,recipient,ordinal)
       SELECT $1,$2,recipient,ordinal FROM unnest($3::text[]) WITH ORDINALITY AS r(recipient,ordinal)`,
      [project, id, v.recipientIds],
    );
    await audit(
      db,
      access.company_id,
      project,
      sender,
      "project_email.captured",
      id,
    );
    return { id, status: "captured" };
  });
}

export async function readProjectEmail(
  req: IncomingMessage,
  project: string,
  id: string,
) {
  const sender = await localSender(req);
  return transaction(async (db) => {
    await projectAccess(db, project, sender, true);
    const capture = (
      await db.query(
        `SELECT id, actor AS "senderId", operation, subject, message, photos,
                ARRAY(SELECT recipient FROM project_email_recipients r
                      WHERE r.project_id=c.project_id AND r.capture_id=c.id
                      ORDER BY ordinal) AS "recipientIds"
         FROM project_email_captures c WHERE project_id=$1 AND actor=$2 AND id=$3`,
        [project, sender, z.uuid().parse(id)],
      )
    ).rows[0];
    if (!capture) throw new NotFoundException("Email capture unavailable.");
    return { ...capture, status: "captured" };
  });
}
