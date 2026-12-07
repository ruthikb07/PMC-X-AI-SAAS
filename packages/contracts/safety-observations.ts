import { z } from "zod";
import { id, report } from "./input.ts";

const description = z.string().trim().min(1).max(2000);
const severity = z.enum(["low", "moderate", "high", "critical"]);

export function observationOffsetMinutes(timestamp: string) {
  if (timestamp.endsWith("Z")) return 0;
  const offset = timestamp.slice(-6);
  return (
    (offset[0] === "-" ? -1 : 1) *
    (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)))
  );
}

export const safetyObservation = z.strictObject({
  operation: id,
  location: id,
  package: id,
  observedAt: z.iso
    .datetime({ offset: true })
    .refine(
      (value) => Math.abs(observationOffsetMinutes(value)) <= 840,
      "Observation offset must be between UTC-14:00 and UTC+14:00.",
    ),
  hazard: description,
  severity,
  immediateAction: description,
  photo: report.shape.photo.optional(),
});

const eventFields = {
  operation: id,
  expectedRevision: z.int().nonnegative(),
  note: description,
};
export const safetyFollowUp = z.discriminatedUnion("action", [
  z.strictObject({
    ...eventFields,
    action: z.literal("assigned"),
    assignee: z.string().trim().min(1).max(128),
    due: z.iso.date(),
  }),
  z.strictObject({
    ...eventFields,
    action: z.literal("responded"),
    document: id,
    documentRevision: z.int().positive(),
  }),
  z.strictObject({ ...eventFields, action: z.literal("returned") }),
  z.strictObject({ ...eventFields, action: z.literal("reviewed") }),
]);

export type SafetyAction = z.infer<typeof safetyFollowUp>["action"];
export type SafetyRegister = {
  manager: boolean;
  locations: { id: string; name: string }[];
  packages: { id: string; name: string }[];
  members: { id: string; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  records: {
    id: string;
    hazard: string;
    severity: z.infer<typeof severity>;
    immediate_action: string;
    observed_at: string;
    observed_offset_minutes: number;
    photo_hash: string | null;
    revision: number;
    status: "reported" | SafetyAction;
    mine: boolean | null;
    own: boolean;
    due_on: string | null;
    can_review: boolean;
    location: string;
    work_package: string;
    observer: string;
    owner: string | null;
  }[];
  events: {
    observation_id: string;
    revision: number;
    action: SafetyAction;
    note: string;
    recorded_at: string;
    due_on: string | null;
    author: string;
    owner: string | null;
    document_id: string | null;
    document_revision: number | null;
    document_name: string | null;
  }[];
};
