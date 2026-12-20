import test from "node:test";
import assert from "node:assert/strict";
import { matches } from "../apps/web/app/components/module-strip.tsx";
import { workspaceHubs } from "../apps/web/app/lib/workspace-hubs.ts";
test("plain-language search finds customer collections for managers and hides it for clients", () => {
  const search = (role) =>
    matches(workspaceHubs(role), "money owed").flatMap((h) =>
      h.items.map((i) => i.label),
    );
  assert.deepEqual(search("manager"), ["Receivables"]);
  assert.deepEqual(search("client_viewer"), []);
});
