CREATE TABLE IF NOT EXISTS cx27.associate_roster (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name varchar(120) NOT NULL CHECK(length(trim(full_name))>0), quota_count integer NOT NULL CHECK(quota_count BETWEEN 1 AND 100), member_id uuid UNIQUE REFERENCES cx27.members(id), linked_at timestamptz, linked_by text, imported_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS cx27_associate_roster_name ON cx27.associate_roster(lower(trim(full_name)));
REVOKE ALL ON cx27.associate_roster FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON cx27.associate_roster TO caixinha27_api;
