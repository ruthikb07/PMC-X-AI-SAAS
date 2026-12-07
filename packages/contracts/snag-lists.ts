import { z } from "zod";
import { id, report } from "./input.ts";
const reason = z.string().trim().min(1).max(2000);
const assignment = {
  assignee: z.string().trim().min(1).max(128),
  due: z.iso.date(),
};
export const snagList = z.strictObject({
  operation: id,
  reference: z.string().trim().min(1).max(80),
  location: id,
  package: id,
  day: z.iso.date(),
  offsetMinutes: z.int().min(-720).max(840),
});
export const snagItem = z.strictObject({
  operation: id,
  defect: id,
  instruction: reason,
  ...assignment,
});
const event = {
  operation: id,
  reason,
  expectedRevision: z.int().min(0).max(2147483646),
};
export const snagEvent = z.union([
  z.strictObject({ ...event, action: z.literal("assigned"), ...assignment }),
  z.strictObject({
    ...event,
    action: z.literal("repaired"),
    document: id,
    documentRevision: z.int().positive(),
  }),
  z.strictObject({ ...event, action: z.enum(["verified", "returned"]) }),
  z.strictObject({
    ...event,
    action: z.literal("repaired"),
    photo: report.shape.photo,
  }),
]);
export const snagClosure = z.strictObject({
  operation: id,
  reason,
  itemCount: z.int().positive(),
});
type Option = { id: string; name: string };
export type SnagStatus =
  "open" | "assigned" | "repaired" | "verified" | "returned";
export type SnagRegister = {
  manager: boolean;
  locations: Option[];
  packages: Option[];
  members: Option[];
  defects: {
    id: string;
    title: string;
    location_id: string;
    package_id: string;
    observed_on: string;
  }[];
  documents: (Option & { revision: number })[];
  lists: {
    id: string;
    reference: string;
    location: string;
    location_id: string;
    work_package: string;
    package_id: string;
    walked_on: string;
    author: string;
    closed_by: string | null;
    closed_at: string | null;
    close_reason: string | null;
  }[];
  items: {
    id: string;
    list_id: string;
    defect_id: string;
    title: string;
    severity: string;
    description: string;
    observed_on: string;
    photo_hash: string;
    instruction: string;
    initial_owner: string;
    initial_due: string;
    owner: string;
    due: string;
    mine: boolean;
    can_review: boolean;
    status: SnagStatus;
    revision: number;
  }[];
  events: {
    item_id: string;
    revision: number;
    action: Exclude<SnagStatus, "open">;
    reason: string;
    author: string;
    recorded_at: string;
    owner: string | null;
    due: string | null;
    document_id: string | null;
    document_name: string | null;
    document_revision: number | null;
    photo_hash: string | null;
  }[];
};
