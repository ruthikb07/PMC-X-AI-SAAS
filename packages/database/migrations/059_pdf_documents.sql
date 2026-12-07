ALTER TABLE document_revisions DROP CONSTRAINT document_revisions_media_type_check;
ALTER TABLE document_revisions ADD COLUMN page_count integer;
ALTER TABLE document_revisions ADD CONSTRAINT document_format_and_pages CHECK (
  (media_type IN ('image/png','image/jpeg') AND page_count IS NULL)
  OR (media_type='application/pdf' AND page_count IS NOT NULL AND page_count BETWEEN 1 AND 500)
);
