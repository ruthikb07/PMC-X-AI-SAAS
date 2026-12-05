import { BadRequestException } from "@nestjs/common";
import { CsvError, parse } from "csv-parse/sync";
import { z } from "zod";

export const boqItem = z.strictObject({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9./_-]{0,39}$/),
  description: z.string().trim().min(1).max(300),
  unit: z.string().trim().min(1).max(20),
  quantity: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,3})?$/)
    .refine((n) => /[1-9]/.test(n)),
  rate: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/),
});
export const csvFile = z.strictObject({
  filename: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^/\\\u0000-\u001f]+\.csv$/i),
  csv: z
    .string()
    .min(1)
    .max(2 * 1024 * 1024)
    .refine(
      (text) => Buffer.byteLength(text, "utf8") <= 2 * 1024 * 1024,
      "CSV exceeds 2 MiB.",
    )
    .refine(
      (text) => !text.includes("\u0000"),
      "CSV contains a null character.",
    ),
});

export function parseBoqCsv(csv: string): z.infer<typeof boqItem>[] {
  const headings = Object.keys(boqItem.shape);
  const seen = new Set<string>();
  try {
    const items = parse(csv, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      max_record_size: 4096,
      columns: (header: string[]) => {
        const names = header.map((h) => h.trim().toLowerCase());
        if (
          names.length !== headings.length ||
          !headings.every((h) => names.includes(h))
        )
          throw new BadRequestException(
            "CSV header must contain each column once: " +
              headings.join(", ") +
              ".",
          );
        return names;
      },
      on_record: (row: unknown, info) => {
        if (seen.size >= 5000)
          throw new BadRequestException(
            "A BOQ revision supports up to 5,000 items.",
          );
        const result = boqItem.safeParse(row);
        if (!result.success) {
          const fields = [
            ...new Set(result.error.issues.map((i) => i.path.join("."))),
          ];
          throw new BadRequestException(
            "CSV line " + info.lines + ": check " + fields.join(", ") + ".",
          );
        }
        if (seen.has(result.data.code))
          throw new BadRequestException(
            "CSV line " +
              info.lines +
              ": duplicate item code " +
              result.data.code +
              ".",
          );
        seen.add(result.data.code);
        return result.data;
      },
    });
    if (!items.length)
      throw new BadRequestException("Include at least one BOQ item.");
    return items;
  } catch (error) {
    if (error instanceof CsvError)
      throw new BadRequestException(
        "CSV line " +
          error.lines +
          ": invalid quoting, column count, or record length.",
      );
    throw error;
  }
}
