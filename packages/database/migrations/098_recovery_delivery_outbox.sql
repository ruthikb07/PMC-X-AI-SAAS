CREATE TABLE identity_recovery_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_id uuid NOT NULL UNIQUE REFERENCES identity_recovery_tokens(id),
  user_id text NOT NULL REFERENCES "user"(id),
  email text NOT NULL,
  delivery_mode text NOT NULL CHECK (delivery_mode IN ('webhook', 'local-mailbox')),
  destination_host text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dispatching', 'delivered', 'failed', 'cancelled', 'expired')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_http_status integer,
  last_error_code text,
  token_ciphertext text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_attempt_at timestamptz,
  delivered_at timestamptz,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX identity_recovery_deliveries_user_idx
  ON identity_recovery_deliveries (user_id, created_at DESC);

CREATE INDEX identity_recovery_deliveries_due_idx
  ON identity_recovery_deliveries (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');
