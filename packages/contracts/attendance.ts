export type AttendanceWorker = {
  code: string;
  name: string;
  crew: string;
  revision: number;
  active: boolean;
  effective_from: string;
  reason?: string;
  author?: string;
};
export type AttendanceEntry = {
  worker: string;
  name: string;
  crew: string;
  revision: number;
  worker_revision: number;
  status: "present" | "absent" | "void";
  minutes: number;
  allocation: string | null;
  allocation_revision: number | null;
  planned_workers: number;
  reason: string;
  author: string;
  can_edit: boolean;
};
export type AttendanceDay = {
  day: string;
  manager: boolean;
  crews: { code: string; name: string }[];
  workers: AttendanceWorker[];
  roster: AttendanceWorker[];
  entries: AttendanceEntry[];
  bookings: {
    reference: string;
    revision: number;
    crew: string;
    quantity: number;
    activity: string;
  }[];
  summary: {
    crew: string;
    planned: number;
    present: number;
    absent: number;
    minutes: number;
    variance: number;
  }[];
};
export type AttendanceDraft = {
  operation: string;
  worker: string;
  day: string;
  expectedRevision: number;
  workerRevision: number;
  status: AttendanceEntry["status"];
  minutes: number;
  allocation: { reference: string; revision: number } | null;
  reason: string;
};
