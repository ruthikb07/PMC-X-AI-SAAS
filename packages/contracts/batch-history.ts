export type MaterialBatch = {
  material_id: string;
  code: string;
  unit: string;
  batch: string;
};
export type BatchEvent = {
  event_id: string;
  kind: string;
  occurred_at: string;
  actor: string;
  reference: string;
  source_ref: string;
  origin: string | null;
  destination: string | null;
  details: Record<string, string>;
};
export type BatchTrace = {
  material: { code: string; unit: string };
  batch: string;
  positions: { warehouse_code: string; balance: string }[];
  packages: {
    package_name: string;
    number: number;
    reference: string;
    issued: string;
    installed: string;
    wasted: string;
    returned: string;
    remaining: string;
  }[];
  events: BatchEvent[];
  next: string | null;
};
export const batchEventNames: Record<string, string> = {
  receipt: "Goods receipt",
  issue: "Work-package issue",
  transfer: "Warehouse transfer",
  use: "Material use",
  use_reversal: "Material-use reversal",
  return: "Unused material return",
  count: "Physical count",
  count_review: "Count decision",
};
export const batchDetailLabels: Record<string, string> = {
  purchaseOrder: "Purchase order",
  deliveryDate: "Delivery date",
  accepted: "Accepted",
  rejected: "Rejected",
  reason: "Reason",
  quantity: "Quantity",
  installed: "Installed",
  wasted: "Wasted",
  workDate: "Work date",
  notes: "Notes",
  installedRestored: "Installed quantity restored",
  wasteRestored: "Waste quantity restored",
  issue: "Original issue",
  expected: "Book balance",
  observed: "Observed",
  variance: "Variance",
  decision: "Decision",
  adjustment: "Stock adjustment",
};
