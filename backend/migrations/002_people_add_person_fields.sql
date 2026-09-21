-- Add the People fields needed by the redesigned Add Person modal.
-- Apply once with the database migration runner before starting the API.
ALTER TABLE people
ADD COLUMN IF NOT EXISTS undergrad_school VARCHAR(200);

ALTER TABLE people
ADD COLUMN IF NOT EXISTS graduation_year INTEGER;

ALTER TABLE people
ADD COLUMN IF NOT EXISTS lead_source VARCHAR(150);

ALTER TABLE people
ADD COLUMN IF NOT EXISTS endurance_leads JSONB;

ALTER TABLE people
ADD COLUMN IF NOT EXISTS endurance_backed BOOLEAN NOT NULL DEFAULT false;
