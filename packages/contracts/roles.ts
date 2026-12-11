export const projectRoles = [
  "manager",
  "engineer",
  "commercial_manager",
  "planner",
  "qa_hse",
  "procurement_store",
  "client_viewer",
] as const;
export type ProjectRole = (typeof projectRoles)[number];

const commonReads = ["overview", "issuedDocuments"] as const;
const specialistDomains = [
  "commercial",
  "planning",
  "quality",
  "procurement",
] as const;
export type Domain = (typeof specialistDomains)[number];
export type ProjectCapability =
  | Domain
  | (typeof commonReads)[number]
  | "scheduleRead"
  | "field"
  | "administration";

// Field access preserves the individual engineer checks in the legacy endpoints.
// A specialist receives field-level access only inside their assigned domain.
export const capabilities: Record<ProjectRole, readonly ProjectCapability[]> = {
  manager: [
    ...commonReads,
    ...specialistDomains,
    "scheduleRead",
    "field",
    "administration",
  ],
  engineer: [...commonReads, "scheduleRead", "field"],
  commercial_manager: [...commonReads, "commercial"],
  planner: [...commonReads, "planning", "scheduleRead"],
  qa_hse: [...commonReads, "quality"],
  procurement_store: [...commonReads, "procurement"],
  client_viewer: [...commonReads, "scheduleRead"],
};
export function hasCapability(
  role: ProjectRole,
  capability: ProjectCapability,
) {
  return capabilities[role]?.includes(capability) === true;
}
