-- Add the People fields required by the CRM table.
-- Apply once with the database migration runner before starting the API.
ALTER TABLE people
ADD COLUMN IF NOT EXISTS mba_school VARCHAR(200);

ALTER TABLE people
ADD COLUMN IF NOT EXISTS country VARCHAR(100);

ALTER TABLE people
ADD COLUMN IF NOT EXISTS lifecycle_stage VARCHAR(50) NOT NULL DEFAULT 'prospect';

ALTER TABLE people
ADD COLUMN IF NOT EXISTS prospect_score INTEGER;

ALTER TABLE people
DROP CONSTRAINT IF EXISTS people_prospect_score_range;

ALTER TABLE people ADD CONSTRAINT people_prospect_score_range CHECK (
    prospect_score IS NULL
    OR prospect_score BETWEEN 0 AND 5
);

CREATE INDEX IF NOT EXISTS ix_people_lifecycle_stage ON people (lifecycle_stage);