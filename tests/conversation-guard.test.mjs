import test from "node:test";
import assert from "node:assert/strict";
import { generateAnswer } from "../apps/api/src/local-conversation.ts";
const prompt = {
  question: "Inspect footing pour",
  sources: [
    {
      kind: "task",
      title: "Inspect footing pour",
      excerpt: "Approved 0 / Planned 12.000 m³ (Due 2027-01-01)",
    },
  ],
};
test("An approved quantity of zero must never become a statement of approval", async (t) => {
  process.env.COS_LOCAL_ASSISTANT = "qwen3";
  const reply = (content) => ({
    ok: true,
    json: async () => ({
      model: "cos-qwen3",
      choices: [{ finish_reason: "stop", message: { content } }],
    }),
  });
  let output = "The footing pour has been approved for 12.000 m³.";
  const stub = t.mock.method(globalThis, "fetch", async () => reply(output));
  assert.equal(await generateAnswer(prompt), null);
  output = '{"answer":"The footing pour has been approved for 12.000 m³."}';
  assert.equal(await generateAnswer(prompt), null);
  assert.equal(stub.mock.callCount(), 2);
  assert.equal(
    await generateAnswer({ ...prompt, question: "Certify the footing pour" }),
    null,
  );
  assert.equal(stub.mock.callCount(), 2);
  delete process.env.COS_LOCAL_ASSISTANT;
  assert.equal(await generateAnswer(prompt), null);
  assert.equal(stub.mock.callCount(), 2);
});

test("two simultaneous site questions keep distinct citations and a bounded model queue", async (t) => {
  process.env.COS_LOCAL_ASSISTANT = "qwen3";
  t.after(() => {
    delete process.env.COS_LOCAL_ASSISTANT;
  });
  let release;
  const started = new Promise((r) => {
    release = r;
  });
  let active = 0,
    peak = 0;
  const deadlines = [];
  t.mock.method(AbortSignal, "timeout", () => {
    const c = new AbortController();
    deadlines.push(c);
    return c.signal;
  });
  const fetch = t.mock.method(globalThis, "fetch", async (_, options) => {
    active++;
    peak = Math.max(peak, active);
    await started;
    const choice = JSON.parse(JSON.parse(options.body).messages[1].content)
      .choices[0];
    active--;
    return {
      ok: true,
      json: async () => ({
        model: "cos-qwen3",
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify({ answer: choice }) },
          },
        ],
      }),
    };
  });
  const jobs = ["Footing", "Roof", "Wall", "Floor", "Paving"].map((title) =>
    generateAnswer({ ...prompt, sources: [{ ...prompt.sources[0], title }] }),
  );
  release();
  const replies = await Promise.all(jobs);
  assert.match(replies[0], /Footing.*\[1\]/);
  assert.match(replies[1], /Roof.*\[1\]/);
  assert.match(replies[2], /Wall.*\[1\]/);
  assert.match(replies[3], /Floor.*\[1\]/);
  assert.equal(replies[4], null);
  assert.equal(peak, 1);
  assert.equal(fetch.mock.callCount(), 4);
  const activeJob = generateAnswer(prompt);
  const expired = generateAnswer(prompt);
  deadlines.at(-1).abort();
  assert.equal(await expired, null);
  assert.ok(await activeJob);
  assert.equal(fetch.mock.callCount(), 5);
  assert.ok(await generateAnswer(prompt));
});
