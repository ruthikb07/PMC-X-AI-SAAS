import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
export const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
let nextTestIp = 10;
export async function post(context, path, data) {
  const response = await context.request.post(origin + path, {
    headers: { Origin: origin },
    data,
  });
  assert.ok(response.ok(), path + " returned " + response.status());
  return response.json();
}
export async function account(browser, name) {
  const context = await browser.newContext({
      viewport: { width: 1200, height: 920 },
      extraHTTPHeaders: {
        // Give Better Auth's local rate limiter a stable, isolated identity.
        // Production proxies provide this header themselves.
        "x-gcp-connecting-ip": `198.51.100.${nextTestIp++}`,
      },
    }),
    email = randomBytes(12).toString("hex") + "@example.test";
  await post(context, "/api/auth/sign-up/email", {
    name,
    email,
    password: randomBytes(24).toString("hex"),
  });
  return { context, email, page: await context.newPage() };
}
