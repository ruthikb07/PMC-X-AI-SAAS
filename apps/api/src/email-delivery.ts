import { ServiceUnavailableException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export function validEmailFrom(from: string | undefined) {
  if (!from || /[\r\n]/.test(from)) return false;
  const address = from.match(/^[^<>\r\n]+ <([^<>]+)>$/)?.[1] ?? from;
  return z.email().safeParse(address).success;
}
export function resendConfig() {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key && !from) return null;
  const invalid = () =>
    new ServiceUnavailableException("Email delivery configuration is invalid.");
  if (!key || !/^[\x21-\x7e]+$/.test(key) || !from || !validEmailFrom(from))
    throw invalid();

  const override = process.env.RESEND_API_BASE_URL;
  let origin = "https://api.resend.com";
  if (override) {
    const url = URL.canParse(override) ? new URL(override) : null;
    if (
      process.env.NODE_ENV === "production" ||
      !url ||
      url.protocol !== "http:" ||
      !["127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw invalid();
    origin = url.origin;
  } else if (process.env.NODE_ENV === "test" || process.env.NODE_TEST_CONTEXT)
    throw invalid();
  return { url: new URL("/emails", origin), key, from };
}

export async function sendEmail(
  config: NonNullable<ReturnType<typeof resendConfig>>,
  message: { to: string; subject: string; text: string },
  idempotencyKey: string,
) {
  try {
    const response = await fetch(config.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + config.key,
        "idempotency-key": idempotencyKey,
      },
      body: JSON.stringify({ ...message, from: config.from, to: [message.to] }),
    });
    await response.body?.cancel();
    return {
      delivered: response.ok,
      httpStatus: response.status,
      errorCode: response.ok ? null : "resend_http_error",
    };
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      ["AbortError", "TimeoutError"].includes(error.name);
    return {
      delivered: false,
      httpStatus: null,
      errorCode: timedOut ? "resend_timeout" : "resend_unreachable",
    };
  }
}

function recoveryMailPath(email: string) {
  const hash = createHash("sha256")
    .update(email.toLowerCase())
    .digest("hex")
    .slice(0, 16);
  return join(tmpdir(), `cos-local-recovery-${hash}.json`);
}

export function deliverToLocalMailbox(email: string, token: string) {
  if (process.env.NODE_ENV === "production")
    return {
      delivered: false,
      httpStatus: null,
      errorCode: "local_mailbox_disabled",
    };
  writeFileSync(
    recoveryMailPath(email),
    JSON.stringify({ token, issuedAt: Date.now() }),
    { encoding: "utf8", mode: 0o600 },
  );
  return { delivered: true, httpStatus: null, errorCode: null };
}

export function consumeLastRecoveryTokenForTest(email: string): string | null {
  const p = recoveryMailPath(email);
  if (!existsSync(p)) return null;
  const parsed = JSON.parse(readFileSync(p, "utf8")) as { token?: string };
  try {
    unlinkSync(p);
  } catch {}
  return parsed.token ?? null;
}
