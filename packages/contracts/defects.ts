import { z } from "zod";
import { id, report } from "./input.ts";
export const defectInput = z.strictObject({
  operation: id,
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(2000),
  severity: z.enum(["minor", "major", "critical"]),
  day: z.iso.date(),
  location: id,
  package: id,
  photo: report.shape.photo,
  offsetMinutes: z.int().min(-720).max(840).optional(),
});
export type DefectInput = z.infer<typeof defectInput>;
export type DefectRecord = {
  id: string;
  title: string;
  description: string;
  severity: DefectInput["severity"];
  observed_on: string;
  location_id: string;
  location: string;
  package_id: string;
  work_package: string;
  observer: string;
  own: boolean;
  photo_hash: string;
  case_id: string | null;
  case_reference: string | null;
  case_status:
    "opened" | "assigned" | "submitted" | "returned" | "closed" | null;
  responsible_name: string | null;
  current_due: string | null;
};
export type DefectRegister = {
  manager: boolean;
  locations: { id: string; name: string }[];
  packages: { id: string; name: string }[];
  records: DefectRecord[];
};
