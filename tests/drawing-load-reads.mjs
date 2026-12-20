import { workerData, parentPort } from "node:worker_threads";
import { setTimeout as pause } from "node:timers/promises";
const { origin, project, headers } = workerData;
const t = performance.now();
const checks = [];
for (let i = 0; i < 200; i++) {
  await pause(Math.max(0, t + i * 20 - performance.now()));
  checks.push(
    (async () => {
      const start = performance.now();
      const r = await fetch(
        origin + "/v1/projects/" + project + "/control-tower",
        { headers },
      );
      await r.arrayBuffer();
      return { status: r.status, ms: Math.round(performance.now() - start) };
    })(),
  );
  if (i === 29) parentPort.postMessage("ready");
}
const samples = await Promise.all(checks);
parentPort.postMessage({
  reads: samples.length,
  errors: samples.filter((x) => x.status !== 200).length,
  p95: samples.map((x) => x.ms).sort((a, b) => a - b)[189],
  wall: Math.round(performance.now() - t),
});
