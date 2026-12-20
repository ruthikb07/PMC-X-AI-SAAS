import { test } from "node:test";
import assert from "node:assert/strict";
import { matches } from "../apps/web/app/components/module-strip.tsx";
import { workspaceHubs } from "../apps/web/app/lib/workspace-hubs.ts";
import { guides } from "../apps/web/app/lib/daily-guide.ts";
import { projectRoles } from "../packages/contracts/roles.ts";

const lookup = (role, query) =>
  matches(workspaceHubs(role), query).flatMap((h) =>
    h.items.map((i) => i.label),
  );
for (const [phrase, expected] of [
  ["How do I add a new worker?", "Project setup"],
  ["I want to see what is overdue", "Schedule"],
  ["where do I upload a drawing?", "Drawings"],
  ["record a delivery of cement", "Receiving"],
  ["how much money is left?", "Budgets"],
  ["Who owes me money?", "Receivables"],
  ["report a problem on site", "Issues & site log"],
  ["where are the latest plans?", "Drawings"],
  ["show my project health", "Control tower"],
  ["I need to pay a supplier", "Supplier payments"],
  ["Log today's site progress", "Reports"],
])
  test(phrase, () => assert.equal(lookup("manager", phrase)[0], expected));
test("each authorized task is discoverable, without revealing tools for another role", () => {
  for (const role of projectRoles) {
    const all = workspaceHubs(role).flatMap((h) => h.items.map((i) => i.label));
    for (const label of all)
      assert.equal(lookup(role, guides[label])[0], label, role + " " + label);
    assert.ok(
      lookup(role, "how much money is left?").every((label) =>
        all.includes(label),
      ),
    );
  }
  assert.equal(
    lookup("client_viewer", "how much money is left?").includes("Budgets"),
    false,
  );
});
