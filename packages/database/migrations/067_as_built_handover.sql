ALTER TABLE submittals DROP CONSTRAINT submittals_category_check,
 ADD CONSTRAINT submittals_category_check CHECK(category IN ('shop_drawing','product_data','material_sample','method_statement','other','as_built'));
ALTER TABLE transmittals DROP CONSTRAINT transmittals_purpose_check,
 ADD CONSTRAINT transmittals_purpose_check CHECK(purpose IN ('information','coordination','record','as_built'));

-- The existing issue and attachment triggers also check acceptance, current
-- revisions, project grants and the complete set of files before commit.
CREATE FUNCTION require_as_built_package() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM submittal_revisions r JOIN submittals s ON s.id=r.submittal_id
               WHERE r.project_id=NEW.project_id AND r.id=NEW.submittal_revision_id AND s.category='as_built') THEN
   RAISE EXCEPTION 'Choose an independently accepted as-built package' USING ERRCODE='P0409';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_as_built_package BEFORE INSERT ON transmittals
 FOR EACH ROW WHEN (NEW.purpose='as_built') EXECUTE FUNCTION require_as_built_package();
