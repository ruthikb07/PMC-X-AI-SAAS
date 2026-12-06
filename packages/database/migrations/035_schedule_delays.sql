CREATE TABLE schedule_delay_revisions (
  project_id uuid NOT NULL REFERENCES projects(id),
  reference text NOT NULL CHECK (reference ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  revision integer NOT NULL CHECK (revision > 0),
  previous_revision integer GENERATED ALWAYS AS (nullif(revision-1,0)) STORED,
  baseline integer NOT NULL,
  activity text NOT NULL,
  activity_revision integer NOT NULL,
  network_hash text NOT NULL CHECK (network_hash ~ '^[a-f0-9]{64}$'),
  baseline_finish date NOT NULL,
  scheduled_finish date NOT NULL,
  started date NOT NULL,
  observed_through date NOT NULL CHECK (observed_through >= started),
  status text NOT NULL CHECK (status IN ('ongoing','ended')),
  cause text NOT NULL CHECK (length(trim(cause)) BETWEEN 1 AND 600),
  follow_up_owner text NOT NULL CHECK (length(trim(follow_up_owner)) BETWEEN 1 AND 140),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 600),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,reference,revision),
  UNIQUE(project_id,reference,revision,activity,baseline),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,reference,previous_revision,activity,baseline)
    REFERENCES schedule_delay_revisions(project_id,reference,revision,activity,baseline),
  FOREIGN KEY(project_id,baseline) REFERENCES schedule_baseline_reviews(project_id,version),
  FOREIGN KEY(project_id,activity,activity_revision) REFERENCES activity_revisions(project_id,code,revision),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TRIGGER immutable_schedule_delay BEFORE UPDATE OR DELETE ON schedule_delay_revisions
  FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE FUNCTION validate_schedule_delay() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM schedule_baselines b JOIN schedule_baseline_reviews r USING(project_id,version)
    CROSS JOIN LATERAL jsonb_array_elements(b.activities) a
    WHERE b.project_id=NEW.project_id AND b.version=NEW.baseline AND r.decision='approved'
      AND a->>'code'=NEW.activity AND (a->>'earlyFinish')::date=NEW.baseline_finish
  ) OR NOT EXISTS (
    SELECT 1 FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id AND audience='project'
  ) THEN RAISE EXCEPTION 'Delay requires an approved activity baseline and a project-visible document' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_schedule_delay BEFORE INSERT ON schedule_delay_revisions
  FOR EACH ROW EXECUTE FUNCTION validate_schedule_delay();
