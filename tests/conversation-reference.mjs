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

// Synthetic acceptance cases. Use an isolated development API and local Qwen.
// Each task has an independently specified date, planned quantity and unit.
const owner = await user(),
  field = await user();
const post = (path, body) => request(path, owner.token, body);
const co = await post("/v1/companies", { name: "Synthetic QA only" });
const project = await post("/v1/companies/" + co.id + "/projects", {
  name: "Practice site",
});
const base = "/v1/projects/" + project.id;
const invite = await post(base + "/invitations", {
  role: "engineer",
  email: field.user.email,
});
await request("/v1/join", field.token, { code: invite.code });
const loc = await post(base + "/dimensions/locations", { name: "North" });
const pkg = await post(base + "/dimensions/packages", { name: "Construction" });

const ids = [];
for (const name of ["Podium concrete", "Basement concrete", "Kitchen tiles"]) {
  const x = await post(base + "/tasks", {
    name,
    planned: "30",
    unit: "m³",
    due: "2027-03-12",
    location_id: loc.id,
    package_id: pkg.id,
    assignee: field.user.id,
  });
  ids.push(x.id);
}
const ask = (query, previous) =>
  request(base + "/intelligence/ask", field.token, {
    query,
    previous,
    operation: randomUUID(),
    assistantRole: "site",
    conversation: true,
  });
const subject = await ask("What is the progress on Podium concrete?");
assert.equal(subject.citations[0].entityId, ids[0]);
for (const phrase of [
  "When is it due?",
  "How much is left?",
  "What is its progress?",
  "And the deadline?",
]) {
  const follow = await ask(phrase, subject.id);
  assert.deepEqual(
    follow.citations.map((c) => c.title),
    ["Podium concrete"],
    phrase,
  );
}
const other = await ask("When is Kitchen tiles due?", subject.id);
assert.equal(other.citations[0].entityId, ids[2]);
const broad = await ask("When is concrete due?", subject.id);
assert.equal(broad.needsSelection, true);
assert.equal(broad.citations.length, 2);
console.log(
  "Four follow-ups retain only the intended task. Switching subject and clarification remain available.",
);
