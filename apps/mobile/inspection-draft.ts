import {
  inspectionInput,
  type Checklist,
  type InspectionRecord,
  type InspectionRegister,
} from "../../packages/contracts/inspections.ts";
export type InspectionDraft = {
  operation: string;
  checklist: Checklist;
  previous: string | null;
  finalAppointment?: string;
  package: string;
  day: string;
  area: string;
  answers: { outcome: "pass" | "fail" | "na" | ""; note: string }[];
  photo: string;
};
export function newObservation(
  checklist: Checklist,
  operation: string,
  day: string,
  previous?: InspectionRecord,
): InspectionDraft {
  return {
    operation,
    checklist,
    day,
    previous: previous?.id ?? null,
    package: previous?.package_id ?? "",
    area: previous?.area ?? "",
    answers: checklist.items.map(() => ({ outcome: "", note: "" })),
    photo: "",
  };
}
export function staleObservation(d: InspectionDraft, r: InspectionRegister) {
  if (d.previous) {
    const source = r.records.find((row) => row.id === d.previous && row.own);
    return !source || source.decision !== "returned" || !!source.follow_up;
  }
  if (d.finalAppointment)
    return !r.appointments?.some(
      (a) =>
        a.id === d.finalAppointment &&
        a.assigned_to_me &&
        a.status === "scheduled" &&
        a.code === d.checklist.code &&
        a.template_revision === d.checklist.revision &&
        a.package_id === d.package &&
        a.area === d.area,
    );
  return !r.templates.some(
    (t) => t.code === d.checklist.code && t.revision === d.checklist.revision,
  );
}
export function inspectionPayload(d: InspectionDraft) {
  const { checklist, ...body } = d;
  if (checklist.items.length !== body.answers.length)
    throw Error("An observation is required for each issued checklist item.");
  return inspectionInput.parse({
    ...body,
    code: checklist.code,
    templateRevision: checklist.revision,
  });
}
