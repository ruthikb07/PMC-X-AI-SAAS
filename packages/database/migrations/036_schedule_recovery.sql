ALTER TABLE schedule_scenarios ADD UNIQUE (project_id,id);
CREATE TABLE schedule_recovery_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  delay_reference text NOT NULL,
  delay_revision integer NOT NULL,
  scenario_id uuid NOT NULL,
  mitigation text NOT NULL CHECK(length(trim(mitigation)) BETWEEN 1 AND 1600),
  owner_name text NOT NULL CHECK(length(trim(owner_name)) BETWEEN 1 AND 140),
  target_finish date NOT NULL,
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,id,actor,delay_reference,delay_revision), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,delay_reference,delay_revision) REFERENCES schedule_delay_revisions(project_id,reference,revision),
  FOREIGN KEY(project_id,scenario_id) REFERENCES schedule_scenarios(project_id,id)
);
CREATE TABLE schedule_recovery_reviews (
  plan_id uuid PRIMARY KEY, project_id uuid NOT NULL, submitted_by text NOT NULL,
  delay_reference text NOT NULL, delay_revision integer NOT NULL,
  actor text NOT NULL REFERENCES "user"(id) CHECK(actor<>submitted_by),
  decision text NOT NULL CHECK(decision IN ('approved','returned')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),
  operation uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,plan_id,submitted_by,delay_reference,delay_revision)
    REFERENCES schedule_recovery_plans(project_id,id,actor,delay_reference,delay_revision)
);
CREATE UNIQUE INDEX one_approved_recovery_per_delay_revision
  ON schedule_recovery_reviews(project_id,delay_reference,delay_revision) WHERE decision='approved';
CREATE VIEW schedule_recovery_register AS
SELECT p.*,s.name AS scenario_name,s.network_hash,s.original_finish,s.simulated_finish,
  s.simulated_finish-p.target_finish AS target_variance,s.changes,
  d.activity,d.baseline,d.baseline_finish AS baseline_activity_finish,
  d.cause,d.document_id,d.document_revision,doc.name AS evidence_name,
  a.name AS author,coalesce(r.decision,'pending') AS status,
  r.reason AS review_reason,b.name AS reviewer,r.recorded_at AS reviewed_at
FROM schedule_recovery_plans p JOIN schedule_scenarios s ON s.id=p.scenario_id
JOIN schedule_delay_revisions d ON (d.project_id,d.reference,d.revision)=(p.project_id,p.delay_reference,p.delay_revision)
JOIN documents doc ON doc.id=d.document_id JOIN "user" a ON a.id=p.actor
LEFT JOIN schedule_recovery_reviews r ON r.plan_id=p.id LEFT JOIN "user" b ON b.id=r.actor;
CREATE TRIGGER immutable_schedule_recovery_plan BEFORE UPDATE OR DELETE ON schedule_recovery_plans
  FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_schedule_recovery_review BEFORE UPDATE OR DELETE ON schedule_recovery_reviews
  FOR EACH ROW EXECUTE FUNCTION deny_change();
