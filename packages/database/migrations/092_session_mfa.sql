-- A password-only session receives no proof until its own factor challenge succeeds.
CREATE TABLE identity_mfa_session_proofs (
 session_id text PRIMARY KEY REFERENCES "session"(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES identity_mfa_devices(id) ON DELETE CASCADE,
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX identity_mfa_proofs_device ON identity_mfa_session_proofs(device_id);
ALTER TABLE identity_mfa_devices
 ADD COLUMN last_totp_step bigint,
 ADD COLUMN failure_window_start timestamptz,
 ADD COLUMN failure_count integer NOT NULL DEFAULT 0;
