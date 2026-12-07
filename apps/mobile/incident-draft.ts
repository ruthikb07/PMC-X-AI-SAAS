import type { z } from "zod";
import {
  incidentReport,
  type IncidentCategory,
  type IncidentRegister,
} from "../../packages/contracts/safety-incidents";
type Incident = z.infer<typeof incidentReport>;
export type IncidentDraft = Omit<Incident, "category"> & {
  category: IncidentCategory | "";
};
export const incidentCategories: Record<IncidentCategory, string> = {
  near_miss: "Near miss",
  injury: "Injury",
  property_damage: "Property damage",
  environmental: "Environmental incident",
  other: "Other incident",
};
export function eligibleIncidentSources(
  register: IncidentRegister,
  draft: IncidentDraft,
) {
  return register.observations.filter(
    (o) =>
      o.location_id === draft.location &&
      o.package_id === draft.package &&
      Date.parse(o.observed_at) <= Date.parse(draft.observedAt),
  );
}
export function incidentPayload(
  draft: IncidentDraft,
  register: IncidentRegister,
  now = Date.now(),
) {
  const result = incidentReport.safeParse(draft);
  if (!result.success)
    throw Error(
      "Enter the reference, category, occurrence time with UTC offset, location, work package, account, impact and immediate response.",
    );
  if (Date.parse(result.data.observedAt) > now)
    throw Error("The occurrence time is in the future.");
  if (
    draft.observation &&
    !eligibleIncidentSources(register, draft).some(
      (o) => o.id === draft.observation,
    )
  )
    throw Error("Select an available prior observation or remove the link.");
  return result.data;
}
export function fieldIncidentRegister(
  register: IncidentRegister,
): IncidentRegister {
  const observations = register.observations.filter((o) => o.field_visible);
  const sources = new Set(observations.map((o) => o.id));
  const incidents = register.incidents
    .filter((r) => r.own || r.mine)
    .map((r) => ({
      ...r,
      can_review: false,
      ...(r.observation_id && !sources.has(r.observation_id)
        ? { observation_id: null, related_hazard: null }
        : {}),
    }));
  const ids = new Set(incidents.map((i) => i.id));
  return {
    ...register,
    manager: false,
    members: [],
    documents: [],
    observations,
    incidents,
    events: register.events.filter((e) => ids.has(e.incident_id)),
  };
}
