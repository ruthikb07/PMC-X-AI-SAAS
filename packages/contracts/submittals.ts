import { z } from "zod";
import { id } from "./input.ts";

const note = z.string().trim().min(1).max(4000);
export const submittalPackage = z.strictObject({
  operation: id,
  reviewer: z.string().trim().min(1).max(128),
  due: z.iso.date(),
  particulars: note,
  files: z
    .array(z.strictObject({ document: id, revision: z.int().positive() }))
    .min(1)
    .max(50)
    .refine(
      (files) => new Set(files.map((f) => f.document)).size === files.length,
      "Choose one revision per document.",
    ),
});
export const newSubmittal = submittalPackage.extend({
  reference: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  category: z.enum([
    "shop_drawing",
    "as_built",
    "product_data",
    "material_sample",
    "method_statement",
    "other",
  ]),
  package: id,
});
export const resubmit = submittalPackage.extend({
  expectedRevision: z.int().positive(),
});
export const submittalReview = z.strictObject({
  operation: id,
  expectedRevision: z.int().positive(),
  decision: z.enum(["accepted", "revise", "rejected"]),
  finding: note,
});
export type SubmittalDecision = z.infer<typeof submittalReview>["decision"];
export type SubmittalCategory = z.infer<typeof newSubmittal>["category"];
type Option = { id: string; name: string };
export type SubmittalRegister = {
  viewer: string;
  packages: Option[];
  reviewers: Option[];
  documents: (Option & { revision: number })[];
  records: {
    id: string;
    reference: string;
    title: string;
    category: SubmittalCategory;
    work_package: string;
    author_id: string;
    originator: string;
    revision: number;
    status: SubmittalDecision | "awaiting_review";
    superseded_files: boolean;
    reviewer_active: boolean;
    can_review: boolean;
    can_resubmit: boolean;
  }[];
  revisions: {
    id: string;
    submittal_id: string;
    revision: number;
    due: string;
    particulars: string;
    submitted_at: string;
    submitter: string;
    reviewer: string;
    decision: SubmittalDecision | null;
    finding: string | null;
    reviewed_at: string | null;
  }[];
  files: {
    revision_id: string;
    document_id: string;
    document_revision: number;
    name: string;
    digest: string;
    superseded: boolean;
  }[];
};
