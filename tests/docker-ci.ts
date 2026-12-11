import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const yaml = createRequire(import.meta.url)("js-yaml");

test("Linux CI builds both amd64 images without publishing", () => {
  const ci = yaml.load(readFileSync(".github/workflows/ci.yml", "utf8"));
  assert.deepEqual(ci.permissions, { contents: "read" });
  const job = ci.jobs.docker;
  assert.ok(job, "missing docker job");
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.equal(job.needs, undefined);
  type Step = { uses?: string; with?: Record<string, string | boolean> };
  const steps: Step[] = job.steps;
  assert.ok(steps.some((step) => step.uses === "actions/checkout@v7"));
  assert.ok(
    steps.some((step) => step.uses === "docker/setup-buildx-action@v4"),
  );
  for (const image of ["api", "web"]) {
    const build = steps.find(
      (step) =>
        step.uses === "docker/build-push-action@v7" &&
        step.with?.file === "Dockerfile." + image,
    )?.with;
    assert.ok(build, "missing build for " + image);
    assert.equal(build.platforms, "linux/amd64");
    assert.equal(build.push, false);
    assert.match(String(build["cache-from"]), /^type=gha(?:,|$)/);
    assert.match(String(build["cache-to"]), /^type=gha,mode=max(?:,|$)/);
    if (image === "web")
      assert.equal(
        build["build-args"],
        "API_INTERNAL_ORIGIN=https://ci.example.invalid",
      );
  }
});

for (const image of ["api", "web"]) {
  test(`Cloud Build publishes the ${image} image to Mumbai Artifact Registry`, () => {
    const config = yaml.load(readFileSync(`cloudbuild.${image}.yaml`, "utf8"));
    assert.equal(config.substitutions._REGION, "asia-south1");
    assert.equal(config.substitutions._REPO, "cos");
    assert.equal(config.substitutions._TAG, "latest");
    const tag = `\${_REGION}-docker.pkg.dev/$PROJECT_ID/\${_REPO}/${image}:\${_TAG}`;
    assert.deepEqual(config.images, [tag]);
    const [step] = config.steps;
    assert.equal(step.name, "gcr.io/cloud-builders/docker");
    assert.deepEqual(step.args, [
      "build",
      "-f",
      `Dockerfile.${image}`,
      "-t",
      tag,
      ...(image === "web"
        ? ["--build-arg=API_INTERNAL_ORIGIN=${_API_INTERNAL_ORIGIN}"]
        : []),
      ".",
    ]);
  });
}

test("GCS deletes only versions noncurrent for 30 days with at least 3 newer versions", () => {
  const policy = JSON.parse(readFileSync("infra/gcs-lifecycle.json", "utf8"));
  assert.deepEqual(policy.rule, [
    {
      action: { type: "Delete" },
      condition: {
        isLive: false,
        daysSinceNoncurrentTime: 30,
        numNewerVersions: 3,
      },
    },
  ]);
});

test("API runtime image runs the PDF smoke check and includes the durable recovery worker", () => {
  const runtime = readFileSync("Dockerfile.api", "utf8")
    .split(/^FROM /m)
    .at(-1)!;
  assert.match(runtime, /^ENV NODE_ENV=production\b/m);
  assert.match(runtime, /^RUN .*await pdfWorker\(pdf, 1\)/m);
  assert.ok(
    runtime.includes(
      "COPY scripts/recovery-deliveries.ts scripts/recovery-deliveries.ts",
    ),
    "worker entry point missing from runtime image",
  );
});
