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
    ["Could install 8 kg", "negated_or_future"],
    ["8 kg still to be installed", "negated_or_future"],
    ["8 kg left to install", "negated_or_future"],
    ["8 kg was rejected", "negated_or_future"],
    ["La semana que viene colocaremos 8 kg", "negated_or_future"],
    ["8 किलो लगाना बाकी है", "negated_or_future"],
    ["8 किलो बसवणे बाकी आहे", "negated_or_future"],
    ["8 கிலோ மீதமுள்ளது", "negated_or_future"],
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
    "On 2026-12-09 - 8 kg",
    "On floors 1-3, placed 8 kg",
    "Placed 8 kg. Need 12 kg tomorrow.",
    "Installed 8 kg. Another 12 kg left to install.",
  ])
    assert.deepEqual(
      transcriptMeasurement(text),
      { quantity: "8", unit: "kg" },
      text,
    );
});

test("held-out multilingual, rate, range and negation cases behave conservatively", () => {
  for (const [text, reason] of [
    ["Between 5.25 and 8.5 kg", "range"],
    ["Approx. 14.5 m3 remaining", "range"],
    ["Necesitamos 12 kg mañana", "negated_or_future"],
    ["उद्या 10 किलो स्टील लागेल", "negated_or_future"],
    ["நாளை 8 கன மீட்டர் தேவை", "negated_or_future"],
    ["20 मीटर प्रति तास", "rate"],
    ["8 kg per shift", "rate"],
    ["Poured 5 m3 in slab A; placed 6 m3 in slab B", "ambiguous_multiple"],
  ]) {
    assert.deepEqual(
      parseTranscriptMeasurement(text),
      { measurement: null, reason },
      text,
    );
  }
  for (const [text, expected] of [
    ["Poured 14.500 cubic meters", { quantity: "14.500", unit: "m³" }],
    ["Colocado 7,25 kilogramos", { quantity: "7.25", unit: "kg" }],
    ["இன்று ௧௪.௫ கன மீட்டர்", { quantity: "14.5", unit: "m³" }],
  ] as const) {
    assert.deepEqual(transcriptMeasurement(text), expected, text);
  }
});
