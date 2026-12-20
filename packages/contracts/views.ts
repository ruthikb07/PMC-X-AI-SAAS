export type Named = { id: string; name: string };
export type Project = Named & {
  company: string;
  companyId?: string;
  role: "manager" | "engineer";
  archived?: boolean;
};
export type Workspace = {
  user: Named & { email: string };
  managedPlans?: boolean;
  companies: Named[];
  projects: Project[];
};
export type Task = Named & {
  assignee: string;
  unit: string;
  planned: string;
  approved: string;
  due: string;
  overdue: boolean;
  location: string;
  package: string;
};
export type Report = {
  own?: boolean;
  id: string;
  task_id: string;
  task: string;
  unit: string;
  quantity: string;
  work_date: string;
  notes: string;
  corrects: string | null;
  status: "submitted" | "approved" | "returned" | "superseded";
  reason: string | null;
  photo_hash: string;
};
export type Overview = {
  projectDate?: string;
  reportingTimezone?: string;
  role: "manager" | "engineer";
  companyOwner: boolean;
  companyId?: string;
  archived?: boolean;
  archiveReason?: string | null;
  archivedAt?: string | null;
  reorderAlerts?: {
    warehouse_code: string;
    code: string;
    on_hand: string;
    minimum: string;
    suggested: string;
    unit: string;
  }[];
  pendingInvitations: {
    id: string;
    email: string;
    role: "manager" | "engineer";
  }[];
  tasks: Task[];
  reports: Report[];
  locations: Named[];
  packages: Named[];
  members: (Named & { role: string; owner: boolean })[];
  audit: {
    seq: string;
    actor: string;
    action: string;
    entity: string;
    revision: number;
    at: string;
  }[];
};

export type Drawing = {
  id: string;
  name: string;
  revision: number;
  digest: string;
  issued_at: string;
};

export type MeasurementBook = {
  baseline: {
    revision: number;
    items: {
      code: string;
      description: string;
      unit: string;
      quantity: string;
    }[];
  } | null;
  records: {
    id: string;
    report_id: string;
    boq_revision: number;
    item_code: string;
    unit: string;
    quantity: string;
    particulars: string;
    task: string;
    work_date: string;
    engineer: string;
    reviewer: string | null;
    reason: string | null;
    status: "submitted" | "approved" | "returned";
    evidence_superseded: boolean;
  }[];
};
export type Material = {
  id: string;
  code: string;
  unit: string;
  name: string;
  category: string;
  specification: string;
  active: boolean;
  revision: number;
  recorded_at: string;
  author?: string;
};
export type RequisitionDraft = {
  operation: string;
  replaces?: string;
  package: string;
  requiredBy: string;
  purpose: string;
  lines: { material: string; revision: number; quantity: string }[];
};
export type RequisitionRegister = {
  packages: Named[];
  materials: Material[];
  records: {
    id: string;
    number: number;
    revision: number;
    package_id: string;
    package: string;
    required_by: string;
    purpose: string;
    requester: string;
    submitted_at: string;
    own: boolean;
    status: "submitted" | "approved" | "returned";
    reviewer: string | null;
    reason: string | null;
    replaced: boolean;
    lines: {
      material: string;
      code: string;
      name: string;
      unit: string;
      specification: string;
      revision: number;
      quantity: string;
      current: boolean;
    }[];
  }[];
};
export type ReceiptLine = {
  material: string;
  batch: string;
  accepted: string;
  rejected: string;
  reason: string;
};
export type ReceiptDraft = {
  operation: string;
  order: string;
  warehouse: string;
  warehouseRevision: number;
  reference: string;
  deliveryOn: string;
  lines: ReceiptLine[];
};
export type ScheduledDelivery = {
  line_performance: "overdue" | "completed_late" | "completed_on_time" | "open";
  order_id: string;
  number: number;
  supplier: string;
  destination: string;
  material_id: string;
  code: string;
  unit: string;
  original_due: string;
  revision: number;
  due: string;
  quantity: string;
  fulfilled: string;
  accepted_by_due: string;
  late_accepted: string;
  outstanding: string;
  status: "upcoming" | "due today" | "overdue" | "fulfilled";
};
export type ReceivingRegister = {
  schedule: { asOf: string; rows: ScheduledDelivery[] };
  manager: boolean;
  warehouses: {
    code: string;
    revision: number;
    name: string;
    location: string;
    active: boolean;
  }[];
  orders: {
    id: string;
    number: number;
    supplier: string;
    destination: string;
    delivery_on: string;
    issued_on: string;
    lines: {
      material: string;
      code: string;
      name: string;
      specification: string;
      revision: number;
      unit: string;
      ordered: string;
      accepted: string;
      rejected: string;
      remaining: string;
    }[];
  }[];
  receipts: {
    id: string;
    number: number;
    reference: string;
    delivery_on: string;
    order_number: number;
    warehouse_code: string;
    warehouse_name: string;
    receiver: string;
    lines: {
      code: string;
      unit: string;
      batch: string;
      accepted: string;
      rejected: string;
      reason: string;
    }[];
  }[];
  stock: {
    warehouse_code: string;
    code: string;
    unit: string;
    batch: string;
    balance: string;
  }[];
};

export type CompanyNotification = {
  id: string;
  company_id: string;
  project_id: string | null;
  category: string;
  severity: "info" | "warning" | "critical" | string;
  title: string;
  body: string;
  entity_type: string;
  entity_id: string;
  created_at: string;
  is_read: boolean;
  read_at: string | null;
};

export type CompanyEnterpriseNotificationsView = {
  notifications: CompanyNotification[];
};
