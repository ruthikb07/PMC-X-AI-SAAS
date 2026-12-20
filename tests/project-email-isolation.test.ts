import test from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { emailRecipients } from "../apps/api/src/project-email.ts";

// The project email browser fixture reads this directory before inviting
// anyone. A configured invitation transport must close the local-only route.
test("project capture refuses a provider-enabled process before login or invitations", async () => {
  const req = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
  } as IncomingMessage;
  const prior = process.env.EMAIL_FROM;
  try {
    process.env.EMAIL_FROM = "test-only@example.test";
    await assert.rejects(emailRecipients(req, "unused"), { status: 404 });
  } finally {
    if (prior === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = prior;
  }
});
