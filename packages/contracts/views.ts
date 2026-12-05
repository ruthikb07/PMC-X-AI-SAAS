export type Named = { id: string; name: string };
export type Project = Named & { company: string; role: "manager" | "engineer" };
export type Workspace = {
  user: Named & { email: string };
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
  role: "manager" | "engineer";
  tasks: Task[];
  reports: Report[];
  locations: Named[];
  packages: Named[];
  members: (Named & { role: string })[];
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
