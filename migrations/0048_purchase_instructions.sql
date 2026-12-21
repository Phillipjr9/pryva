-- Only the application role should access targeting metadata.
CREATE TABLE IF NOT EXISTS purchase_instructions (
  scope text PRIMARY KEY,
  content jsonb NOT NULL,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE purchase_instructions ENABLE ROW LEVEL SECURITY;
