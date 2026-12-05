ALTER TABLE invitations
  ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  ADD COLUMN role text NOT NULL DEFAULT 'engineer' CHECK(role IN ('engineer','manager')),
  ADD COLUMN issuer text REFERENCES "user"(id),
  ADD COLUMN cancelled_at timestamptz;
CREATE INDEX invitations_pending ON invitations(project_id,email) WHERE redeemed_at IS NULL AND cancelled_at IS NULL;
