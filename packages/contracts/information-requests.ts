import { z } from "zod";
import { id } from "./input.ts";

const member = z.string().trim().min(1).max(128);
const description = z.string().trim().min(1).max(4000);
const evidence = z.strictObject({ document: id, revision: z.int().positive() });
const impact = z.enum(["unknown", "none_reported", "possible"]);
export const informationRequest = z.strictObject({
  operation: id,
  reference: z.string().trim().min(1).max(80),
  subject: z.string().trim().min(1).max(160),
  question: description,
  location: id,
  package: id,
  respondent: member,
  responseDue: z.iso.date(),
  source: evidence.optional(),
  costImpact: impact,
  scheduleImpact: impact,
});

const decision = { operation: id, expectedRevision: z.int().nonnegative() };
export const informationRequestEvent = z.discriminatedUnion("action", [
  z.strictObject({
    ...decision,
    action: z.literal("reassigned"),
    respondent: member,
    responseDue: z.iso.date(),
    reason: description,
  }),
  z.strictObject({
    ...decision,
    action: z.literal("answered"),
    answer: description,
    evidence: evidence.optional(),
  }),
  z.strictObject({
    ...decision,
    action: z.literal("returned"),
    reason: description,
  }),
  z.strictObject({
    ...decision,
    action: z.literal("closed"),
    reason: description,
  }),
]);
type Option = { id: string; name: string };
export type InformationAction = z.infer<
  typeof informationRequestEvent
>["action"];
export type InformationRegister = {
  viewer: string;
  locations: Option[];
  packages: Option[];
  members: Option[];
  documents: (Option & { revision: number })[];
  records: {
    id: string;
    reference: string;
    subject: string;
    question: string;
    cost_impact: string;
    schedule_impact: string;
    document_id: string | null;
    document_revision: number | null;
    document_name: string | null;
    due_on: string;
    recorded_at: string;
    revision: number;
    status: string;
    location: string;
    work_package: string;
    requester_id: string;
    requester: string;
    respondent: string;
    original_respondent: string;
    original_due: string;
    can_answer: boolean;
    can_assign: boolean;
    can_review: boolean;
  }[];
  events: {
    request_id: string;
    revision: number;
    action: InformationAction;
    note: string;
    response_due: string | null;
    recorded_at: string;
    author: string;
    respondent: string | null;
    document_id: string | null;
    document_revision: number | null;
    document_name: string | null;
  }[];
};
