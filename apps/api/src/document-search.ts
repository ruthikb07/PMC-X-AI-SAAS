import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { PoolClient } from "pg";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { DocumentSearchPage } from "../../../packages/contracts/document-search.ts";
const query = z.strictObject({
  text: z.string().trim().max(140).default(""),
  status: z.enum(["current", "historical", "all"]).default("current"),
  audience: z.enum(["project", "procurement", "all"]).default("project"),
  folderId: z.uuid().optional(),
  classification: z
    .enum([
      "general",
      "drawing",
      "work_instruction",
      "specification",
      "submittal",
      "commercial",
    ])
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  cursor: z
    .string()
    .min(1)
    .max(2048)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
});
const cursor = z.strictObject({
  filter: z.string().length(64),
  asOf: z.iso.datetime(),
  name: z.string().min(1).max(140),
  id: z.uuid(),
  revision: z.int().positive(),
});
function decode(value: string) {
  try {
    return cursor.parse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );
  } catch {
    throw new BadRequestException("Invalid document search cursor.");
  }
}
export async function searchDocuments(
  db: PoolClient,
  project: string,
  manager: boolean,
  raw: unknown,
): Promise<DocumentSearchPage> {
  const v = query.parse(raw),
    after = v.cursor ? decode(v.cursor) : null;
  if (!manager && v.audience === "procurement")
    throw new ForbiddenException(
      "Procurement documents require project manager access.",
    );
  const filter = createHash("sha256")
    .update(
      JSON.stringify([
        project,
        manager,
        v.text,
        v.status,
        v.audience,
        v.folderId ?? null,
        v.classification ?? null,
      ]),
    )
    .digest("hex");
  if (after && after.filter !== filter)
    throw new BadRequestException(
      "Search options changed. Start a new search.",
    );
  const asOf: string = (
    await db.query(
      `SELECT to_char(least(coalesce($1::timestamptz,statement_timestamp()),statement_timestamp()) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cutoff`,
      [after?.asOf ?? null],
    )
  ).rows[0].cutoff;
  const rows = (
    await db.query(
      `SELECT d.id,d.name,d.audience,r.revision,r.digest,r.media_type,r.page_count,r.issued_at,u.name issuer,latest.revision current_revision,
        cf.folder_id,cf.folder_code,cf.folder_name,cf.classification,cf.discipline,cf.tags,cf.managers_only,
        (SELECT count(*)::integer FROM controlled_distributions cd WHERE cd.project_id=$1 AND cd.document_id=d.id AND cd.document_revision=r.revision) AS controlled_copy_count
 FROM documents d
 JOIN LATERAL (SELECT revision FROM document_revisions WHERE document_id=d.id ORDER BY revision DESC LIMIT 1) latest ON true
 JOIN LATERAL (SELECT revision FROM document_revisions WHERE document_id=d.id AND issued_at<=$2 ORDER BY revision DESC LIMIT 1) at_search ON true
 JOIN document_revisions r ON r.document_id=d.id AND r.issued_at<=$2 JOIN "user" u ON u.id=r.actor
 LEFT JOIN current_document_filings cf ON cf.document_id=d.id
 WHERE d.project_id=$1 AND (d.audience='project' OR $3) AND ($4='all' OR d.audience=$4)
 AND (NOT COALESCE(cf.managers_only,false) OR $3)
 AND ($10::uuid IS NULL OR cf.folder_id=$10::uuid)
 AND ($11::text IS NULL OR cf.classification=$11::text)
 AND ($5='all' OR ($5='current' AND r.revision=at_search.revision) OR ($5='historical' AND r.revision<at_search.revision))
 AND (strpos(lower(d.name),lower($6))>0 OR strpos(lower(u.name),lower($6))>0 OR lower($6)=r.digest OR strpos(lower(COALESCE(cf.discipline,'')),lower($6))>0)
 AND ($7::uuid IS NULL OR (lower(d.name) COLLATE "C",d.id,-r.revision)>(lower($8::text) COLLATE "C",$7::uuid,-$9::int))
 ORDER BY lower(d.name) COLLATE "C",d.id,-r.revision LIMIT $12`,
      [
        project,
        asOf,
        manager,
        v.audience,
        v.status,
        v.text,
        after?.id ?? null,
        after?.name ?? null,
        after?.revision ?? null,
        v.folderId ?? null,
        v.classification ?? null,
        v.limit + 1,
      ],
    )
  ).rows;
  const more = rows.length > v.limit;
  if (more) rows.pop();
  const last = rows.at(-1);
  return {
    asOf,
    results: rows,
    next: more
      ? Buffer.from(
          JSON.stringify({
            filter,
            asOf,
            name: last.name,
            id: last.id,
            revision: last.revision,
          }),
        ).toString("base64url")
      : null,
  };
}
