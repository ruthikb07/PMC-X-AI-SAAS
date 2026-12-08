CREATE TABLE wbs_nodes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 parent_id uuid NULL,
 code text NOT NULL CHECK (length(trim(code)) BETWEEN 1 AND 40),
 title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 180),
 location_id uuid NULL,
 package_id uuid NULL,
 cost_code text NULL,
 sort_order int NOT NULL DEFAULT 0,
 active boolean NOT NULL DEFAULT true,
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, id),
 UNIQUE (project_id, code),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, parent_id) REFERENCES wbs_nodes(project_id, id),
 FOREIGN KEY (project_id, location_id) REFERENCES locations(project_id, id),
 FOREIGN KEY (project_id, package_id) REFERENCES packages(project_id, id)
);

CREATE INDEX wbs_nodes_project_idx ON wbs_nodes (project_id, sort_order, code);

CREATE TABLE task_subtasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 task_id uuid NOT NULL,
 title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 180),
 assignee text NULL,
 due_on date NULL,
 completed boolean NOT NULL DEFAULT false,
 completed_by text NULL REFERENCES "user"(id),
 completed_at timestamptz NULL,
 sort_order int NOT NULL DEFAULT 0,
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, id),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, task_id) REFERENCES tasks(project_id, id),
 FOREIGN KEY (project_id, assignee) REFERENCES members(project_id, user_id)
);

CREATE INDEX task_subtasks_task_idx ON task_subtasks (project_id, task_id, sort_order, id);

CREATE TABLE task_board_states (
 project_id uuid NOT NULL REFERENCES projects,
 task_id uuid NOT NULL,
 board_column text NOT NULL CHECK (board_column IN ('backlog', 'todo', 'in_progress', 'review', 'blocked', 'done')),
 priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'critical')) DEFAULT 'medium',
 wbs_node_id uuid NULL,
 actor text NOT NULL REFERENCES "user"(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (project_id, task_id),
 FOREIGN KEY (project_id, task_id) REFERENCES tasks(project_id, id),
 FOREIGN KEY (project_id, wbs_node_id) REFERENCES wbs_nodes(project_id, id)
);

CREATE TABLE task_board_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 task_id uuid NOT NULL,
 from_column text NULL CHECK (from_column IN ('backlog', 'todo', 'in_progress', 'review', 'blocked', 'done')),
 to_column text NOT NULL CHECK (to_column IN ('backlog', 'todo', 'in_progress', 'review', 'blocked', 'done')),
 priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'critical')),
 wbs_node_id uuid NULL,
 reason text NOT NULL DEFAULT '',
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, task_id) REFERENCES tasks(project_id, id),
 FOREIGN KEY (project_id, wbs_node_id) REFERENCES wbs_nodes(project_id, id)
);

CREATE TRIGGER protect_task_board_events BEFORE UPDATE OR DELETE ON task_board_events FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE project_issues (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 number int NOT NULL CHECK (number > 0),
 code text NOT NULL CHECK (length(trim(code)) BETWEEN 1 AND 40),
 title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 180),
 description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 2000),
 category text NOT NULL CHECK (category IN ('site', 'design', 'commercial', 'supply', 'coordination', 'safety')),
 severity text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
 location_id uuid NOT NULL,
 package_id uuid NOT NULL,
 wbs_node_id uuid NULL,
 owner_id text NULL,
 due_on date NULL,
 photo_key text NULL,
 photo_hash text NULL,
 status text NOT NULL CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')) DEFAULT 'open',
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, id),
 UNIQUE (project_id, number),
 UNIQUE (project_id, code),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, location_id) REFERENCES locations(project_id, id),
 FOREIGN KEY (project_id, package_id) REFERENCES packages(project_id, id),
 FOREIGN KEY (project_id, wbs_node_id) REFERENCES wbs_nodes(project_id, id),
 FOREIGN KEY (project_id, owner_id) REFERENCES members(project_id, user_id)
);

CREATE INDEX project_issues_idx ON project_issues (project_id, status, number DESC);

CREATE TABLE project_issue_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 issue_id uuid NOT NULL,
 action text NOT NULL CHECK (action IN ('opened', 'assigned', 'in_progress', 'resolved', 'closed', 'reopened')),
 note text NOT NULL CHECK (length(trim(note)) BETWEEN 1 AND 2000),
 next_owner_id text NULL,
 photo_key text NULL,
 photo_hash text NULL,
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, issue_id) REFERENCES project_issues(project_id, id),
 FOREIGN KEY (project_id, next_owner_id) REFERENCES members(project_id, user_id)
);

CREATE TRIGGER protect_project_issue_events BEFORE UPDATE OR DELETE ON project_issue_events FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE site_instructions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 number int NOT NULL CHECK (number > 0),
 code text NOT NULL CHECK (length(trim(code)) BETWEEN 1 AND 40),
 title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 180),
 body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 3000),
 issued_on date NOT NULL,
 location_id uuid NOT NULL,
 package_id uuid NOT NULL,
 wbs_node_id uuid NULL,
 document_id uuid NULL,
 document_revision int NULL,
 recipient_id text NOT NULL,
 status text NOT NULL CHECK (status IN ('issued', 'acknowledged', 'completed', 'cancelled')) DEFAULT 'issued',
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, id),
 UNIQUE (project_id, number),
 UNIQUE (project_id, code),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, location_id) REFERENCES locations(project_id, id),
 FOREIGN KEY (project_id, package_id) REFERENCES packages(project_id, id),
 FOREIGN KEY (project_id, wbs_node_id) REFERENCES wbs_nodes(project_id, id),
 FOREIGN KEY (project_id, recipient_id) REFERENCES members(project_id, user_id),
 FOREIGN KEY (document_id, document_revision) REFERENCES document_revisions(document_id, revision)
);

CREATE INDEX site_instructions_idx ON site_instructions (project_id, status, number DESC);

CREATE TABLE site_instruction_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 instruction_id uuid NOT NULL,
 action text NOT NULL CHECK (action IN ('issued', 'acknowledged', 'completed', 'cancelled')),
 response_note text NOT NULL CHECK (length(trim(response_note)) BETWEEN 1 AND 2000),
 photo_key text NULL,
 photo_hash text NULL,
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, instruction_id) REFERENCES site_instructions(project_id, id)
);

CREATE TRIGGER protect_site_instruction_events BEFORE UPDATE OR DELETE ON site_instruction_events FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE daily_work_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 log_date date NOT NULL,
 shift text NOT NULL CHECK (shift IN ('day', 'night', 'extended')) DEFAULT 'day',
 location_id uuid NOT NULL,
 package_id uuid NOT NULL,
 wbs_node_id uuid NULL,
 weather text NOT NULL CHECK (length(trim(weather)) BETWEEN 1 AND 80),
 crew_count int NOT NULL CHECK (crew_count >= 0),
 equipment_count int NOT NULL CHECK (equipment_count >= 0),
 summary text NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 2000),
 hindrance_notes text NOT NULL DEFAULT '',
 report_id uuid NULL,
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, id),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, location_id) REFERENCES locations(project_id, id),
 FOREIGN KEY (project_id, package_id) REFERENCES packages(project_id, id),
 FOREIGN KEY (project_id, wbs_node_id) REFERENCES wbs_nodes(project_id, id),
 FOREIGN KEY (project_id, report_id) REFERENCES reports(project_id, id)
);

CREATE INDEX daily_work_logs_idx ON daily_work_logs (project_id, log_date DESC, created_at DESC);
CREATE TRIGGER protect_daily_work_logs BEFORE UPDATE OR DELETE ON daily_work_logs FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE entity_comments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects,
 entity_type text NOT NULL CHECK (entity_type IN ('task', 'issue', 'site_instruction', 'document', 'wbs', 'report')),
 entity_id uuid NOT NULL,
 parent_comment_id uuid NULL,
 body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
 mentioned_user_ids text[] NOT NULL DEFAULT '{}',
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (project_id, id),
 UNIQUE (project_id, actor, operation),
 FOREIGN KEY (project_id, parent_comment_id) REFERENCES entity_comments(project_id, id)
);

CREATE INDEX entity_comments_entity_idx ON entity_comments (project_id, entity_type, entity_id, created_at);
CREATE TRIGGER protect_entity_comments BEFORE UPDATE OR DELETE ON entity_comments FOR EACH ROW EXECUTE FUNCTION deny_change();
