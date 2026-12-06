import { z } from "zod";
import { id } from "./input.ts";
const label = (max: number) => z.string().trim().min(1).max(max);
const decimal = z
  .string()
  .regex(
    /^-?\d{1,14}(\.\d{1,6})?$/,
    "Enter a decimal with up to six fractional digits.",
  );
export const sampleInput = z
  .strictObject({
    operation: id,
    receipt: id,
    material: id,
    batch: label(100),
    reference: label(100),
    sampledOn: z.iso.date(),
    method: label(240),
    unit: label(40),
    criteriaSource: label(500),
    lower: decimal.nullable(),
    upper: decimal.nullable(),
  })
  .refine(
    (v) => v.lower !== null || v.upper !== null,
    "Enter at least one limit.",
  );
export const resultInput = z.strictObject({
  operation: id,
  expectedRevision: z.int().min(0).max(2147483646),
  measured: decimal,
  testedOn: z.iso.date(),
  laboratory: label(160),
  document: id,
  documentRevision: z.int().positive(),
});
export type SampleLot = {
  receipt_id: string;
  material_id: string;
  batch: string;
  delivery_reference: string;
  delivery_on: string;
  code: string;
  name: string;
  revision: number;
  specification: string;
  supplier: string;
  order_number: number;
};
export type MaterialSample = {
  id: string;
  receipt_id: string;
  material_id: string;
  batch: string;
  reference: string;
  sampled_on: string;
  method: string;
  unit: string;
  criteria_source: string;
  lower_bound: string | null;
  upper_bound: string | null;
  material_revision: number;
  author: string;
};
export type LabRecord = {
  id: string;
  sample_id: string;
  revision: number;
  measured: string;
  tested_on: string;
  laboratory: string;
  document_id: string;
  document_revision: number;
  document_name: string;
  digest: string;
  finding: "within" | "outside";
  author: string;
  own: boolean;
  decision: "recorded" | "returned" | null;
  reason: string | null;
  reviewer: string | null;
};
export type MaterialTestRegister = {
  manager: boolean;
  lots: SampleLot[];
  samples: MaterialSample[];
  results: LabRecord[];
  documents: { id: string; name: string; revision: number }[];
};
