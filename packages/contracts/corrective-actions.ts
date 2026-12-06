import { z } from "zod";
import { id } from "./input.ts";
const note = z.string().trim().min(1).max(2000);
const assignment = {
  assignee: z.string().trim().min(1).max(128),
  due: z.iso.date(),
};
export const correctivePlan = z.strictObject({
  operation: id,
  case: id,
  reference: z.string().trim().min(1).max(80),
  cause: note,
  remedy: note,
  criterion: note,
  ...assignment,
});
const header = {
  operation: id,
  expectedRevision: z.int().min(0).max(2147483646),
  reason: note,
};
const evidence = { document: id, documentRevision: z.int().positive() };
export const correctiveEvent = z.discriminatedUnion("action", [
  z.strictObject({ ...header, action: z.literal("assigned"), ...assignment }),
  z.strictObject({
    ...header,
    action: z.enum(["implemented", "effective"]),
    ...evidence,
  }),
  z.strictObject({ ...header, action: z.literal("returned") }),
]);
export type CorrectiveStatus =
  "planned" | "assigned" | "implemented" | "returned" | "effective";
export type CorrectiveRegister = {
  manager: boolean;
  cases: { id: string; reference: string; finding: string }[];
  members: { id: string; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  plans: {
    id: string;
    reference: string;
    case_reference: string;
    finding: string;
    cause: string;
    remedy: string;
    criterion: string;
    responsible_name: string;
    current_due: string;
    initial_owner: string;
    initial_due: string;
    planner: string;
    mine: boolean;
    can_review: boolean;
    status: CorrectiveStatus;
    revision: number;
  }[];
  events: {
    plan_id: string;
    revision: number;
    action: Exclude<CorrectiveStatus, "planned">;
    reason: string;
    author: string;
    recorded_at: string;
    responsible_name: string | null;
    due_on: string | null;
    document_id: string | null;
    document_name: string | null;
    document_revision: number | null;
  }[];
};
