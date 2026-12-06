import { z } from "zod";
import { id } from "./input.ts";
const note = z.string().trim().min(1).max(2000);
const member = z.string().trim().min(1).max(128);
const source = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("inspection"),
    id,
    item: z.int().min(1).max(40),
  }),
  z.strictObject({ kind: z.literal("laboratory"), id }),
  z.strictObject({ kind: z.literal("defect"), id }),
]);
export const openCase = z.strictObject({
  operation: id,
  reference: z.string().trim().min(1).max(80),
  source,
  description: note,
  assignee: member,
  due: z.iso.date(),
});
const header = {
  operation: id,
  expectedRevision: z.int().min(0).max(2147483646),
  reason: note,
};
export const caseEvent = z.discriminatedUnion("action", [
  z.strictObject({
    ...header,
    action: z.literal("assigned"),
    assignee: member,
    due: z.iso.date(),
  }),
  z.strictObject({
    ...header,
    action: z.literal("submitted"),
    document: id,
    documentRevision: z.int().positive(),
  }),
  z.strictObject({ ...header, action: z.enum(["returned", "closed"]) }),
]);
export type CaseSource = {
  kind: "inspection" | "laboratory" | "defect";
  source_id: string;
  item: number;
  label: string;
  finding: string;
  observed_on: string;
};
export type CaseRecord = CaseSource & {
  id: string;
  reference: string;
  description: string;
  responsible_name: string;
  current_due: string;
  initial_responsible: string;
  initial_due: string;
  author: string;
  revision: number;
  status: "opened" | "assigned" | "submitted" | "returned" | "closed";
  mine: boolean;
  can_review: boolean;
  source_path: string | null;
};
export type CaseHistory = {
  case_id: string;
  revision: number;
  action: CaseRecord["status"];
  reason: string;
  author: string;
  recorded_at: string;
  responsible_name: string | null;
  due_on: string | null;
  document_id: string | null;
  document_revision: number | null;
  document_name: string | null;
};
export type CaseRegister = {
  manager: boolean;
  sources: CaseSource[];
  members: { id: string; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  records: CaseRecord[];
  events: CaseHistory[];
};
