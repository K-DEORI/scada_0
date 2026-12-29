-- Accounts: email-based login. Idempotent and safe to run repeatedly.
-- employee_id stays as an internal identifier for existing report snapshots.

ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;

-- Login is email-based, so emails must be unique (case-insensitive).
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users (lower(email)) WHERE email IS NOT NULL;
