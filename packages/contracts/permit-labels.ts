import type { PermitAction } from "./work-permits.ts";
export const permitActions: Record<PermitAction, string> = {
  issued: "Issue permit",
  declined: "Decline request",
  withdrawn: "Withdraw request",
  acknowledged: "Acknowledge permit",
  suspended: "Suspend permit",
  closed: "Close permit",
};
export const permitStatuses: Record<string, string> = {
  requested: "Requested",
  declined: "Declined",
  withdrawn: "Withdrawn",
  awaiting_holder: "Issued · awaiting holder",
  scheduled: "Scheduled",
  active: "Active",
  expired: "Expired",
  holder_unavailable: "On hold · holder unavailable",
  authority_lapsed: "On hold · issuing authority ended",
  evidence_superseded: "On hold · evidence superseded",
  suspended: "Suspended",
  closed: "Closed",
};
