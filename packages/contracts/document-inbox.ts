export type Notice = {
  id: string;
  candidate_id: string;
  name: string;
  attempt: number;
  step: number;
  event: "assigned" | "approve" | "reject" | "revise" | "overdue";
  due_at: string | null;
  delivered_at: string;
  read_at: string | null;
  actionable: boolean;
};
export type InboxPage = { items: Notice[]; next: string | null };
export const noticeTitles = {
  overdue: "Review overdue",
  assigned: "Review requested",
  approve: "Document issued",
  reject: "Submission rejected",
  revise: "Changes requested",
};
export type DocumentCandidate = {
  id: string;
  page_count: number | null;
  name: string;
  audience: string;
  attempt: number;
  base_revision: number;
  note: string;
  author: string;
  reviewer: string;
  assigned: boolean;
  status: string;
  reason: string | null;
  revision: number | null;
  document_id: string | null;
  policy_route: "initial" | "revision" | "default" | null;
  policy_revision: number | null;
  classification?: string | null;
  amount?: string | null;
  currency?: string | null;
  folder_id?: string | null;
  steps: {
    name: string;
    outcome: string | null;
    reason: string | null;
    at: string | null;
    label?: string | null;
    requiredRole?: "manager" | "owner" | null;
    requireEvidence?: boolean | null;
    maxAmount?: string | null;
    currency?: string | null;
    evidenceDigest?: string | null;
    stepNumber?: number;
  }[];
};
export const reviewStatus: Record<string, string> = {
  approve: "Issued",
  revise: "Changes requested",
  reject: "Rejected",
  pending: "Awaiting review",
  superseded: "Superseded submission",
};
