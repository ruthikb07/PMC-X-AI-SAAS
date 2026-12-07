import { z } from "zod";
import { id } from "./input.ts";

const member = z.string().trim().min(1).max(128);
const note = z.string().trim().min(1).max(2000);
export const issueMeeting = z
  .strictObject({
    operation: id,
    reference: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(160),
    heldOn: z.iso.date(),
    minutes: z.string().trim().min(1).max(12000),
    decisions: z.array(note).max(100),
    attendees: z
      .array(member)
      .min(1)
      .max(100)
      .refine(
        (v) => new Set(v).size === v.length,
        "Choose each attendee once.",
      ),
    actions: z
      .array(
        z.strictObject({ description: note, owner: member, due: z.iso.date() }),
      )
      .max(100),
  })
  .refine(
    (m) => m.actions.every((a) => a.due >= m.heldOn),
    "Action due dates must be on or after the meeting.",
  );
const event = { operation: id, expectedRevision: z.int().nonnegative(), note };
export const followMeetingAction = z.discriminatedUnion("kind", [
  z.strictObject({ ...event, kind: z.literal("update") }),
  z.strictObject({ ...event, kind: z.literal("complete") }),
  z.strictObject({ ...event, kind: z.literal("reopen") }),
  z.strictObject({
    ...event,
    kind: z.literal("reassign"),
    owner: member,
    due: z.iso.date(),
  }),
]);
export type MeetingEvent = z.infer<typeof followMeetingAction>["kind"];
export interface MeetingRegister {
  viewer: string;
  manager: boolean;
  members: { id: string; name: string }[];
  meetings: {
    id: string;
    reference: string;
    title: string;
    held_on: string;
    minutes: string;
    decisions: string[];
    issued_at: string;
    issuer: string;
  }[];
  attendees: { meeting_id: string; member_id: string; name: string }[];
  actions: {
    id: string;
    meeting_id: string;
    position: number;
    description: string;
    original_owner: string;
    original_name: string;
    original_due: string;
    owner: string;
    owner_name: string;
    due: string;
    revision: number;
    closed: boolean;
  }[];
  events: {
    action_id: string;
    revision: number;
    kind: MeetingEvent;
    actor_name: string;
    note: string;
    recorded_at: string;
    owner_name: string;
    due: string;
  }[];
}
