import test from "node:test";
import assert from "node:assert/strict";
import {
  parseTranscriptMeasurement,
  transcriptMeasurement,
} from "../apps/api/src/transcript-measurement.ts";

test("transcript quantities require a single explicit measurement", () => {
  for (const text of [
    "Level 2 inspected on 2026-12-09",
    "Use drawing A17 and send 5 pictures",
    "Placed 4 m3 and moved 7 kg",
    "Unconfirmed 1,234 kg",
    "Adjustment -5 kg",
    "Steel 18.2526 kg",
    "installed 5 to 8 kg",
    "Installed 5–8 kg",
    "Installed 8 m³/h",
    "no concrete placed; planned 14.5 m3 tomorrow",
    "Subtotal 6.5 m3",
    "Delivered 8 kg per hour",
  ]) {
    assert.equal(
      transcriptMeasurement(text),
      null,
      `Expected null for: ${text}`,
    );
  }
  assert.equal(
    parseTranscriptMeasurement("installed 5 to 8 kg").reason,
    "range",
  );
  assert.equal(parseTranscriptMeasurement("Installed 5–8 kg").reason, "range");
  assert.equal(parseTranscriptMeasurement("Installed 8 m³/h").reason, "rate");
  assert.equal(
    parseTranscriptMeasurement("no concrete placed; planned 14.5 m3 tomorrow")
      .reason,
    "negated_or_future",
  );
  assert.equal(
    parseTranscriptMeasurement("Subtotal 6.5 m3").reason,
    "subtotal_only",
  );

  for (const text of [
    "Level 2: 14.5 m3",
    "Nivel 2: 14.5 metros cúbicos",
    "Hoy 14,5 metros cúbicos",
    "आज 14.5 घन मीटर",
    "आज १४.५ घन मीटर",
    "இன்று 14.5 கன மீட்டர்",
  ]) {
    assert.deepEqual(
      transcriptMeasurement(text),
      {
        quantity: "14.5",
        unit: "m³",
      },
      `Expected 14.5 m³ for: ${text}`,
    );
  }
});

test("field drafts distinguish measured work from bounds, dates and intended work", () => {
  for (const [text, reason] of [
    ["Between 5 and 8 kg", "range"],
    ["Up to 8 kg", "range"],
    ["Installed at most 14,5 metros cúbicos", "range"],
    ["Will install 8 kg", "negated_or_future"],
    ["Need 8 kg", "negated_or_future"],
    ["Placed 14.5 m3 tomorrow", "negated_or_future"],
    ["Colocar 14,5 metros cúbicos mañana", "negated_or_future"],
    ["Placed 8 kg?", "missing_or_invalid"],
  ]) {
    assert.deepEqual(
      parseTranscriptMeasurement(text),
      { measurement: null, reason },
      text,
    );
  }
  for (const text of [
    "Placed 8 kg on 2026-12-09",
    "On floors 1-3, placed 8 kg",
    "Placed 8 kg. Need 12 kg tomorrow.",
  ])
    assert.deepEqual(
      transcriptMeasurement(text),
      { quantity: "8", unit: "kg" },
      text,
    );
});
