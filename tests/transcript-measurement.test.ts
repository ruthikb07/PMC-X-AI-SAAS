import test from "node:test";
import assert from "node:assert/strict";
import { transcriptMeasurement } from "../apps/api/src/transcript-measurement.ts";

test("transcript quantities require a single explicit measurement", () => {
  for (const text of [
    "Level 2 inspected on 2026-12-09",
    "Use drawing A17 and send 5 pictures",
    "Placed 4 m3 and moved 7 kg",
    "Unconfirmed 1,234 kg",
    "Adjustment -5 kg",
    "Steel 18.2526 kg",
  ])
    assert.equal(transcriptMeasurement(text), null);
  for (const text of [
    "Level 2: 14.5 m3",
    "Nivel 2: 14.5 metros cúbicos",
    "आज 14.5 घन मीटर",
    "இன்று 14.5 கன மீட்டர்",
  ])
    assert.deepEqual(transcriptMeasurement(text), {
      quantity: "14.5",
      unit: "m³",
    });
});
