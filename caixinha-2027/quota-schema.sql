ALTER TABLE cx27.members ADD COLUMN IF NOT EXISTS quota_count integer CHECK (quota_count BETWEEN 1 AND 100);
