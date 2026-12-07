import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { Pool } from "pg";
import { imageFixture } from "./image.mjs";
const origin = "http://127.0.0.1:3210",
  fixture = ".local/overdue-restart-fixture.json";
assert.equal(new URL(process.env.DATABASE_URL).hostname, "127.0.0.1");
async function post(path, data, token) {
  const response = await fetch(origin + path, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(data),
  });
  assert.ok(response.ok, path + " returned " + response.status);
  return {
    data: await response.json(),
    token: response.headers.get("set-auth-token"),
  };
}
async function account(name) {
  const email = randomUUID() + "@example.test";
  const result = await post("/api/auth/sign-up/email", {
    name,
    email,
    password: randomBytes(24).toString("hex"),
  });
  return { id: result.data.user.id, email, token: result.token };
}
const db = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const mode = process.argv[2];
  if (mode === "prepare") {
    const owner = await account("Restart QA owner"),
      reviewer = await account("Restart QA reviewer");
    const company = await post(
        "/v1/companies",
        { name: "Escalation recovery QA" },
        owner.token,
      ),
      project = await post(
        "/v1/companies/" + company.data.id + "/projects",
        { name: "Cold worker recovery" },
        owner.token,
      );
    const base = "/v1/projects/" + project.data.id,
      docs = base + "/document-approvals";
    const invite = await post(
      base + "/invitations",
      { email: reviewer.email, role: "manager" },
      owner.token,
    );
    await post("/v1/join", { code: invite.data.code }, reviewer.token);
    const chain = await post(
      docs + "/policies",
      {
        operation: randomUUID(),
        audience: "project",
        expectedRevision: 0,
        reviewers: [reviewer.id],
        reason: "Check missed deadline on restart",
        deadlineMinutes: 1,
        escalationRecipient: owner.id,
      },
      owner.token,
    );
    const candidate = await post(
      docs,
      {
        operation: randomUUID(),
        name: "Facade inspection drawing",
        chain: chain.data.id,
        note: "Pending independent decision",
        image: imageFixture("png", 60),
        expectedRevision: 0,
        expectedAttempt: 0,
      },
      owner.token,
    );
    const assignment = (
      await db.query(
        "SELECT due_at FROM document_review_notifications WHERE candidate_id=$1 AND event='assigned'",
        [candidate.data.id],
      )
    ).rows[0];
    await writeFile(
      fixture,
      JSON.stringify({
        candidate: candidate.data.id,
        recipient: owner.id,
        due: assignment.due_at,
      }),
    );
    console.log("Created one pending timed review.");
  } else {
    assert.ok(["offline", "verify"].includes(mode));
    const { candidate, recipient, due } = JSON.parse(
      await readFile(fixture, "utf8"),
    );
    const notices = async () =>
      (
        await db.query(
          "SELECT recipient,due_at,delivered_at FROM document_review_notifications WHERE candidate_id=$1 AND event='overdue'",
          [candidate],
        )
      ).rows;
    if (mode === "offline") {
      const remaining = Date.parse(due) - Date.now();
      assert.ok(remaining < 65000);
      await wait(Math.max(0, remaining + 1000));
      assert.equal((await notices()).length, 0);
      console.log(
        "Expired assignment retained with no delivery while the launcher was stopped.",
      );
    } else {
      const end = Date.now() + 45000;
      let rows = await notices();
      while (!rows.length && Date.now() < end) {
        await wait(500);
        rows = await notices();
      }
      assert.equal(rows.length, 1);
      assert.equal(rows[0].recipient, recipient);
      assert.equal(rows[0].due_at.toISOString(), due);
      assert.ok(rows[0].delivered_at >= rows[0].due_at);
      assert.equal(
        (
          await db.query(
            "SELECT final_outcome FROM document_review_progress WHERE id=$1",
            [candidate],
          )
        ).rows[0].final_outcome,
        null,
      );
      console.log(
        "PASS: restart delivered the missed escalation exactly once; the drawing remains pending.",
      );
    }
  }
} finally {
  await db.end();
}
