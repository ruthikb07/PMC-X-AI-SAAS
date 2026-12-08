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

export function transcriptMeasurement(transcript: string) {
  const matches: {
    quantity: string;
    unit: string;
    start: number;
    end: number;
  }[] = [];
  for (const { unit, pattern } of unitPatterns) {
    for (const match of transcript.matchAll(pattern)) {
      // Prefer the longest unit, e.g. "metros cúbicos" over "metros".
      const start = match.index;
      const end = start + match[0].length;
      const previous = matches.find((item) => item.start === start);
      if (!previous) matches.push({ quantity: match[1], unit, start, end });
      else if (previous.end < end) Object.assign(previous, { unit, end });
    }
  }
  if (matches.length !== 1) return null;
  const { quantity, unit } = matches[0];
  return { quantity, unit };
}
