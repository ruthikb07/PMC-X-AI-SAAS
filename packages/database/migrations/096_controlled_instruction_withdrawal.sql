-- A recall affects the addressed field recipient and revision. A separate
-- live issue to the same person continues to authorize that revision.
CREATE FUNCTION field_instruction_copy_available(p uuid, doc uuid, rev integer, recipient text)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(bool_or(NOT EXISTS (
    SELECT 1 FROM controlled_distribution_events e
    WHERE e.distribution_id=c.id AND e.action='withdrawn'
  )),true)
  FROM controlled_distributions c
  JOIN controlled_distribution_recipients r ON r.distribution_id=c.id
  WHERE c.project_id=p AND c.document_id=doc AND c.document_revision=rev
    AND c.purpose IN ('construction','work_instruction') AND r.member_id=recipient
$$;

CREATE OR REPLACE FUNCTION check_report_work_instruction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.work_instruction_id IS NOT NULL THEN
    PERFORM require_current_project_document(NEW.project_id, NEW.work_instruction_id, NEW.work_instruction_revision);
    -- Withdrawal takes FOR UPDATE on the same issue before appending its event.
    PERFORM c.id FROM controlled_distributions c
    JOIN controlled_distribution_recipients r ON r.distribution_id=c.id
    WHERE c.project_id=NEW.project_id AND c.document_id=NEW.work_instruction_id
      AND c.document_revision=NEW.work_instruction_revision AND r.member_id=NEW.actor
      AND c.purpose IN ('construction','work_instruction')
    ORDER BY c.id FOR SHARE OF c;
    IF NOT field_instruction_copy_available(NEW.project_id,NEW.work_instruction_id,NEW.work_instruction_revision,NEW.actor) THEN
      RAISE EXCEPTION 'Your controlled work copy has been withdrawn. Request a new issue.' USING ERRCODE='P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;
