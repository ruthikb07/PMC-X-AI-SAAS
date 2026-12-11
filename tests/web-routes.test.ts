import { test } from "node:test";
import assert from "node:assert/strict";
import { request, ApiError } from "../apps/web/app/lib/api-client.ts";

test("API client includes cookies, serializes a body and forwards cancellation", async (t) => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ id: "saved" }),
  );
  assert.deepEqual(
    await request("/v1/path", { revision: 1 }, controller.signal),
    { id: "saved" },
  );
  const [, init] = fetch.mock.calls[0].arguments;
  assert.equal(init?.credentials, "include");
  assert.equal(init?.method, "POST");
  assert.equal(init?.body, '{"revision":1}');
  assert.equal(init?.signal, controller.signal);
});

test("API errors retain server and proxy details, including MFA", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  for (const [response, code, message, mfa] of [
    [
      Response.json(
        { code: "MFA_REQUIRED", message: "Verify" },
        { status: 401 },
      ),
      "MFA_REQUIRED",
      "Verify",
      true,
    ],
    [
      new Response("Upstream offline", { status: 502 }),
      "HTTP_502",
      "Upstream offline",
      false,
    ],
    [
      new Response("<html>Gateway error</html>", {
        status: 503,
        statusText: "Service Unavailable",
      }),
      "HTTP_503",
      "Service Unavailable",
      false,
    ],
    [
      new Response("bad success"),
      "INVALID_RESPONSE",
      "Expected a JSON response.",
      false,
    ],
  ] as const) {
    fetch.mock.mockImplementationOnce(async () => response);
    await assert.rejects(
      request("/v1/path"),
      (e: unknown) =>
        e instanceof ApiError &&
        e.status === response.status &&
        e.code === code &&
        e.message === message &&
        e.requiresMfa === mfa,
    );
  }
});
