import { NotFoundException } from "@nestjs/common";
import type { PoolClient } from "pg";

// SQL predicates expect the project's document to be aliased as d.
export const fieldReadableDocument = `(d.audience = 'project' AND NOT EXISTS (
  SELECT 1 FROM current_document_filings filing
  WHERE filing.project_id=d.project_id AND filing.document_id=d.id AND filing.managers_only
))`;

// Run under the same membership lock as filing changes, before accepting a
// replay. Existing database checks still validate project, audience and revision.
export async function checkFilingAccess(
  db: PoolClient,
  project: string,
  manager: boolean,
  documents: string[],
) {
  if (manager || !documents.length) return;
  const restricted = await db.query(
    `SELECT 1 FROM current_document_filings
     WHERE project_id=$1 AND document_id=ANY($2::uuid[]) AND managers_only LIMIT 1`,
    [project, documents],
  );
  if (restricted.rowCount) throw new NotFoundException("Document unavailable.");
}

// A package is an immutable whole. Recheck every pin before sharing its snapshot or digest.
export const fieldReadablePackage = `NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(hp.document_revisions_snapshot) pin
  WHERE NOT EXISTS (
    SELECT 1 FROM documents d
    WHERE d.project_id=hp.project_id AND d.id=(pin->>'documentId')::uuid
      AND ${fieldReadableDocument}
  )
)`;
