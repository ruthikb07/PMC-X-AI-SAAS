import { z } from "zod";
import { id } from "./input.ts";
import { safetyObservation } from "./safety-observations.ts";

const note = z.string().trim().min(1).max(2000);
const revision = { operation: id, expectedRevision: z.int().nonnegative() };
export const permitAuthority = z.strictObject({
  ...revision,
  member: z.string().trim().min(1).max(128),
  permitType: z.string().trim().min(1).max(80),
  active: z.boolean(),
  reason: note,
});
export const permitRequest = z
  .strictObject({
    operation: id,
    reference: z.string().trim().min(1).max(80),
    permitType: z.string().trim().min(1).max(80),
    location: id,
    package: id,
    holder: z.string().trim().min(1).max(128),
    work: note,
    hazards: note,
    controls: note,
    validFrom: safetyObservation.shape.observedAt,
    validUntil: safetyObservation.shape.observedAt,
    document: id,
    documentRevision: z.int().positive(),
  })
  .refine(
    (v) => Date.parse(v.validUntil) > Date.parse(v.validFrom),
    "The permit end must follow its start.",
  );
export const permitDecision = z.discriminatedUnion("action", [
  z.strictObject({
    ...revision,
    action: z.literal("issued"),
    finding: note,
    document: id,
    documentRevision: z.int().positive(),
  }),
  z.strictObject({ ...revision, action: z.literal("declined"), finding: note }),
  z.strictObject({
    ...revision,
    action: z.literal("withdrawn"),
    finding: note,
  }),
  z.strictObject({
    ...revision,
    action: z.literal("acknowledged"),
    finding: note,
  }),
  z.strictObject({
    ...revision,
    action: z.literal("suspended"),
    finding: note,
  }),
  z.strictObject({ ...revision, action: z.literal("closed"), finding: note }),
]);
export type PermitAction = z.infer<typeof permitDecision>["action"];
type Option = { id: string; name: string };
export type PermitRegister = {
  owner: boolean;
  asOf: string;
  locations: Option[];
  packages: Option[];
  members: Option[];
  documents: (Option & { revision: number })[];
  appointments: {
    member_id: string;
    member: string;
    permit_type: string;
    revision: number;
    active: boolean;
    reason: string;
    recorded_at: string;
  }[];
  permits: {
    id: string;
    reference: string;
    permit_type: string;
    work: string;
    hazards: string;
    controls: string;
    valid_from: string;
    valid_until: string;
    status: string;
    revision: number;
    document_id: string | null;
    document_revision: number | null;
    document_name: string | null;
    location: string;
    work_package: string;
    requester: string;
    holder: string;
    issuer: string | null;
    actions: PermitAction[];
  }[];
  decisions: {
    permit_id: string;
    revision: number;
    action: PermitAction;
    finding: string;
    recorded_at: string;
    author: string;
    document_id: string | null;
    document_revision: number | null;
    document_name: string | null;
    appointment_revision: number | null;
  }[];
};
