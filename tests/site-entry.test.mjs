import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Exercise the native component's actual input and submit callbacks without Metro.
// Rendering, the network, and device storage need separate device acceptance.
function siteForm(lostResponses = 0, options = {}) {
  const data = {
    projectDate: "2026-12-12",
    locations: [
      { id: "a", name: "West" },
      { id: "b", name: "East" },
    ],
    packages: [
      { id: "1", name: "Concrete" },
      { id: "2", name: "Steel" },
    ],
    wbsNodes: [{ id: "unrelated" }],
    issues: [],
    siteInstructions: [],
    workLogs: [],
  };
  const values = [],
    posts = [],
    effects = [];
  let index = 0,
    mounted = false;
  const react = {
    createElement(type, props, ...children) {
      if (typeof type === "function") return type({ ...props, children });
      return { type, props, children };
    },
    useState(initial) {
      const i = index++;
      if (!(i in values)) values[i] = initial;
      return [
        values[i],
        (v) => {
          values[i] = typeof v === "function" ? v(values[i]) : v;
        },
      ];
    },
    useEffect(fn) {
      if (!mounted) effects.push(fn);
    },
    useRef(initial) {
      const i = index++;
      if (!(i in values)) values[i] = { current: initial };
      return values[i];
    },
  };
  react.default = react;
  const modules = {
    react,
    "react-native": { View: "View", Text: "Text" },
    "expo-crypto": { randomUUID },
    "./field-ui": { Btn: "Btn", Input: "Input", s: {} },
    "./api": {
      api: async (path, session, body) => {
        if (body) {
          posts.push({ path, body });
          if (posts.length <= lostResponses)
            throw Object.assign(new Error("Response lost"), options.failure);
        }
        return { data: { ...data } };
      },
    },
  };
  const ctx = { exports: {}, require: (id) => modules[id] };
  const source = readFileSync("apps/mobile/SiteExecution.tsx", "utf8");
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        jsx: ts.JsxEmit.React,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    ctx,
  );
  function controls() {
    index = 0;
    const tree = ctx.exports.default({
      project: "site",
      session: { token: "user" },
      ...options,
    });
    mounted = true;
    const nodes = [];
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node?.children) return;
      if (node.type === "Btn" || node.type === "Input") nodes.push(node);
      walk(node.children);
    }
    walk(tree);
    return nodes;
  }
  controls();
  effects.forEach((fn) => fn());
  function input(label, value) {
    const field = controls().find((n) => n.props.label === label);
    assert.ok(field, "Missing " + label);
    field.props.change(value);
  }
  function press(label, disabled = false) {
    const btn = controls().find((n) => n.children.join("") === label);
    assert.ok(btn, "Missing " + label);
    assert.equal(Boolean(btn.props.disabled), disabled, label);
    if (!disabled) btn.props.onPress();
  }
  return { press, input, posts, controls, data };
}
test("native site log requires facts and saves the chosen night shift at the second site", async () => {
  const { press, input, posts } = siteForm();
  await new Promise(setImmediate);
  input("Work log summary", "Rain at the east wing");
  press("Save daily work log", true);
  press("East");
  press("Steel");
  press("Night");
  input("Weather", "Rain");
  input("Crew count", "2");
  input("Equipment count", "0");
  press("Save daily work log");
  const { body } = posts[0];
  assert.deepEqual(
    [
      body.logDate,
      body.locationId,
      body.packageId,
      body.shift,
      body.crewCount,
      body.equipmentCount,
      body.weather,
    ],
    ["2026-12-12", "b", "2", "night", 2, 0, "Rain"],
  );
});
test("native issue requires a site and never assumes an unrelated WBS node", async () => {
  const { press, input, posts } = siteForm();
  await new Promise(setImmediate);
  press("Issues");
  input("Issue code", "I-12");
  input("Issue title", "Bay B");
  input("Issue description", "Check access");
  press("Submit field issue", true);
  press("East");
  press("Steel");
  press("Submit field issue");
  const { body } = posts[0];
  assert.deepEqual(
    [body.locationId, body.packageId, body.wbsNodeId],
    ["b", "2", null],
  );
});

test("a lost diary response reuses the operation only for unchanged facts", async () => {
  const { press, input, posts } = siteForm(2);
  await new Promise(setImmediate);
  press("East");
  press("Steel");
  press("Night");
  input("Work log summary", "Work stopped due to rain");
  input("Weather", "Rain");
  input("Crew count", "2");
  input("Equipment count", "0");
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt === 2) input("Crew count", "3");
    press("Save daily work log");
    await new Promise(setImmediate);
  }
  assert.equal(posts.length, 3);
  assert.ok(posts[0].body.operation);
  assert.deepEqual(posts[1].body, posts[0].body);
  assert.notEqual(posts[2].body.operation, posts[1].body.operation);
  assert.equal(posts[2].body.crewCount, 3);
  press("Save daily work log", true);
});

test("offline diary and issue keep real facts and enter the durable queue without a network request", async () => {
  const queued = [];
  const { press, input, posts } = siteForm(0, {
    online: false,
    offlineData: {
      projectDate: "2026-12-14",
      locations: [{ id: "a", name: "West" }],
      packages: [{ id: "2", name: "Steel" }],
    },
    enqueue: async (kind, body) => queued.push({ kind, body }),
  });
  await new Promise(setImmediate);
  press("Night");
  input("Weather", "Cloudy");
  input("Crew count", "5");
  input("Equipment count", "0");
  input("Work log summary", "West column formwork");
  press("Queue daily work log");
  await new Promise(setImmediate);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].kind, "work-logs");
  assert.equal(
    queued[0].body.projectDate ?? queued[0].body.logDate,
    "2026-12-14",
  );
  assert.equal(queued[0].body.locationId, "a");
  assert.equal(queued[0].body.crewCount, 5);
  assert.ok(queued[0].body.operation);
  press("Issues");
  input("Issue code", "F-23");
  input("Issue title", "Loose cover");
  input("Issue description", "Check before work");
  press("Queue field issue");
  await new Promise(setImmediate);
  assert.equal(queued[1].kind, "issues");
  assert.equal(queued[1].body.code, "F-23");
  assert.notEqual(queued[0].body.operation, queued[1].body.operation);
  assert.equal(posts.length, 0);
});

test("Lost responses are queued with the same operation, and denial never enters the outbox", async () => {
  for (const denied of [false, true]) {
    const queued = [],
      denials = [];
    const form = siteForm(1, {
      failure: denied ? { status: 403 } : { code: "NETWORK_UNAVAILABLE" },
      enqueue: async (path, body) => queued.push({ path, body }),
      onDenied: () => denials.push(true),
    });
    await new Promise(setImmediate);
    form.press("Issues");
    form.press("East");
    form.press("Steel");
    form.input("Issue code", "R8");
    form.input("Issue title", "Access ramp");
    form.input("Issue description", "Review before delivery");
    form.press("Submit field issue");
    await new Promise(setImmediate);
    if (denied) {
      assert.equal(queued.length, 0);
      assert.deepEqual(denials, [true]);
    } else {
      assert.equal(queued.length, 1);
      assert.equal(queued[0].path, "issues");
      assert.deepEqual(queued[0].body, form.posts[0].body);
    }
  }
});
test("A conflict is corrected explicitly and keeps the original until the queue accepts the replacement", async () => {
  const queued = [];
  const old = {
    task: "site:issues:xyz",
    project: "site",
    state: "conflict",
    message: "Code already used",
    body: JSON.stringify({
      operation: "xyz",
      title: "Bay door",
      code: "A",
      description: "Blocked",
      packageId: "2",
      locationId: "b",
    }),
  };
  const { press, input, posts } = siteForm(0, {
    conflicts: [old],
    enqueue: async (path, body, row) => {
      queued.push({ path, body, row });
      if (queued.length === 1) throw Error("No storage");
    },
  });
  await new Promise(setImmediate);
  press("Review and correct");
  input("Issue code", "B");
  press("Queue field issue");
  await new Promise(setImmediate);
  press("Queue field issue");
  await new Promise(setImmediate);
  assert.equal(posts.length, 0);
  assert.equal(queued.length, 2);
  assert.deepEqual(queued[1], queued[0]);
  assert.equal(queued[1].row, old);
  assert.equal(queued[1].body.code, "B");
  assert.equal(queued[1].body.title, "Bay door");
  assert.notEqual(queued[1].body.operation, "xyz");
});

test("A manual retry during a slow sync schedules one fresh pass after reconnect", async () => {
  const source = readFileSync("apps/mobile/App.tsx", "utf8");
  const fn = source.slice(
    source.indexOf("  async function sync(ss:"),
    source.indexOf("  useEffect(", source.indexOf("  async function sync(ss:")),
  );
  let start, release;
  const started = new Promise((r) => {
      start = r;
    }),
    pending = new Promise((r) => {
      release = r;
    });
  let calls = 0,
    delivered = 0;
  const scope = {
    syncing: { current: false },
    pendingSync: { current: null },
    valid: () => true,
    writes: { current: Promise.resolve() },
    selected: { current: "" },
    handleFactorRequest: async () => false,
    store: {
      drafts: async () => [{ state: "queued", task: "receipt", body: "one" }],
      delivered: async () => {
        delivered++;
        return true;
      },
    },
    sendQueuedRow: async () => {
      calls++;
      if (calls === 1) {
        start();
        await pending;
        throw Error("transient");
      }
      return "Received";
    },
    setMessage() {},
    reloadQueue: async () => {},
    setLastSyncAt() {},
    setTimeout,
    serviceUnavailable: "unreachable",
    setServiceReachable() {},
  };
  runInNewContext(
    ts.transpileModule(fn, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText,
    scope,
  );
  const session = { owner: "worker" };
  const first = scope.sync(session);
  await started;
  const a = scope.sync(session),
    b = scope.sync(session);
  assert.equal(calls, 1);
  release();
  await Promise.all([first, a, b]);
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(calls, 2);
  assert.equal(delivered, 1);
});

test("Diary and issue forms never share an invisible location or discard each other's text", async () => {
  const { press, input, controls, posts } = siteForm();
  await new Promise(setImmediate);
  const field = (name) => controls().find((n) => n.props.label === name);
  assert.equal(Boolean(field("Issue code")), false);
  press("East");
  press("Steel");
  input("Work log summary", "Keep this");
  press("Issues");
  assert.equal(Boolean(field("Work log summary")), false);
  input("Issue code", "ISS");
  input("Issue title", "Edge");
  input("Issue description", "Field note");
  press("Submit field issue", true);
  press("West");
  press("Concrete");
  press("Diary");
  assert.equal(field("Work log summary").props.value, "Keep this");
  press("Night");
  input("Weather", "Cloudy");
  input("Crew count", "3");
  input("Equipment count", "0");
  press("Save daily work log");
  await new Promise(setImmediate);
  assert.equal(posts[0].body.locationId, "b");
  press("Issues");
  assert.equal(field("Issue title").props.value, "Edge");
  press("Submit field issue");
  assert.equal(posts[1].body.locationId, "a");
  assert.equal(posts[1].body.packageId, "1");
  await new Promise(setImmediate);
  press("Instructions");
  assert.equal(Boolean(field("Issue title")), false);
  assert.equal(Boolean(field("Log date (YYYY-MM-DD)")), false);
});

const oneSite = {
  projectDate: "2026-12-14",
  locations: [{ id: "a", name: "West" }],
  packages: [{ id: "2", name: "Steel" }],
};
function enterDiary({ input, press }) {
  press("Night");
  input("Weather", "Light rain");
  input("Crew count", "2");
  input("Equipment count", "1");
  input("Work log summary", "Shuttering completed");
}
test("offline diary rejects impossible dates and excessive notes before queueing", async () => {
  const queued = [];
  const form = siteForm(0, {
    online: false,
    offlineData: oneSite,
    enqueue: async (_, body) => queued.push(body),
  });
  await new Promise(setImmediate);
  enterDiary(form);
  const save = "Queue daily work log";
  for (const value of [
    "2026-02-29",
    "2024-02-30",
    "2026-04-31",
    "2026-13-10",
    "0000-04-01",
    "",
  ]) {
    form.input("Log date (YYYY-MM-DD)", value);
    form.press(save, true);
  }
  form.input("Log date (YYYY-MM-DD)", "2028-02-29");
  form.input("Weather", "x".repeat(81));
  form.press(save, true);
  form.input("Weather", "x".repeat(80));
  form.input("Work log summary", "A".repeat(2001));
  form.press(save, true);
  form.input("Work log summary", "A".repeat(2000));
  form.press(save);
  await new Promise(setImmediate);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].logDate, "2028-02-29");
});
test("offline issues cannot exceed API field limits", async () => {
  const queued = [];
  const f = siteForm(0, {
    initialSection: "Issues",
    online: false,
    offlineData: oneSite,
    enqueue: async (_, body) => queued.push(body),
  });
  await new Promise(setImmediate);
  f.input("Issue code", "X");
  f.input("Issue title", "Check");
  f.input("Issue description", "Details");
  for (const [label, max] of [
    ["Issue code", 40],
    ["Issue title", 180],
    ["Issue description", 2000],
  ]) {
    f.input(label, "a".repeat(max + 1));
    f.press("Queue field issue", true);
    f.input(label, "a".repeat(max));
  }
  f.press("Queue field issue");
  await new Promise(setImmediate);
  assert.equal(queued.length, 1);
});
test("two taps before the next render start only one save and lock fields until the response", async () => {
  let release;
  const delayed = new Promise((r) => {
    release = r;
  });
  const queued = [];
  const f = siteForm(0, {
    online: false,
    offlineData: oneSite,
    enqueue: async (_, body) => {
      queued.push(body);
      await delayed;
    },
  });
  await new Promise(setImmediate);
  enterDiary(f);
  const submit = f
    .controls()
    .find((n) => n.children.join("") === "Queue daily work log");
  submit.props.onPress();
  submit.props.onPress();
  assert.equal(queued.length, 1);
  assert.equal(
    f.controls().find((n) => n.props.label === "Work log summary").props
      .editable,
    false,
  );
  release();
  await new Promise(setImmediate);
  assert.equal(
    f.controls().find((n) => n.props.label === "Work log summary").props
      .editable,
    true,
  );
});
test("a refresh after midnight cannot silently change the project date on an unfinished diary", async () => {
  const f = siteForm();
  await new Promise(setImmediate);
  f.press("East");
  f.press("Steel");
  enterDiary(f);
  f.data.projectDate = "2026-12-15";
  const refresh = f
    .controls()
    .find((n) => n.children.join("") === "Refresh site records");
  refresh.props.onPress();
  await new Promise(setImmediate);
  assert.equal(
    f.controls().find((n) => n.props.label === "Log date (YYYY-MM-DD)").props
      .value,
    "2026-12-12",
  );
});

test("a partial site diary can be saved, resumed after restart and queued once without posting a draft", async () => {
  let saved;
  const queued = [],
    saveDraft = async (path, body, previous) => {
      assert.equal(previous, saved);
      saved = {
        task: "site:" + path + ":" + body.operation,
        project: "site",
        state: "draft",
        body: JSON.stringify(body),
      };
    };
  const fresh = siteForm(0, { saveDraft });
  await new Promise(setImmediate);
  fresh.press("East");
  fresh.press("Steel");
  fresh.input("Work log summary", "Handrail pending");
  fresh.input("Crew count", "003");
  fresh.press("Save for later");
  await new Promise(setImmediate);
  assert.equal(fresh.posts.length, 0);
  assert.equal(JSON.parse(saved.body).crewCount, "003");
  const f = siteForm(0, {
    drafts: [saved],
    saveDraft,
    enqueue: async (path, body, row) => queued.push({ path, body, row }),
  });
  await new Promise(setImmediate);
  f.press("Continue diary");
  const field = (name) => f.controls().find((n) => n.props.label === name);
  assert.equal(field("Work log summary").props.value, "Handrail pending");
  assert.equal(field("Crew count").props.value, "003");
  f.press("Night");
  f.input("Weather", "Clear");
  f.input("Equipment count", "0");
  f.press("Queue daily work log");
  await new Promise(setImmediate);
  assert.equal(f.posts.length, 0);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].row, saved);
  assert.equal(queued[0].body.crewCount, 3);
  assert.equal(queued[0].body.locationId, "b");
  assert.equal(queued[0].body.packageId, "2");
  assert.notEqual(queued[0].body.operation, JSON.parse(saved.body).operation);
});
function incompleteIssue() {
  return {
    task: "site:issues:123",
    project: "site",
    state: "draft",
    body: JSON.stringify({
      operation: "123",
      code: "",
      title: "Missing delivery",
      description: "",
      locationId: "a",
      packageId: "1",
    }),
  };
}
test("an issue without a code stays an issue and failure to update it preserves edits", async () => {
  const draft = incompleteIssue();
  let called = 0;
  const f = siteForm(0, {
    initialSection: "Issues",
    drafts: [draft],
    saveDraft: async (path, body, row) => {
      called++;
      assert.equal(row, draft);
      assert.equal(path, "issues");
      assert.equal(body.title, "Check delivery");
      throw Error("Storage full");
    },
  });
  await new Promise(setImmediate);
  f.press("Continue issue");
  const field = (name) => f.controls().find((n) => n.props.label === name);
  assert.equal(field("Issue title").props.value, "Missing delivery");
  f.input("Issue title", "Check delivery");
  f.press("Save for later");
  await new Promise(setImmediate);
  assert.equal(called, 1);
  assert.equal(field("Issue title").props.value, "Check delivery");
  assert.equal(JSON.parse(draft.body).title, "Missing delivery");
  f.press("Queue field issue", true);
});
test("a saved draft cannot hide active typing and deletion requires confirmation", async () => {
  const draft = incompleteIssue(),
    removed = [];
  const f = siteForm(0, {
    initialSection: "Issues",
    drafts: [draft],
    deleteDraft: async (row) => removed.push(row),
  });
  await new Promise(setImmediate);
  f.input("Issue title", "Another issue");
  f.press("Continue issue", true);
  f.press("Delete draft");
  f.press("Keep draft");
  assert.equal(removed.length, 0);
  f.press("Delete draft");
  f.press("Confirm delete");
  await new Promise(setImmediate);
  assert.deepEqual(removed, [draft]);
  assert.equal(
    f.controls().find((n) => n.props.label === "Issue title").props.value,
    "Another issue",
  );
});

test("offline site editor leaves room for the draft and prioritizes continue over delete", async () => {
  const f = siteForm(0, {
    online: false,
    offlineData: oneSite,
    initialSection: "Issues",
    drafts: [incompleteIssue()],
    deleteDraft: async () => {},
  });
  await new Promise(setImmediate);
  const button = (label) =>
    f.controls().find((n) => n.children.join("") === label);
  assert.equal(button("Refresh site records"), undefined);
  assert.equal(button("Continue issue").props.tone, "info");
  assert.notEqual(button("Delete draft").props.tone, "info");
});
