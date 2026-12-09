const measures: [string, string][] = [
  [
    "m³",
    "m[³3]|cubic\\s+met(?:er|re)s?|metros?\\s+cúbicos?|घन\\s*मीटर|கன\\s*மீட்டர்",
  ],
  [
    "m²",
    "m[²2]|sq\\.?\\s*m|square\\s+met(?:er|re)s?|metros?\\s+cuadrados?|वर्ग\\s*मीटर|சதுர\\s*மீட்டர்",
  ],
  ["kg", "kg|kilograms?|kilogramos?|kilos?|किलो(?:ग्राम)?|கிலோ"],
  ["t", "tonnes?|toneladas?|t|टन|டன்"],
  ["m", "m|met(?:er|re)s?|metros?|मीटर|மீட்டர்"],
  ["each", "each|nos|units?|unidades?|संख्या|எண்ணிக்கை"],
];

// Normalize Devanagari digits (०-९) to ASCII and unambiguous 1–2 digit decimal
// commas (e.g. "14,5") to "." while leaving ambiguous 3-digit grouping ("1,234") untouched.
function normalizeTranscriptNumbers(input: string): string {
  return input
    .replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/[–—−‑]/g, "-")
    .replace(/(?<![\d.])(\d+),(\d{1,2})(?!\d)/g, "$1.$2");
}

// Bind the unit to the same number. Dates, drawing IDs and nearby measurements
// cannot supply a quantity for a task with a different unit.
const unitPatterns = measures.map(([unit, names]) => ({
  unit,
  pattern: new RegExp(
    "(?<![\\p{L}\\p{N}.,/+-])(\\d+(?:\\.\\d{1,3})?)\\s*(" +
      names +
      ")(?![\\p{L}\\p{M}\\p{N}])",
    "giu",
  ),
}));

const RANGE_BEFORE =
  /\d+(?:\.\d{1,3})?\s*(?:-|to|through|thru|til|till|a|hasta|से|முதல்)\s*$/iu;
const BOUND_BEFORE =
  /(?:\b(?:between|entre)\s+\d+(?:\.\d+)?\s+(?:and|y)|\b(?:up\s+to|at\s+(?:most|least)|more\s+than|less\s+than|hasta)|[<>≤≥]=?)\s*$/iu;
const RANGE_AFTER = /^\s*(?:-|to\b|through\b)\s*\d/iu;
const INTENDED_WORK =
  /\b(?:will|would|should|need(?:s|ed)?|require[ds]?|want(?:ed)?|intend(?:s|ed)?|going\s+to)\b/iu;
const RATE_AFTER =
  /^\s*(?:\/|(?<![\p{L}\p{N}])(?:per|por|प्रति)(?![\p{L}\p{M}\p{N}]))/iu;
const NEGATED_OR_FUTURE_CLAUSE =
  /(?<![\p{L}\p{N}])(?:no|not|none|zero|nil|didn't|did\s+not|haven't|hasn't|without|plan|planned|planning|schedule|scheduled|tomorrow|next\s+week|upcoming|estimate|estimated|target|proposed|quoted|pending|unconfirmed|awaiting|sin|ning[uú]n|planificado|programado|mañana|नहीं|बिना|शून्य|नाही|प्रस्तावित|योजना|कल|नियोजित|இல்லை|பூஜ்ஜியம்|திட்டமிட்ட|நாளை)(?![\p{L}\p{M}\p{N}])/iu;
const SUBTOTAL_CLAUSE =
  /(?<![\p{L}\p{N}])(?:subtotal|sub-total)(?![\p{L}\p{M}\p{N}])/iu;

export type TranscriptParseReason =
  | "matched"
  | "range"
  | "rate"
  | "negated_or_future"
  | "subtotal_only"
  | "ambiguous_multiple"
  | "missing_or_invalid";

export function parseTranscriptMeasurement(transcript: string): {
  measurement: { quantity: string; unit: string } | null;
  reason: TranscriptParseReason;
} {
  const normalized = normalizeTranscriptNumbers(transcript);
  // Decimal points and the abbreviation "sq." belong to the measurement.
  const clauses = [
    ...normalized.matchAll(
      /(?:\d+\.\d+|sq\.(?=\s*m)|[^.;!?？。！।\n])+[?？]?/giu,
    ),
  ];

  const validMatches: {
    quantity: string;
    unit: string;
    start: number;
    end: number;
  }[] = [];
  const rejectedReasons = new Set<TranscriptParseReason>();

  const rawMatches: {
    quantity: string;
    unit: string;
    start: number;
    end: number;
  }[] = [];
  for (const { unit, pattern } of unitPatterns) {
    for (const match of normalized.matchAll(pattern)) {
      // Prefer the longest unit, e.g. "metros cúbicos" over "metros".
      const start = match.index;
      const end = start + match[0].length;
      const previous = rawMatches.find((item) => item.start === start);
      if (!previous) rawMatches.push({ quantity: match[1], unit, start, end });
      else if (previous.end < end) Object.assign(previous, { unit, end });
    }
  }

  for (const m of rawMatches) {
    const sentence = clauses.find(
      (c) => m.start >= c.index && m.start < c.index + c[0].length,
    );
    if (!sentence) continue;
    const clause = sentence[0];
    const before = clause.slice(0, m.start - sentence.index);
    const after = clause.slice(m.end - sentence.index);
    if (/[?？]$/.test(clause)) {
      rejectedReasons.add("missing_or_invalid");
      continue;
    }

    if (
      RANGE_BEFORE.test(before) ||
      BOUND_BEFORE.test(before) ||
      RANGE_AFTER.test(after)
    ) {
      rejectedReasons.add("range");
      continue;
    }
    if (RATE_AFTER.test(after)) {
      rejectedReasons.add("rate");
      continue;
    }
    if (NEGATED_OR_FUTURE_CLAUSE.test(clause) || INTENDED_WORK.test(clause)) {
      rejectedReasons.add("negated_or_future");
      continue;
    }
    if (SUBTOTAL_CLAUSE.test(clause)) {
      rejectedReasons.add("subtotal_only");
      continue;
    }
    validMatches.push(m);
  }

  if (validMatches.length === 1) {
    const { quantity, unit } = validMatches[0];
    return { measurement: { quantity, unit }, reason: "matched" };
  }
  if (validMatches.length > 1) {
    return { measurement: null, reason: "ambiguous_multiple" };
  }
  const firstReason =
    Array.from(rejectedReasons)[0] ??
    (/\d+(?:\.\d{1,3})?\s*(?:-|to|through|thru|til|till|a|hasta|से|முதல்)\s*\d+(?:\.\d{1,3})?\s*(?:m[³3]|m[²2]|kg|t|m\b|each|nos|kilograms?|metros?|met(?:er|re)s?|tonnes?|cubic|square|घन|वर्ग|किलो|मीटर|டன்|கிலோ)/iu.test(
      normalized,
    )
      ? "range"
      : "missing_or_invalid");
  return { measurement: null, reason: firstReason };
}

export function transcriptMeasurement(transcript: string) {
  return parseTranscriptMeasurement(transcript).measurement;
}
