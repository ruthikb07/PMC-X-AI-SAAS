ALTER TABLE field_defects ADD COLUMN offset_minutes smallint NOT NULL DEFAULT 0
 CHECK(offset_minutes BETWEEN -720 AND 840);
ALTER TABLE field_defects DROP CONSTRAINT field_defects_check,
 ADD CONSTRAINT defect_local_observation_date CHECK(observed_on<=
 ((reported_at AT TIME ZONE 'UTC') + offset_minutes * interval '1 minute')::date);
