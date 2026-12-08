// SQL predicates expect the project's document to be aliased as d.
export const fieldReadableDocument = `(d.audience = 'project' AND NOT EXISTS (
  SELECT 1 FROM current_document_filings filing
  WHERE filing.project_id=d.project_id AND filing.document_id=d.id AND filing.managers_only
))`;

// A package is an immutable whole. Recheck every pin before sharing its snapshot or digest.
export const fieldReadablePackage = `NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(hp.document_revisions_snapshot) pin
  WHERE NOT EXISTS (
    SELECT 1 FROM documents d
    WHERE d.project_id=hp.project_id AND d.id=(pin->>'documentId')::uuid
      AND ${fieldReadableDocument}
  )
)`;
