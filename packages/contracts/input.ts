import { z } from "zod";
import { projectRoles } from "./roles.ts";
export const id = z.uuid();
const name = z.string().trim().min(1).max(140);
const amount = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/)
  .refine((v) => /[1-9]/.test(v));
export const named = z.strictObject({ name });
export const companyCreation = named.extend({ operation: id.optional() });
export const projectCreation = companyCreation.extend({
  reportingTimezone: z.string().trim().min(1).max(255).optional(),
});
export const invite = z.strictObject({
  role: z.enum(projectRoles).default("engineer"),
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
});
export const redeem = z.strictObject({
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const task = z.strictObject({
  name,
  assignee: z.string().min(1).max(128),
  location_id: id,
  package_id: id,
  unit: z.enum(["m", "m²", "m³", "kg", "t", "each"]),
  planned: amount,
  due: z.iso.date(),
});
export const report = z
  .strictObject({
    operation: id,
    task_id: id,
    corrects: id.optional(),
    work_date: z.iso.date(),
    quantity: amount,
    notes: z.string().trim().min(1).max(2000),
    photo: z
      .string()
      .min(12)
      .max(6000000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    workInstructionId: id.optional(),
    workInstructionRevision: z
      .number()
      .int()
      .positive()
      .max(2147483647)
      .optional(),
  })
  .refine(
    (v) => Boolean(v.workInstructionId) === Boolean(v.workInstructionRevision),
    "Specify both work instruction document and revision.",
  );
export const review = z
  .strictObject({
    decision: z.enum(["approved", "returned"]),
    reason: z.string().trim().max(1000).default(""),
    version: z.literal(1),
  })
  .refine((v) => v.decision === "approved" || v.reason.length > 0);
