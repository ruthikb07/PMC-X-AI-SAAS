import { z } from "zod";
import { id } from "./input.ts";
import { safetyObservation } from "./safety-observations.ts";

const note = z.string().trim().min(1).max(2000);
export const incidentReport = safetyObservation
  .pick({
    operation: true,
    location: true,
    package: true,
    observedAt: true,
    immediateAction: true,
    photo: true,
  })
  .extend({
    reference: z.string().trim().min(1).max(80),
    category: z.enum([
      "near_miss",
      "injury",
      "property_damage",
      "environmental",
      "other",
    ]),
    account: note,
    actualImpact: note,
    observation: id.optional(),
  });

const revision = { operation: id, expectedRevision: z.int().nonnegative() };
export const incidentEvent = z.discriminatedUnion("action", [
  z.strictObject({
    ...revision,
    action: z.literal("assigned"),
    note,
    investigator: z.string().trim().min(1).max(128),
    due: z.iso.date(),
  }),
  z.strictObject({
    ...revision,
    action: z.literal("investigated"),
    findings: note,
    correctiveAction: note,
    document: id,
    documentRevision: z.int().positive(),
  }),
  z.strictObject({ ...revision, action: z.literal("returned"), note }),
  z.strictObject({ ...revision, action: z.literal("reviewed"), note }),
]);

export type IncidentAction = z.infer<typeof incidentEvent>["action"];
export type IncidentCategory = z.infer<typeof incidentReport>["category"];
export type IncidentRegister = {
  manager: boolean;
  locations: { id: string; name: string }[];
  packages: { id: string; name: string }[];
  members: { id: string; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  observations: {
    id: string;
    hazard: string;
    location_id: string;
    package_id: string;
    observed_at: string;
    field_visible: boolean;
  }[];
  incidents: {
    id: string;
    reference: string;
    category: IncidentCategory;
    account: string;
    actual_impact: string;
    immediate_action: string;
    photo_hash: string | null;
    occurred_at: string;
    offset_minutes: number;
    location: string;
    work_package: string;
    reporter: string;
    investigator: string | null;
    due_on: string | null;
    status: "reported" | IncidentAction;
    revision: number;
    mine: boolean | null;
    own: boolean;
    can_review: boolean;
    observation_id: string | null;
    related_hazard: string | null;
  }[];
  events: {
    incident_id: string;
    action: IncidentAction;
    revision: number;
    note: string | null;
    findings: string | null;
    corrective_action: string | null;
    recorded_at: string;
    due_on: string | null;
    document_id: string | null;
    document_revision: number | null;
    document_name: string | null;
    investigator: string | null;
    author: string;
  }[];
};
