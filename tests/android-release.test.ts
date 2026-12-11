import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { transformSync } from "esbuild";
import * as origins from "../packages/contracts/public-origin.ts";
import * as roles from "../packages/contracts/roles.ts";

// Run the actual mobile modules while substituting the native host on Node.
function mobileModule(
  file: string,
  dependencies: Record<string, unknown>,
  globals: Record<string, unknown> = {},
) {
  const code = transformSync(readFileSync("apps/mobile/" + file, "utf8"), {
    loader: file.endsWith("tsx") ? "tsx" : "ts",
    format: "cjs",
    jsx: "transform",
  }).code;
  const module = { exports: {} };
  new Function("module", "require", ...Object.keys(globals), code)(
    module,
    (name: string) =>
      dependencies[name] ??
      (name === "../../packages/contracts/public-origin" ? origins : {}),
    ...Object.values(globals),
  );
  return module.exports as Record<string, any>;
}
test("release requests require a configured remote HTTPS origin and development keeps emulator routing", async () => {
  async function request(
    value: string | undefined,
    dev: boolean,
    legacy?: string,
    web = "https://field.cos-qa.in",
  ) {
    let url = "";
    const { api } = mobileModule(
      "api.ts",
      {},
      {
        __DEV__: dev,
        process: {
          env: {
            EXPO_PUBLIC_WEB_ORIGIN: web,
            EXPO_PUBLIC_API_ORIGIN: value,
            EXPO_PUBLIC_API_URL: legacy,
          },
        },
        fetch: async (path: string) => {
          url = path;
          return Response.json({});
        },
      },
    );
    await api("/v1/workspace", null);
    return url;
  }
  for (const invalid of [
    undefined,
    "http://app.example.com",
    "https://app.example.com",
    "https://example.org",
    "https://foo.example.net.",
    "https://api.test",
    "https://qa.invalid",
    "https://office.localhost",
    "https://192.168.0.2",
    "https://172.20.1.1",
    "https://10.0.3.2",
    "https://[fd00::1]",
    "https://[::ffff:127.0.0.1]",
    "https://169.254.169.254",
    "https://localhost",
    "https://127.0.0.1:443",
    "https://10.0.2.2",
    "https://[::1]",
    "https://user:pass@host.test",
    "https://host.test/path",
  ]) {
    await assert.rejects(
      () => request(invalid, false, "https://ignored.example.com"),
      /API.*origin/i,
    );
  }
  assert.equal(
    await request("https://api.cos-qa.in///", false),
    "https://api.cos-qa.in/v1/workspace",
  );
  assert.equal(
    await request("http://localhost:3210", true),
    "http://localhost:3210/v1/workspace",
  );
  assert.equal(
    await request(undefined, true, "http://127.0.0.1:3210"),
    "http://127.0.0.1:3210/v1/workspace",
  );
  assert.equal(
    await request(undefined, true),
    "http://10.0.2.2:3210/v1/workspace",
  );
});

test("Ticket 10 release requires a separately validated web origin", async () => {
  for (const web of [
    undefined,
    "http://api.cos-qa.in",
    "https://app.example.org",
    "https://127.0.0.1",
    "https://site.test",
    "https://app.cos-qa.in/path",
  ]) {
    const mod = mobileModule(
      "api.ts",
      {},
      {
        __DEV__: false,
        process: {
          env: {
            EXPO_PUBLIC_API_ORIGIN: "https://api.cos-qa.in",
            EXPO_PUBLIC_WEB_ORIGIN: web,
          },
        },
      },
    );
    assert.equal(mod.origin, "");
    await assert.rejects(mod.api("/v1/workspace", null), /origin/i);
  }
});
test("Ticket 10 privacy link opens the canonical web page from Account", async () => {
  const host = fieldHost(200);
  let opened = "";
  Object.assign(host.deps["react-native"], {
    Linking: {
      openURL: async (url: string) => {
        opened = url;
      },
    },
  });
  Object.assign(host.deps["./api"], { webOrigin: "https://field.cos-qa.in" });
  await host.mount();
  await host.press("Account");
  await host.press("Privacy policy");
  assert.equal(opened, "https://field.cos-qa.in/privacy");
});

test("Ticket 10 distributed EAS builds run the release origin preflight", () => {
  const { scripts } = JSON.parse(
    readFileSync("apps/mobile/package.json", "utf8"),
  );
  assert.match(scripts?.["eas-build-post-install"] ?? "", /preflight/);
});
test("local Gradle release validates both origins before packaging", () => {
  const { configureReleaseSigning } = createRequire(import.meta.url)(
    "../apps/mobile/plugins/with-release-signing.cjs",
  );
  const prior = "android {\n    def constructionSigning = [:]\n}";
  const template =
    "android {\n    signingConfigs { }\n    release {\n        signingConfig signingConfigs.debug\n    }\n}";
  for (const source of [prior, template]) {
    const configured = configureReleaseSigning(source);
    assert.match(configured, /preReleaseBuild/);
    assert.match(configured, /deployment-preflight.mjs/);
    assert.equal(configureReleaseSigning(configured), configured);
  }
});
type Element = { type: any; props: Record<string, any>; children: any[] };
function elements(tree: any): Element[] {
  if (Array.isArray(tree)) return tree.flatMap(elements);
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...elements(tree.children)];
}
function fieldHost(
  status: number,
  code?: string,
  workspaceRole = "engineer",
  overviewRole = workspaceRole,
) {
  const ss = { token: "token-a", owner: "a", until: Date.now() + 3600000 };
  const secrets = new Map([["field-session", JSON.stringify(ss)]]);
  const rows = [
    { state: "draft", photo: "photo" },
    { state: "queued", operation: "stable-id" },
  ];
  const secure = {
    getItemAsync: async (key: string) => secrets.get(key),
    setItemAsync: async (key: string, value: string) => {
      secrets.set(key, value);
    },
    deleteItemAsync: async (key: string) => {
      secrets.delete(key);
    },
  };
  const effects: (() => unknown)[] = [];
  const state: any[] = [];
  let cursor = 0,
    mounted = false;
  const react = {
    createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
      type,
      props,
      children,
    }),
    useState: (value: unknown) => {
      const index = cursor++;
      if (!(index in state)) state[index] = value;
      return [
        state[index],
        (next: any) => {
          state[index] = typeof next === "function" ? next(state[index]) : next;
        },
      ];
    },
    useRef: (current: unknown) => (state[cursor++] ??= { current }),
    useEffect: (effect: () => unknown) => {
      if (!mounted) effects.push(effect);
    },
  };
  const project = { id: "p", role: "engineer" };
  const workspace = {
    user: { email: "field@example.invalid" },
    projects: [project],
  };
  const store = {
    cached: async (_owner: string, key: string) =>
      key === "workspace" ? workspace : null,
    otherOwners: async (owner: string) =>
      owner !== ss.owner ? [ss.owner] : [],
    drafts: async () => [],
    cache: async () => {},
    purge: async () => {
      rows.length = 0;
    },
  };
  let signedIn = status === 200,
    loginOwner = "a";
  const requests: string[] = [];
  const deps = {
    react,
    "react-native": {
      Keyboard: {
        addListener: () => ({ remove() {} }),
        isVisible: () => false,
      },
      BackHandler: { addEventListener: () => ({ remove() {} }) },
    },
    "./document-back": mobileModule("document-back.ts", { react }),
    "expo-secure-store": secure,
    "./store": store,
    "../../packages/contracts/roles": roles,
    "@react-native-community/netinfo": {
      addEventListener(callback: (state: unknown) => void) {
        callback({ isConnected: true });
      },
    },
    "./field-ui": { s: {} },
    "./background-delivery": { configureBackgroundDelivery: async () => false },
    "./api": {
      ...mobileModule("api.ts", {}, { __DEV__: true, process: { env: {} } }),
      api: async (path: string) => {
        requests.push(path);
        if (path === "/api/auth/sign-in/email") {
          signedIn = true;
          return { data: { user: { id: loginOwner } }, token: "new-token" };
        }
        if (path === "/v1/security/session")
          return { data: { challengeRequired: false } };
        if (path === "/api/auth/sign-out")
          throw Object.assign(Error("Offline"), {
            code: "NETWORK_UNAVAILABLE",
          });
        if (path === "/v1/workspace")
          return {
            data: {
              ...workspace,
              projects: [{ ...project, role: workspaceRole }],
            },
          };
        if (path.endsWith("/documents?includePdf=true")) return { data: [] };
        if (signedIn && status !== 404)
          return { data: { tasks: [], reports: [], role: overviewRole } };
        throw Object.assign(Error("denied"), { status, code });
      },
    },
  };
  const app = mobileModule("App.tsx", deps);
  const render = () => {
    cursor = 0;
    return app.default().children[0].type();
  };
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  async function mount() {
    render();
    mounted = true;
    effects.splice(0).forEach((effect) => effect());
    await settle();
  }
  async function press(label: string) {
    const node = elements(render()).find(
      (n) =>
        n.props?.accessibilityLabel === label ||
        (n.children.includes(label) && n.props?.onPress),
    );
    assert.ok(node, "Missing control " + label);
    node.props.onPress();
    await settle();
  }
  return {
    mount,
    rows,
    secrets,
    ss,
    requests,
    render,
    press,
    app,
    deps,
    async signIn(owner: string) {
      loginOwner = owner;
      await press("Sign in");
    },
  };
}
test("restoring a session that receives 401 locks the app and retains queued and editable work", async () => {
  const host = fieldHost(401);
  await host.mount();
  assert.equal(host.secrets.has("field-session"), false);
  assert.deepEqual(host.rows, [
    { state: "draft", photo: "photo" },
    { state: "queued", operation: "stable-id" },
  ]);
  assert.equal(host.secrets.get("field-owner"), host.ss.owner);
  await host.signIn("a");
  assert.equal(host.secrets.get("field-owner"), "a");
  assert.equal(host.rows[1]?.operation, "stable-id");
  assert.equal(
    JSON.parse(host.secrets.get("field-session")!).token,
    "new-token",
  );
  await host.press("Account");
  await host.press("Sign out and clear device data");
  assert.equal(host.rows.length, 0);
  assert.equal(host.secrets.has("field-session"), false);
});
test("MFA retains the previous owner across process death so a different sign-in can wipe their work", async () => {
  const host = fieldHost(403, "MFA_REQUIRED");
  await host.mount();
  assert.equal(host.secrets.get("field-owner"), host.ss.owner);
  assert.equal(host.secrets.has("field-session"), false);
  assert.equal(host.rows.length, 2);
  await host.press("Cancel sign-in");
  await host.signIn("b");
  assert.equal(host.rows.length, 0);
  assert.equal(host.secrets.get("field-owner"), "b");
  const revoked = fieldHost(404);
  await revoked.mount();
  assert.equal(revoked.rows.length, 0);
  assert.equal(revoked.secrets.has("field-session"), false);
});
test("background authentication failure pauses later worker executions for that credential", async () => {
  for (const [status, code] of [
    [401, ""],
    [403, "MFA_REQUIRED"],
  ] as const) {
    let work!: () => Promise<number>;
    let attempts = 0;
    const secrets = new Map([
      [
        "field-session",
        JSON.stringify({
          owner: "a",
          token: "token",
          until: Date.now() + 60000,
        }),
      ],
    ]);
    mobileModule("background-delivery.ts", {
      "react-native": { Platform: { OS: "android" } },
      expo: { requireOptionalNativeModule: () => true },
      "expo-task-manager": {
        defineTask: (_: string, fn: typeof work) => {
          work = fn;
        },
      },
      "expo-background-task": {
        BackgroundTaskResult: { Success: 1, Failed: 2 },
      },
      "expo-secure-store": {
        getItemAsync: async (key: string) => secrets.get(key),
        setItemAsync: async (key: string, value: string) => {
          secrets.set(key, value);
        },
      },
      "./api": mobileModule(
        "api.ts",
        {},
        { __DEV__: true, process: { env: {} } },
      ),
      "./store": { nextQueued: async () => ({ project: "p", task: "t" }) },
      "./queued-delivery": {
        sendQueuedRow: async () => {
          attempts++;
          throw Object.assign(Error("denied"), { status, code });
        },
      },
    });
    await work();
    await work();
    assert.equal(attempts, 1);
  }
});
test("mobile project pages enforce role capabilities and preserve viewer status and documents", () => {
  const { mobilePageAllowed } = mobileModule("App.tsx", {
    "../../packages/contracts/roles": roles,
  });
  for (const role of roles.projectRoles) {
    for (const page of ["Today", "Tasks", "Documents"])
      assert.equal(mobilePageAllowed(role, page), true);
  }
  for (const page of [
    "Capture",
    "Defects",
    "Incidents",
    "Snag repairs",
    "Receiving",
    "Requisitions",
    "Work permits",
    "Attendance",
    "Measurements",
    "Site execution",
    "Notifications",
  ])
    assert.equal(mobilePageAllowed("client_viewer", page), false, page);
  assert.equal(mobilePageAllowed("qa_hse", "Defects"), true);
  assert.equal(mobilePageAllowed("procurement_store", "Receiving"), true);
  assert.equal(mobilePageAllowed("commercial_manager", "Measurements"), true);
  assert.equal(mobilePageAllowed("planner", "Capture"), false);
});

function archive(name: string, alignment: number, compressed: boolean) {
  const elf = Buffer.alloc(64 + 2 * 56);
  elf.write("\x7fELF", "latin1");
  elf[4] = 2;
  elf[5] = 1;
  elf[6] = 1;
  elf.writeUInt16LE(3, 16);
  elf.writeUInt16LE(name.includes("x86_64") ? 62 : 183, 18);
  elf.writeUInt32LE(1, 20);
  elf.writeBigUInt64LE(64n, 32);
  elf.writeUInt16LE(64, 52);
  elf.writeUInt16LE(56, 54);
  elf.writeUInt16LE(2, 56);
  for (const [i, align] of [65536, alignment].entries()) {
    elf.writeUInt32LE(1, 64 + i * 56);
    elf.writeBigUInt64LE(BigInt(align), 64 + i * 56 + 48);
  }
  const data = compressed ? deflateRawSync(elf) : elf;
  const filename = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(compressed ? 8 : 0, 8);
  local.writeUInt32LE(crc32(elf), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(elf.length, 22);
  local.writeUInt16LE(filename.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  local.copy(central, 6, 4, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + filename.length, 12);
  end.writeUInt32LE(local.length + filename.length + data.length, 16);
  return Buffer.concat([local, filename, data, central, filename, end]);
}
test("16 KB verifier checks every PT_LOAD in stored APK and compressed AAB libraries", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cos-elf-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [ext, name] of [
    ["apk", "lib/arm64-v8a/libgood.so"],
    ["aab", "base/lib/x86_64/libtest.so"],
  ]) {
    const file = join(dir, "test." + ext);
    for (const align of [16384, 4096]) {
      writeFileSync(file, archive(name, align, ext === "aab"));
      const run = spawnSync(
        process.execPath,
        ["scripts/verify-android-16kb.mjs", file],
        { encoding: "utf8" },
      );
      assert.equal(run.status, align === 16384 ? 0 : 1, run.stderr);
      assert.ok((run.stdout + run.stderr).includes(name));
      assert.ok((run.stdout + run.stderr).includes(String(align)));
    }
  }
});
test("EAS profiles select an internal development client, staging APK and incrementing production AAB", () => {
  const { build, cli } = JSON.parse(
    readFileSync("apps/mobile/eas.json", "utf8"),
  );
  assert.equal(cli.appVersionSource, "remote");
  assert.equal(build.development?.developmentClient, true);
  assert.equal(build.development.distribution, "internal");
  assert.equal(build.preview.distribution, "internal");
  assert.equal(build.preview.android.buildType, "apk");
  assert.equal(build.preview.environment, "preview");
  assert.equal(build.production.environment, "production");
  assert.equal(build.production.autoIncrement, true);
  assert.equal(
    build.production.android?.buildType ?? "app-bundle",
    "app-bundle",
  );
});

test("viewer opens the issued PDF list through the endpoint authorized for all project roles", async () => {
  const host = fieldHost(200, undefined, "client_viewer");
  await host.mount();
  await host.press("Documents");
  const panel = elements(host.render()).find(
    (n) => n.props?.session && n.props.project === "p",
  );
  assert.ok(
    panel && typeof panel.type === "function",
    "Missing issued-document reader",
  );
  const effects: (() => unknown)[] = [];
  host.deps.react.useEffect = (effect) => {
    effects.push(effect);
  };
  panel.type(panel.props);
  effects.forEach((effect) => effect());
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(host.requests.includes("/v1/projects/p/documents?includePdf=true"));
});
test("a fresh viewer overview immediately removes capture even if the workspace grant was stale", async () => {
  const host = fieldHost(200, undefined, "engineer", "client_viewer");
  await host.mount();
  assert.equal(
    elements(host.render()).some(
      (n) => n.props?.accessibilityLabel === "Capture",
    ),
    false,
  );
});
test("gaining manager access preserves existing engineer drafts", async () => {
  const host = fieldHost(200, undefined, "manager");
  await host.mount();
  assert.equal(host.rows.length, 2);
});

test("first sign-in after upgrading an old MFA-locked install purges the other account's orphaned drafts", async () => {
  const host = fieldHost(200);
  host.secrets.delete("field-session");
  await host.mount();
  await host.signIn("b");
  assert.equal(host.secrets.get("field-owner"), "b");
  assert.equal(host.rows.length, 0);
});
test("a release with an invalid origin keeps restored credentials and cached UI locked", async () => {
  const host = fieldHost(200);
  Object.assign(host.deps["./api"], { origin: "" });
  await host.mount();
  assert.equal(host.requests.length, 0);
  assert.equal(
    elements(host.render()).some(
      (n) => n.props?.accessibilityLabel === "Account",
    ),
    false,
  );
  assert.equal(host.rows.length, 2);
});
test("Ticket 9 portrait IME uses resize and restores single-line tabs on hide", () => {
  const config = JSON.parse(readFileSync("apps/mobile/app.json", "utf8"));
  assert.equal(config.expo.android.softwareKeyboardLayoutMode, "resize");
  const src = readFileSync("apps/mobile/App.tsx", "utf8");
  for (const marker of [
    "keyboardDidHide",
    "keyboardDidShow",
    "KeyboardAvoidingView",
    "numberOfLines={1}",
    "!keyboardOpen",
  ])
    assert.ok(src.includes(marker), marker);
});
test("Ticket 9 Back dismisses the visible keyboard before draft, PDF and tab navigation", () => {
  const { fieldBackDestination } = mobileModule("App.tsx", {});
  assert.equal(fieldBackDestination(true, "Capture", true), "keyboard");
  assert.equal(fieldBackDestination(false, "Capture", true), "Tasks");
  assert.equal(fieldBackDestination(false, "Account", false), "Today");
  assert.equal(fieldBackDestination(false, "Today", false), null);
  for (const file of ["Drawings.tsx", "App.tsx"])
    assert.ok(
      readFileSync("apps/mobile/" + file, "utf8").includes("useDocumentBack"),
    );
});
test("Ticket 9 offline explicit sign-out reports completed device cleanup", async () => {
  const host = fieldHost(200);
  await host.mount();
  await host.press("Account");
  await host.press("Sign out and clear device data");
  assert.ok(
    elements(host.render()).some((n) =>
      n.children.includes("Signed out on this device and cleared local data."),
    ),
  );
  assert.equal(host.rows.length, 0);
});
test("Ticket 9 speech model download handles scheduled and terminal callbacks", () => {
  const kt = readFileSync(
    "apps/mobile/plugins/VoiceDictationModule.kt",
    "utf8",
  );
  for (const key of [
    "ERROR_LANGUAGE_UNAVAILABLE",
    "checkRecognitionSupport",
    "triggerModelDownload",
    "onProgress",
    "onScheduled",
    "onSuccess",
    "onError",
  ])
    assert.ok(kt.includes(key), key);
});
test("Ticket 9 self deletion available from Account and public web route", async () => {
  const host = fieldHost(200);
  await host.mount();
  await host.press("Account");
  assert.ok(
    elements(host.render()).some((n) => n.children.includes("Delete account")),
  );
  assert.ok(
    readFileSync("apps/web/app/delete-account/page.tsx", "utf8").includes(
      "Construction OS",
    ),
  );
});
