ALTER TABLE reports ADD COLUMN corrects uuid;
ALTER TABLE reports ADD FOREIGN KEY(project_id,corrects) REFERENCES reports(project_id,id);
ALTER TABLE reports ADD CHECK(corrects IS NULL OR corrects<>id);
CREATE TABLE replacements (
 project_id uuid NOT NULL, previous_id uuid PRIMARY KEY, next_id uuid NOT NULL UNIQUE,
 FOREIGN KEY(project_id,previous_id) REFERENCES reports(project_id,id),
 FOREIGN KEY(project_id,next_id) REFERENCES reports(project_id,id), CHECK(previous_id<>next_id)
);
CREATE TRIGGER protect_replacements BEFORE UPDATE OR DELETE ON replacements FOR EACH ROW EXECUTE FUNCTION deny_change();
