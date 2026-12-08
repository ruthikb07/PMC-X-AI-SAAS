import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
const state = JSON.parse(readFileSync("docs/DEVELOPMENT_STATE.json", "utf8"));
const groups = readFileSync("docs/product-scope.tsv", "utf8")
  .trim()
  .split(/\r?\n/)
  .slice(1);
const rows = groups.flatMap((line) => {
  const [prefix, phase, area, names] = line.split("\t");
  return names.split("|").map((name, i) => {
    const id = prefix + String(i + 1).padStart(2, "0");
    const status = Object.keys(state.coverage).filter((s) =>
      state.coverage[s].includes(id),
    );
    if (status.length > 1) throw Error("Duplicate status " + id);
    return {
      id,
      phase,
      area,
      name,
      status: status[0] ?? "Not started",
      evidence: state.evidence[id] ?? "docs/ACCEPTANCE.md",
    };
  });
});
const ids = new Set(rows.map((r) => r.id));
for (const id of Object.values(state.coverage).flat()) {
  if (!ids.has(id)) throw Error("Unknown requirement " + id);
}
for (const row of rows) {
  if (row.status !== "Not started" && !existsSync(row.evidence))
    throw Error("Missing evidence for " + row.id);
}
const head = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const next = state.queue.find((t) => t.status === "actionable");
if (!next) throw Error("Record a next action or document closure.");
if (typeof next.action !== "string" || !next.action.trim())
  throw Error(
    "The actionable queue item must describe an executable action: " + next.id,
  );
if (process.argv.includes("--render")) {
  const matrix =
    [
      "# Requirements traceability",
      "",
      "PDR is canonical. Row scope follows the master directive. The acceptance report separately maps MVP-01 through MVP-12 and their limits.",
      "",
      "| ID | Area | Requirement | Phase | Status | Evidence |",
      "|---|---|---|---|---|---|",
      ...rows.map(
        (r) =>
          "| " +
          [
            r.id,
            r.area,
            r.name,
            r.phase,
            r.status,
            r.status === "Not started"
              ? "Pending implementation"
              : "[" + r.evidence + "](../" + r.evidence + ")",
          ].join(" | ") +
          " |",
      ),
    ].join("\n") + "\n";
  writeFileSync("docs/REQUIREMENTS_TRACEABILITY_MATRIX.md", matrix);
  const areas = [...new Set(rows.map((x) => x.area))];
  writeFileSync(
    "docs/FEATURE_REGISTRY.md",
    [
      "# Feature registry",
      "",
      "[Requirements and evidence](REQUIREMENTS_TRACEABILITY_MATRIX.md).",
      "",
      "| Area | Requirements | Verified | Implemented | In progress | Blocked | Not started |",
      "|---|---:|---:|---:|---:|---:|---:|",
      ...areas.map((a) => {
        const sub = rows.filter((r) => r.area === a);
        return (
          "| " +
          [
            a,
            sub.length,
            ...[
              "Verified",
              "Implemented",
              "In progress",
              "Externally blocked",
              "Not started",
            ].map((s) => sub.filter((r) => r.status === s).length),
          ].join(" | ") +
          " |"
        );
      }),
    ].join("\n") + "\n",
  );
  state.completedRequirements = rows
    .filter((r) => r.status === "Verified")
    .map((r) => r.id);
  state.incompleteRequirements = rows
    .filter((r) => !["Verified", "Externally blocked"].includes(r.status))
    .map((r) => r.id);
  state.blockedRequirements = rows
    .filter((r) => r.status === "Externally blocked")
    .map((r) => r.id);
  state.currentGitCommit = {
    ref: "HEAD",
    resolveWith: "node scripts/controller.mjs",
    parentAtRender: head,
  };
  state.nextExecutableAction = next.action;
  writeFileSync(
    "docs/DEVELOPMENT_STATE.json",
    JSON.stringify(state, null, 2) + "\n",
  );
  writeFileSync(
    "docs/NEXT_ACTION.md",
    "# Next executable action\n\n" +
      next.action +
      "\n\nRecover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.\n",
  );
}
console.log(
  JSON.stringify(
    { head, current: state.currentTask, next, requirements: rows.length },
    null,
    2,
  ),
);
