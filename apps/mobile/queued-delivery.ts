import { api, type Session } from "./api";
import { inspectionPayload } from "./inspection-draft";
import { repairPayload } from "./snag-repair";
import {
  inspectionPrefix,
  queuedWorkflow,
  snagPrefix,
  type Saved,
} from "./store";

export async function sendQueuedRow(
  session: Session,
  row: Saved,
  signal?: AbortSignal,
) {
  const workflow = queuedWorkflow(row.task);
  const draft = JSON.parse(row.body);
  const payload = row.task.startsWith(inspectionPrefix)
    ? inspectionPayload(draft)
    : row.task.startsWith(snagPrefix)
      ? repairPayload(draft)
      : draft;
  await api(
    "/v1/projects/" + row.project + workflow.path,
    session,
    payload,
    signal,
  );
  return workflow.label;
}
