-- DPR Portal schema (PostgreSQL 13+). Idempotent: safe to run repeatedly.

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   text NOT NULL UNIQUE,
  name          text,
  role          text NOT NULL DEFAULT 'EMPLOYEE' CHECK (role IN ('EMPLOYEE', 'SUPERVISOR', 'ADMIN')),
  password_hash text,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Login is name-based, so names must be unique (case-insensitive).
CREATE UNIQUE INDEX IF NOT EXISTS users_name_lower_key ON users (lower(name)) WHERE name IS NOT NULL;

-- Allow the DEVELOPER role (temporary maintenance tools such as Production Sites).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('EMPLOYEE', 'SUPERVISOR', 'ADMIN', 'DEVELOPER'));

-- One row per uploaded report version. Append-only (see triggers below).
CREATE TABLE IF NOT EXISTS dprs (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_type             text NOT NULL CHECK (report_type IN ('PRODUCTION', 'DRILLING')),
  report_date             date NOT NULL,
  area                    text NOT NULL,
  version                 integer NOT NULL CHECK (version >= 1),
  change_reason           text,
  -- Snapshot of the uploader at upload time (deliberately not a foreign key: history must not change).
  uploaded_by_employee_id text NOT NULL,
  uploaded_by_name        text,
  uploaded_at             timestamptz NOT NULL DEFAULT now(),
  file_original_name      text NOT NULL,
  file_size_bytes         integer NOT NULL,
  file_sha256             text NOT NULL,
  file_storage_key        text NOT NULL,
  record_hash             text NOT NULL,
  UNIQUE (report_type, report_date, area, version),
  CHECK (version = 1 OR coalesce(change_reason, '') <> '')
);
CREATE INDEX IF NOT EXISTS dprs_report_date_idx ON dprs (report_date);
CREATE INDEX IF NOT EXISTS dprs_uploader_idx    ON dprs (uploaded_by_employee_id);
CREATE INDEX IF NOT EXISTS dprs_uploaded_at_idx ON dprs (uploaded_at DESC);

CREATE TABLE IF NOT EXISTS production_rows (
  dpr_id         uuid NOT NULL REFERENCES dprs (id),
  row_no         integer NOT NULL,
  installation   text NOT NULL,
  target_tpd     double precision NOT NULL CHECK (target_tpd >= 0),
  production_tpd double precision NOT NULL CHECK (production_tpd >= 0),
  remarks        text NOT NULL DEFAULT '',
  PRIMARY KEY (dpr_id, row_no)
);

CREATE TABLE IF NOT EXISTS drilling_rows (
  dpr_id         uuid NOT NULL REFERENCES dprs (id),
  row_no         integer NOT NULL,
  rig            text NOT NULL,
  well           text NOT NULL DEFAULT '',
  well_type      text NOT NULL CHECK (well_type IN ('EXPLORATORY', 'DEVELOPMENT')),
  plan_depth_m   double precision NOT NULL CHECK (plan_depth_m >= 0),
  actual_depth_m double precision NOT NULL CHECK (actual_depth_m >= 0),
  status         text NOT NULL DEFAULT '',
  remarks        text NOT NULL DEFAULT '',
  PRIMARY KEY (dpr_id, row_no)
);

CREATE TABLE IF NOT EXISTS drilling_summaries (
  dpr_id              uuid PRIMARY KEY REFERENCES dprs (id),
  fy_target_m         double precision NOT NULL DEFAULT 0,
  meterage_achieved_m double precision NOT NULL DEFAULT 0,
  planned_wells       double precision NOT NULL DEFAULT 0,
  completed_wells     double precision NOT NULL DEFAULT 0
);

-- Temporary, editable master list of production sites.
-- Kept separate from the immutable DPR records so developers can correct site
-- details without ever touching submitted reports or version history.
CREATE TABLE IF NOT EXISTS production_sites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area        text NOT NULL DEFAULT '',
  name        text NOT NULL,
  site_type   text NOT NULL DEFAULT 'GGS',
  target_tpd  double precision NOT NULL DEFAULT 0 CHECK (target_tpd >= 0),
  operator    text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'OK',
  notes       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (area, name)
);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'production_sites' AND column_name = 'data_status') THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'production_sites' AND column_name = 'status') THEN
      ALTER TABLE production_sites DROP COLUMN status;
    END IF;
    ALTER TABLE production_sites RENAME COLUMN data_status TO status;
  END IF;
END $$;
ALTER TABLE production_sites ALTER COLUMN status SET DEFAULT 'OK';
ALTER TABLE production_sites ALTER COLUMN area SET DEFAULT '';
UPDATE production_sites SET status = CASE WHEN upper(status) IN ('DATA_AVAILABLE', 'DRILLING_COMPLETED', 'OK') THEN 'OK' ELSE 'NOK' END
 WHERE upper(status) NOT IN ('OK', 'NOK');
CREATE INDEX IF NOT EXISTS production_sites_area_idx ON production_sites (area);

-- Temporary, editable master list of drilling sites (from the field status board).
CREATE TABLE IF NOT EXISTS drilling_sites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE,
  data       text NOT NULL DEFAULT '—',
  status     text NOT NULL DEFAULT 'OK',
  location   text NOT NULL DEFAULT '',
  notes      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE drilling_sites ALTER COLUMN status SET DEFAULT 'OK';
UPDATE drilling_sites SET status = CASE WHEN upper(status) IN ('DATA_AVAILABLE', 'DRILLING_COMPLETED', 'OK') THEN 'OK' ELSE 'NOK' END
 WHERE upper(status) NOT IN ('OK', 'NOK');

-- Developer-managed dashboard detail rows, stored per report date.
-- These never alter immutable DPR records; they are merged into analytics
-- responses, overriding a matching DPR row or adding a new one.
CREATE TABLE IF NOT EXISTS production_custom_rows (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date    date NOT NULL,
  area           text NOT NULL DEFAULT '',
  installation   text NOT NULL,
  target_tpd     double precision NOT NULL DEFAULT 0 CHECK (target_tpd >= 0),
  production_tpd double precision NOT NULL DEFAULT 0 CHECK (production_tpd >= 0),
  remarks        text NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS production_custom_rows_key
  ON production_custom_rows (report_date, lower(area), lower(installation));
CREATE INDEX IF NOT EXISTS production_custom_rows_date_idx ON production_custom_rows (report_date);

CREATE TABLE IF NOT EXISTS drilling_custom_rows (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date    date NOT NULL,
  area           text NOT NULL DEFAULT '',
  rig            text NOT NULL,
  well           text NOT NULL DEFAULT '',
  well_type      text NOT NULL DEFAULT 'DEVELOPMENT' CHECK (well_type IN ('EXPLORATORY', 'DEVELOPMENT')),
  plan_depth_m   double precision NOT NULL DEFAULT 0 CHECK (plan_depth_m >= 0),
  actual_depth_m double precision NOT NULL DEFAULT 0 CHECK (actual_depth_m >= 0),
  status         text NOT NULL DEFAULT '',
  remarks        text NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS drilling_custom_rows_key
  ON drilling_custom_rows (report_date, lower(area), lower(rig), lower(well));
CREATE INDEX IF NOT EXISTS drilling_custom_rows_date_idx ON drilling_custom_rows (report_date);

CREATE TABLE IF NOT EXISTS audits (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor     text,
  action    text NOT NULL,
  entity_id uuid REFERENCES dprs (id),
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audits_entity_idx ON audits (entity_id);
CREATE INDEX IF NOT EXISTS audits_actor_at_idx ON audits (actor, at DESC);
CREATE INDEX IF NOT EXISTS audits_at_idx ON audits (at DESC);

-- "Current" report = highest version per (type, date, area). Nothing mutable is stored for this.
CREATE OR REPLACE VIEW current_dprs AS
  SELECT DISTINCT ON (report_type, report_date, area) *
  FROM dprs
  ORDER BY report_type, report_date, area, version DESC;

-- Immutability: any UPDATE, DELETE or TRUNCATE on report data is refused by the database itself.
CREATE OR REPLACE FUNCTION refuse_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'DPR records are immutable' USING ERRCODE = 'integrity_constraint_violation';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['dprs', 'production_rows', 'drilling_rows', 'drilling_summaries'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_immutable', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_change()', t || '_immutable', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_no_truncate', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()', t || '_no_truncate', t);
  END LOOP;
END $$;
