-- Monitoring schema (PostgreSQL 13+). Idempotent: safe to run repeatedly.
-- Live monitoring is DEMO / simulated data. Nothing here touches the immutable DPR tables.

CREATE TABLE IF NOT EXISTS sites (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  integrated  boolean NOT NULL DEFAULT true,
  sort_order  integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS facilities (
  id          text PRIMARY KEY,
  site_id     text NOT NULL REFERENCES sites (id),
  type        text NOT NULL,
  label       text NOT NULL DEFAULT '',
  well_count  integer NOT NULL DEFAULT 0,
  tank_count  integer NOT NULL DEFAULT 0,
  pump_count  integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS facilities_site_idx ON facilities (site_id);
CREATE INDEX IF NOT EXISTS facilities_type_idx ON facilities (type);

CREATE TABLE IF NOT EXISTS rigs (
  name        text PRIMARY KEY,
  location    text NOT NULL DEFAULT '',
  well_type   text NOT NULL DEFAULT 'DEVELOPMENT',
  status      text NOT NULL,
  remark      text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS scada_groups (
  code          text PRIMARY KEY,
  name          text NOT NULL,
  status        text NOT NULL DEFAULT 'DATA_AVAILABLE',
  installations text NOT NULL DEFAULT '',
  remark        text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS parameter_defs (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  facility_type text NOT NULL,
  param_key     text NOT NULL,
  name          text NOT NULL,
  kind          text NOT NULL,
  unit          text NOT NULL DEFAULT '',
  min_value     double precision,
  max_value     double precision,
  warn_low      double precision,
  warn_high     double precision,
  alarm_low     double precision,
  alarm_high    double precision,
  per_unit      text NOT NULL DEFAULT 'none',
  state         text NOT NULL DEFAULT 'normal',
  sub_kinds     text[] NOT NULL DEFAULT '{}',
  sort_order    integer NOT NULL DEFAULT 0,
  UNIQUE (facility_type, param_key)
);

-- Downsampled history (about one row per tag per 30 s, plus anomalies). Pruned after 3 days.
CREATE TABLE IF NOT EXISTS readings (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tag_id   text NOT NULL,
  value    double precision,
  quality  text NOT NULL DEFAULT 'GOOD',
  at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS readings_tag_at_idx ON readings (tag_id, at DESC);
CREATE INDEX IF NOT EXISTS readings_at_idx ON readings (at);

CREATE TABLE IF NOT EXISTS alarms (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag_id        text NOT NULL,
  tag_name      text NOT NULL DEFAULT '',
  site_id       text,
  facility_type text,
  rule          text NOT NULL,
  severity      text NOT NULL CHECK (severity IN ('WARNING', 'CRITICAL', 'NOTE')),
  state         text NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE', 'ACKNOWLEDGED', 'CLEARED', 'REMOVED')),
  message       text NOT NULL DEFAULT '',
  value         double precision,
  raised_at     timestamptz NOT NULL DEFAULT now(),
  ack_by        text,
  ack_note      text,
  acked_at      timestamptz,
  cleared_at    timestamptz
);
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'SIMULATED';
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '';
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS handling_status text NOT NULL DEFAULT 'OPEN';
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS raised_by text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS raised_by_employee_id text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS raised_by_role text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS ack_by_role text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS action_taken_by text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS action_taken_by_employee_id text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS action_taken_by_role text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS action_taken_at timestamptz;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS action_taken_note text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS action_taken_tags text[];
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS confirmed_by text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS confirmed_by_employee_id text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS confirmed_by_role text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS confirmation_note text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS removed_by text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS removed_by_employee_id text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS removed_by_role text;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS removed_at timestamptz;
ALTER TABLE alarms ADD COLUMN IF NOT EXISTS removal_reason text;
ALTER TABLE alarms DROP CONSTRAINT IF EXISTS alarms_severity_check;
ALTER TABLE alarms ADD CONSTRAINT alarms_severity_check CHECK (severity IN ('WARNING', 'CRITICAL', 'NOTE'));
ALTER TABLE alarms DROP CONSTRAINT IF EXISTS alarms_state_check;
ALTER TABLE alarms ADD CONSTRAINT alarms_state_check CHECK (state IN ('ACTIVE', 'ACKNOWLEDGED', 'CLEARED', 'REMOVED'));
ALTER TABLE alarms DROP CONSTRAINT IF EXISTS alarms_source_check;
ALTER TABLE alarms ADD CONSTRAINT alarms_source_check CHECK (source IN ('SIMULATED', 'MANUAL'));
ALTER TABLE alarms DROP CONSTRAINT IF EXISTS alarms_handling_status_check;
ALTER TABLE alarms ADD CONSTRAINT alarms_handling_status_check CHECK (handling_status IN ('OPEN', 'ACTION_TAKEN', 'CONFIRMED', 'RETURNED'));
CREATE INDEX IF NOT EXISTS alarms_state_idx ON alarms (state);
CREATE INDEX IF NOT EXISTS alarms_tag_idx ON alarms (tag_id, raised_at DESC);
CREATE INDEX IF NOT EXISTS alarms_raised_idx ON alarms (raised_at DESC);
CREATE INDEX IF NOT EXISTS alarms_source_idx ON alarms (source);
DROP INDEX IF EXISTS alarms_open_uniq;
CREATE UNIQUE INDEX IF NOT EXISTS alarms_open_uniq ON alarms (tag_id, rule) WHERE state IN ('ACTIVE', 'ACKNOWLEDGED') AND source = 'SIMULATED';

CREATE TABLE IF NOT EXISTS alarm_events (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alarm_id            uuid,
  tag_id              text,
  event               text NOT NULL,
  severity            text,
  rule                text,
  actor               text,
  actor_role          text,
  actor_employee_id   text,
  note                text,
  at                  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE alarm_events ADD COLUMN IF NOT EXISTS actor_role text;
ALTER TABLE alarm_events ADD COLUMN IF NOT EXISTS actor_employee_id text;
CREATE INDEX IF NOT EXISTS alarm_events_at_idx ON alarm_events (at DESC);
CREATE INDEX IF NOT EXISTS alarm_events_alarm_idx ON alarm_events (alarm_id);

-- Append-only command lifecycle log. One row per state transition (SENT, ACKED, FAILED, TIMEOUT).
CREATE TABLE IF NOT EXISTS commands (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  command_id  uuid NOT NULL,
  tag_id      text NOT NULL,
  action      text NOT NULL,
  state       text NOT NULL CHECK (state IN ('SENT', 'ACKED', 'FAILED', 'TIMEOUT')),
  actor       text,
  detail      text NOT NULL DEFAULT '',
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS commands_command_idx ON commands (command_id, at);
CREATE INDEX IF NOT EXISTS commands_at_idx ON commands (at DESC);

CREATE OR REPLACE FUNCTION refuse_monitoring_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Monitoring audit records are append-only' USING ERRCODE = 'integrity_constraint_violation';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['alarm_events', 'commands'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_append_only', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_monitoring_change()', t || '_append_only', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_no_truncate', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION refuse_monitoring_change()', t || '_no_truncate', t);
  END LOOP;
END $$;
