import test from "node:test";
import assert from "node:assert/strict";
import { connectTrial, checkTrialMetro } from "../scripts/trial-connect.mjs";

const phone = "abc device product:p model:SM_S938B device:d transport_id:78";
const other = "xyz device product:q model:CPH2495 device:d transport_id:2";
function harness(devices, mappings = []) {
  const writes = [];
  function adb(...args) {
    const command = args.join(" ");
    if (command === "devices -l") return devices.join("\n");
    assert.match(command, /^-t 78 /);
    if (command.endsWith("getprop ro.product.model")) return "SM-S938B";
    if (
      command.endsWith(
        "pm list packages --user current com.constructionos.field.pilot",
      )
    )
      return "package:com.constructionos.field.pilot";
    if (command.endsWith("reverse --list")) return mappings.join("\n");
    assert.match(command, /reverse --no-rebind tcp:/);
    mappings.push("UsbFfs " + args.slice(-2).join(" "));
    writes.push(args.slice(-2).join(" "));
  }
  return { run: () => connectTrial(adb), writes };
}
test("check only the active Android profile even when another profile has the trial installed", () => {
  const id = "com.constructionos.field.pilot";
  const checked = [];
  function adb(...args) {
    const c = args.join(" ");
    if (c === "devices -l") return phone;
    if (c.endsWith("getprop ro.product.model")) return "SM-S938B";
    if (c.includes("pm list packages")) {
      checked.push(c);
      if (c === "-t 78 shell pm list packages --user current " + id) return "";
      return "package:" + id;
    }
    throw Error("The wrong profile must not reach USB mappings");
  }
  assert.throws(() => connectTrial(adb), /not installed/);
  assert.deepEqual(checked, [
    "-t 78 shell pm list packages --user current " + id,
  ]);
});

test("one matching authorized USB trial device, leaving other phones and existing mappings alone", () => {
  const trial = harness([phone, other], ["UsbFfs tcp:3210 tcp:3210"]);
  trial.run();
  trial.run();
  assert.deepEqual(trial.writes, ["tcp:8081 tcp:18092"]);
});
test("no device selection by guessing when missing, unauthorized, wireless or ambiguous", () => {
  for (const rows of [
    [other],
    [phone, phone],
    [phone.replace(" device ", " unauthorized ")],
    [phone.replace("abc", "192.0.2.5:5555")],
  ]) {
    const trial = harness(rows);
    assert.throws(trial.run, /one authorized/);
    assert.deepEqual(trial.writes, []);
  }
});
test("another app's Metro mapping is left untouched", () => {
  const trial = harness([phone], ["UsbFfs tcp:8081 tcp:8081"]);
  assert.throws(trial.run, /already in use/);
  assert.deepEqual(trial.writes, []);
});

const androidManifest = {
  extra: { expoClient: { slug: "construction-os" } },
  launchAsset: {
    url: "http://127.0.0.1:18092/apps/mobile/index.bundle?platform=android",
  },
};
const trialScript = "Continue issue · Save for later · Continue diary";
function server(manifest, bundle = new Response(trialScript)) {
  return async (path, options) => {
    if (path === "18092/status") return new Response("packager-status:running");
    if (path === "18092/") {
      assert.equal(options.headers["expo-platform"], "android");
      return manifest;
    }
    assert.equal(path, "18092/apps/mobile/index.bundle?platform=android");
    return bundle;
  };
}
test("Metro running with a broken app manifest cannot pass the trial check", async () => {
  await assert.rejects(
    checkTrialMetro(server(new Response("EPERM", { status: 500 }))),
    /manifest/i,
  );
});
test("a different project or an unavailable Android bundle cannot pass", async () => {
  await assert.rejects(
    checkTrialMetro(server(Response.json({ ...androidManifest, extra: {} }))),
    /Construction OS/,
  );
  await assert.rejects(
    checkTrialMetro(
      server(
        Response.json({
          ...androidManifest,
          launchAsset: { url: "https://example.test/private" },
        }),
      ),
    ),
    /bundle/i,
  );
  await assert.rejects(
    checkTrialMetro(
      server(
        Response.json(androidManifest),
        new Response("error", { status: 500 }),
      ),
    ),
    /bundle/i,
  );
});
test("the trial can load the Android entry file on the local server", async () => {
  await checkTrialMetro(server(Response.json(androidManifest)));
});

function androidServer(code, modified) {
  return server(
    Response.json(androidManifest),
    new Response(code, {
      headers: { "Last-Modified": new Date(modified).toUTCString() },
    }),
  );
}
test("a cached Android bundle older than the field screens is rejected before connecting USB", async () => {
  const saved = Date.UTC(2026, 11, 13);
  await assert.rejects(
    checkTrialMetro(androidServer(trialScript, saved), saved + 1000),
    /older.*restart Metro/i,
  );
  await checkTrialMetro(androidServer(trialScript, saved), saved + 999);
});
test("a nonempty but stale Android script cannot stand in for the offline editor", async () => {
  await assert.rejects(
    checkTrialMetro(androidServer("old field screen", Date.now()), 0),
    /offline.*restart Metro/i,
  );
});
