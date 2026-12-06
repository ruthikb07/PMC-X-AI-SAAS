import { z } from "zod";
import { id, report } from "./input.ts";
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);
export const checklistInput = z.strictObject({
  operation: id,
  code,
  expectedRevision: z.int().min(0).max(2147483646),
  name: z.string().trim().min(1).max(140),
  items: z
    .array(z.string().trim().min(1).max(240))
    .min(1)
    .max(40)
    .refine(
      (items) =>
        new Set(items.map((i) => i.toLowerCase())).size === items.length,
      "Checklist items must be distinct.",
    ),
});
const answer = z
  .strictObject({
    outcome: z.enum(["pass", "fail", "na"]),
    note: z.string().trim().max(1000),
  })
  .refine(
    (a) => a.outcome === "pass" || a.note.length > 0,
    "Explain failed and inapplicable checks.",
  );
export const inspectionInput = z.strictObject({
  operation: id,
  code,
  templateRevision: z.int().positive(),
  package: id,
  day: z.iso.date(),
  area: z.string().trim().min(1).max(240),
  answers: z
    .array(answer)
    .min(1)
    .max(40)
    .refine(
      (a) => a.some((i) => i.outcome !== "na"),
      "At least one check must be assessed.",
    ),
  photo: report.shape.photo,
  previous: id.nullable().default(null),
});
export const inspectionReview = z.strictObject({
  decision: z.enum(["recorded", "returned"]),
  reason: z.string().trim().min(1).max(1000),
});
export type Checklist = {
  code: string;
  revision: number;
  name: string;
  items: string[];
};
export type InspectionRecord = {
  id: string;
  code: string;
  template_revision: number;
  name: string;
  items: string[];
  package_id: string;
  work_package: string;
  work_date: string;
  area: string;
  outcomes: ("pass" | "fail" | "na")[];
  notes: string[];
  author: string;
  own: boolean;
  photo_hash: string;
  previous_id: string | null;
  follow_up: string | null;
  decision: "returned" | "recorded" | null;
  reason: string | null;
  reviewer: string | null;
};
export type InspectionRegister = {
  manager: boolean;
  templates: Checklist[];
  packages: { id: string; name: string }[];
  records: InspectionRecord[];
};
