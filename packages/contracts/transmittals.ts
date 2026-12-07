import { z } from "zod";
import { id } from "./input.ts";

const reason = z.string().trim().min(1).max(2000);
export const issueTransmittal = z.strictObject({
  operation: id,
  reference: z.string().trim().min(1).max(80),
  subject: z.string().trim().min(1).max(160),
  purpose: z.enum(["information", "coordination", "record", "as_built"]),
  instruction: reason,
  acknowledgeBy: z.iso.date(),
  source: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("submittal"),
      submittal: id,
      packageRevision: z.int().positive(),
    }),
    z.strictObject({
      kind: z.literal("documents"),
      files: z
        .array(z.strictObject({ document: id, revision: z.int().positive() }))
        .min(1)
        .max(50)
        .refine(
          (rows) => new Set(rows.map((r) => r.document)).size === rows.length,
          "Choose each document once.",
        ),
    }),
  ]),
  recipients: z
    .array(z.string().trim().min(1).max(128))
    .min(1)
    .max(100)
    .refine(
      (values) => new Set(values).size === values.length,
      "Choose each recipient once.",
    ),
});
export const acknowledgeTransmittal = z.strictObject({
  operation: id,
  note: reason,
});
export const recallTransmittal = z.strictObject({ operation: id, reason });
export interface TransmittalRegister {
  manager: boolean;
  viewer: string;
  members: { id: string; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  packages: {
    category: string;
    id: string;
    reference: string;
    title: string;
    revision: number;
  }[];
  records: {
    id: string;
    reference: string;
    subject: string;
    purpose: string;
    instruction: string;
    acknowledge_by: string;
    issuer: string;
    issued_at: string;
    package_reference: string | null;
    package_revision: number | null;
    file_count: number;
    recipient_count: number;
    recall_reason: string | null;
    recalled_by: string | null;
    recalled_at: string | null;
    acknowledged_count: number;
    can_acknowledge: boolean;
  }[];
  files: {
    transmittal_id: string;
    document_id: string;
    document_revision: number;
    name: string;
    digest: string;
    superseded: boolean;
  }[];
  recipients: {
    transmittal_id: string;
    member_id: string;
    name: string;
    note: string | null;
    acknowledged_at: string | null;
    active: boolean;
  }[];
}
