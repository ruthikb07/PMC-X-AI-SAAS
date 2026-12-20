import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
const origin = process.env.WEB_TEST_ORIGIN;
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
async function request(path, token, body, status = 201, retry = true) {
  const r = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (retry && path === "/api/auth/sign-up/email" && r.status === 429) {
    const wait = Number(
      r.headers.get("Retry-After") ?? r.headers.get("X-Retry-After"),
    );
    if (Number.isInteger(wait) && wait > 0 && wait <= 60) {
      console.log(
        "Local sign-up limit. Waiting",
        wait,
        "seconds before retry.",
      );
      await r.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, wait * 1000 + 300));
      return request(path, token, body, status, false);
    }
  }
  assert.equal(r.status, status, path + " HTTP " + r.status);
  const value = await r.json();
  if (path.includes("sign-up"))
    return { token: r.headers.get("set-auth-token"), user: value.user };
  return value;
}
async function user() {
  return request(
    "/api/auth/sign-up/email",
    null,
    {
      name: "Pilot tester",
      email: randomUUID() + "@example.test",
      password: randomBytes(20).toString("hex"),
    },
    200,
  );
}

export { origin, request, user };
