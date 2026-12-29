// Alarm engine: turns rule candidates from rules.js into alarm rows + append-only alarm_events.
// Simulated alarms auto-clear when the condition returns to normal and drive tag colours/state.
// Manual alarms are raised by any signed-in user, acknowledged by admins, and removed only by
// their raiser before anyone notes or acknowledges them. Employee notes stay pending until an
// admin confirms or returns them.
import { query } from '../db.js';
import { bus } from './bus.js';
import { evaluateAll } from './rules.js';
import { SIM_CONFIG, getTags, persistNow, publicTag } from './simulator.js';

export const ALARM_COLS = `id, tag_id AS "tagId", tag_name AS "tagName", site_id AS "siteId", facility_type AS "facilityType",
  rule, severity, state, source, message, value, tags, notes, handling_status AS "handlingStatus",
  raised_at AS "raisedAt", raised_by AS "raisedBy", raised_by_employee_id AS "raisedByEmployeeId", raised_by_role AS "raisedByRole",
  ack_by AS "ackBy", ack_by_role AS "ackByRole", ack_note AS "ackNote", acked_at AS "ackedAt",
  action_taken_by AS "actionTakenBy", action_taken_by_employee_id AS "actionTakenByEmployeeId", action_taken_by_role AS "actionTakenByRole",
  action_taken_at AS "actionTakenAt", action_taken_note AS "actionTakenNote", action_taken_tags AS "actionTakenTags",
  confirmed_by AS "confirmedBy", confirmed_by_employee_id AS "confirmedByEmployeeId", confirmed_by_role AS "confirmedByRole",
  confirmed_at AS "confirmedAt", confirmation_note AS "confirmationNote",
  removed_by AS "removedBy", removed_by_employee_id AS "removedByEmployeeId", removed_by_role AS "removedByRole",
  removed_at AS "removedAt", removal_reason AS "removalReason", cleared_at AS "clearedAt"`;

const EVENT_COLS = `e.id, e.alarm_id AS "alarmId", e.tag_id AS "tagId", coalesce(a.tag_name, '') AS "tagName",
  coalesce(a.site_id, '') AS "siteId", coalesce(a.facility_type, '') AS "facilityType",
  coalesce(a.source, 'SIMULATED') AS source, coalesce(e.rule, a.rule, '') AS rule,
  e.event, e.severity, e.actor, e.actor_role AS "actorRole", e.actor_employee_id AS "actorEmployeeId",
  e.note, e.at, a.message AS "alarmMessage", a.state AS "alarmState", a.handling_status AS "handlingStatus"`;

const active = new Map();
const manualActive = new Map();
let ready = false;
let loading = null;
let busy = false;

const fail = (status, message) => Object.assign(new Error(message), { status });
const keyOf = (tagId, rule) => `${tagId}::${rule}`;
const DEV_IDS = new Set(String(process.env.DEVELOPER_EMPLOYEE_IDS || '').split(',').map((x) => x.trim()).filter(Boolean));

export function isAdminUser(user) {
  return !!user && (user.role === 'ADMIN' || user.role === 'DEVELOPER' || (!!user.employeeId && DEV_IDS.has(user.employeeId)));
}
export function canAckSimulated(user) {
  return isAdminUser(user) || user?.role === 'SUPERVISOR';
}
function actorOf(user, fallbackRole = 'UNKNOWN') {
  return {
    name: user?.name || 'System',
    role: user?.role || fallbackRole,
    employeeId: user?.employeeId || null,
  };
}
function systemActor() {
  return { name: 'System', role: 'SIMULATOR', employeeId: null };
}

export async function ensureReady() {
  if (ready) return;
  if (!loading) loading = (async () => {
    const { rows } = await query(`SELECT ${ALARM_COLS} FROM alarms WHERE state IN ('ACTIVE', 'ACKNOWLEDGED')`);
    for (const row of rows) {
      if (row.source === 'MANUAL') manualActive.set(row.id, row);
      else active.set(keyOf(row.tagId, row.rule), row);
    }
    refreshSeverities(getTags());
    ready = true;
  })();
  return loading;
}

export function resetEngine() { active.clear(); manualActive.clear(); ready = false; loading = null; busy = false; }

function rank(sev) { return sev === 'CRITICAL' ? 3 : sev === 'WARNING' ? 2 : sev === 'NOTE' ? 1 : 0; }

function manualSummary(a) {
  return {
    id: a.id, severity: a.severity, message: a.message, state: a.state,
    handlingStatus: a.handlingStatus, raisedBy: a.raisedBy, raisedByRole: a.raisedByRole, raisedAt: a.raisedAt,
  };
}

function refreshSeverities(tags) {
  const byTag = new Map();
  for (const a of active.values()) {
    if (a.source !== 'SIMULATED') continue;
    const r = rank(a.severity);
    if ((byTag.get(a.tagId) || 0) < r) byTag.set(a.tagId, r);
  }
  const manualByTag = new Map();
  for (const a of manualActive.values()) {
    if (a.source !== 'MANUAL' || (a.state !== 'ACTIVE' && a.state !== 'ACKNOWLEDGED')) continue;
    const list = manualByTag.get(a.tagId) || [];
    list.push(manualSummary(a));
    manualByTag.set(a.tagId, list);
  }
  for (const t of tags) {
    const r = byTag.get(t.id);
    t.alarmSeverity = r === 3 ? 'CRITICAL' : r === 2 ? 'WARNING' : r === 1 ? 'NOTE' : null;
    t.manualAlarms = (manualByTag.get(t.id) || []).sort((a, b) => new Date(b.raisedAt) - new Date(a.raisedAt));
  }
}

function notifyTagSeverity(tag) {
  if (!tag) return;
  refreshSeverities(getTags());
  persistNow(tag);
  bus.emit('tags', { at: Date.now(), tags: [publicTag(tag)] });
}

async function logEvent(alarm, event, actor, note = null) {
  await query(
    `INSERT INTO alarm_events (alarm_id, tag_id, event, severity, rule, actor, actor_role, actor_employee_id, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [alarm.id, alarm.tagId, event, alarm.severity, alarm.rule, actor.name, actor.role, actor.employeeId, note]);
}

export async function raiseAlarm({ tagId, tag, rule, severity, message, value }) {
  const key = keyOf(tagId, rule);
  if (active.has(key)) return active.get(key);
  const t = tag || getTags().find((x) => x.id === tagId);
  if (!t) return null;
  const { rows: [row] } = await query(
    `INSERT INTO alarms (tag_id, tag_name, site_id, facility_type, rule, severity, state, source, message, value)
     VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE','SIMULATED',$7,$8)
     ON CONFLICT DO NOTHING
     RETURNING ${ALARM_COLS}`,
    [tagId, t.name, t.siteId, t.facilityType, rule, severity, message || `${t.name}: ${rule}`, value ?? t.value]);
  if (!row) {
    const { rows: [existing] } = await query(
      `SELECT ${ALARM_COLS} FROM alarms WHERE tag_id = $1 AND rule = $2 AND source = 'SIMULATED' AND state IN ('ACTIVE', 'ACKNOWLEDGED') LIMIT 1`,
      [tagId, rule]);
    if (existing) { active.set(key, existing); return existing; }
    return null;
  }
  await logEvent(row, 'RAISED', systemActor(), row.message);
  active.set(key, row);
  refreshSeverities(getTags());
  persistNow(t);
  bus.emit('alarm', { type: 'raised', alarm: row });
  return row;
}

export async function clearAlarm(key, note = 'Value returned to normal') {
  const alarm = active.get(key);
  if (!alarm) return null;
  if (alarm.handlingStatus === 'ACTION_TAKEN' || alarm.handlingStatus === 'RETURNED') return null;
  await query("UPDATE alarms SET state = 'CLEARED', cleared_at = now() WHERE id = $1 AND state <> 'CLEARED'", [alarm.id]);
  await logEvent(alarm, 'CLEARED', systemActor(), note);
  active.delete(key);
  const cleared = { ...alarm, state: 'CLEARED', clearedAt: new Date().toISOString() };
  const tag = getTags().find((t) => t.id === alarm.tagId);
  if (tag) notifyTagSeverity(tag);
  else refreshSeverities(getTags());
  bus.emit('alarm', { type: 'cleared', alarm: cleared });
  return cleared;
}

async function handleTick({ tags, now }) {
  const candidates = evaluateAll(tags, now, SIM_CONFIG.STALE_MS);
  const byKey = new Map();
  for (const c of candidates) {
    const key = keyOf(c.tagId, c.rule);
    if (!byKey.has(key)) byKey.set(key, c);
  }
  for (const [key, c] of byKey) {
    if (active.has(key)) continue;
    try { await raiseAlarm(c); } catch (e) { console.error('raise alarm failed:', e.message); }
  }
  for (const [key, alarm] of [...active.entries()]) {
    if (alarm.rule === 'command_failed') continue;
    if (alarm.handlingStatus === 'ACTION_TAKEN' || alarm.handlingStatus === 'RETURNED') continue;
    if (byKey.has(key)) continue;
    try { await clearAlarm(key); } catch (e) { console.error('clear alarm failed:', e.message); }
  }
  refreshSeverities(tags);
}

bus.on('tick', (ev) => {
  if (!ready || busy) return;
  busy = true;
  (async () => { try { await handleTick(ev); } finally { busy = false; } })();
});

function cleanText(v, max, label) {
  const s = String(v ?? '').trim();
  if (s.length > max) throw fail(400, `${label} must be ${max} characters or fewer`);
  return s;
}

function cleanTags(raw) {
  if (raw == null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (const item of list) {
    const s = String(item ?? '').trim();
    if (!s) continue;
    if (s.length > 40) throw fail(400, 'Each tag must be 40 characters or fewer');
    if (!out.includes(s)) out.push(s);
    if (out.length > 12) throw fail(400, 'Select up to 12 tags');
  }
  return out;
}

function remember(row) {
  if (row.source === 'MANUAL') manualActive.set(row.id, row);
  else active.set(keyOf(row.tagId, row.rule), row);
}

async function loadAlarm(id) {
  const { rows: [existing] } = await query(`SELECT ${ALARM_COLS} FROM alarms WHERE id = $1`, [id]);
  if (!existing) throw fail(404, 'Alarm not found');
  return existing;
}

export async function raiseManualAlarm({ tagId, type, severity, description, tags, notes }, user) {
  const tag = getTags().find((t) => t.id === String(tagId ?? '').trim());
  if (!tag) throw fail(404, 'Tag not found');
  const sev = String(severity || type || '').trim().toUpperCase();
  if (!['WARNING', 'CRITICAL', 'NOTE'].includes(sev)) throw fail(400, 'Alarm type must be WARNING, CRITICAL or NOTE');
  const desc = cleanText(description, 500, 'Description');
  if (!desc) throw fail(400, 'Description is required');
  const note = cleanText(notes, 500, 'Notes');
  const tagList = cleanTags(tags);
  const actor = actorOf(user);
  const { rows: [row] } = await query(
    `INSERT INTO alarms (tag_id, tag_name, site_id, facility_type, rule, severity, state, source, message, value,
                         tags, notes, raised_by, raised_by_employee_id, raised_by_role, handling_status)
     VALUES ($1,$2,$3,$4,'manual',$5,'ACTIVE','MANUAL',$6,$7,$8,$9,$10,$11,$12,'OPEN')
     RETURNING ${ALARM_COLS}`,
    [tag.id, tag.name, tag.siteId, tag.facilityType, sev, desc, tag.value, tagList, note, actor.name, actor.employeeId, actor.role]);
  await logEvent(row, 'RAISED', actor, desc);
  manualActive.set(row.id, row);
  notifyTagSeverity(tag);
  bus.emit('alarm', { type: 'raised', alarm: row });
  return row;
}

export async function ackAlarm(id, user, note) {
  const existing = await loadAlarm(id);
  const pending = existing.handlingStatus === 'ACTION_TAKEN' || existing.handlingStatus === 'RETURNED';
  if (existing.source === 'MANUAL') {
    if (!isAdminUser(user)) throw fail(403, 'Only admins can acknowledge manual alarms');
  } else {
    if (!canAckSimulated(user)) throw fail(403, 'Insufficient permissions');
    if (pending && !isAdminUser(user)) throw fail(403, 'Only admins can finalize an employee note');
  }
  if (existing.state === 'CLEARED' || existing.state === 'REMOVED') throw fail(400, 'Alarm is already closed');
  if (existing.state === 'ACKNOWLEDGED') throw fail(409, 'Alarm is already acknowledged');
  const text = String(note ?? '').trim() || `Acknowledged by ${user.name}`;
  const actor = actorOf(user);
  const admin = isAdminUser(user);
  const confirmNow = admin && (existing.source === 'MANUAL' || pending);
  const { rows: [row] } = await query(
    `UPDATE alarms SET state = 'ACKNOWLEDGED', ack_by = $1, ack_by_role = $2, ack_note = $3, acked_at = now(),
       handling_status = CASE WHEN $4 THEN 'CONFIRMED' ELSE handling_status END,
       confirmed_by = CASE WHEN $4 THEN $5 ELSE confirmed_by END,
       confirmed_by_employee_id = CASE WHEN $4 THEN $6 ELSE confirmed_by_employee_id END,
       confirmed_by_role = CASE WHEN $4 THEN $7 ELSE confirmed_by_role END,
       confirmed_at = CASE WHEN $4 THEN now() ELSE confirmed_at END,
       confirmation_note = CASE WHEN $4 THEN $3 ELSE confirmation_note END
     WHERE id = $8 AND state = 'ACTIVE'
     RETURNING ${ALARM_COLS}`,
    [actor.name, actor.role, text, confirmNow, actor.name, actor.employeeId, actor.role, id]);
  if (!row) throw fail(409, 'Alarm could not be acknowledged');
  const confirmedPending = confirmNow && pending;
  await logEvent(row, confirmedPending ? 'CONFIRMED' : 'ACKNOWLEDGED', actor, text);
  remember(row);
  const tag = getTags().find((t) => t.id === row.tagId);
  if (tag) notifyTagSeverity(tag);
  bus.emit('alarm', { type: confirmedPending ? 'confirmed' : 'acknowledged', alarm: row });
  return row;
}

export async function markActionTaken(id, user, body = {}) {
  const existing = await loadAlarm(id);
  if (existing.state !== 'ACTIVE') throw fail(409, 'Only active alarms can be noted');
  if (existing.handlingStatus === 'ACTION_TAKEN') throw fail(409, 'Alarm is already awaiting admin confirmation');
  if (existing.handlingStatus === 'CONFIRMED') throw fail(409, 'Alarm has already been confirmed by admin');
  const note = cleanText(body.note, 500, 'Note');
  const tagList = cleanTags(body.tags);
  const actor = actorOf(user);
  const { rows: [row] } = await query(
    `UPDATE alarms SET handling_status = 'ACTION_TAKEN', action_taken_by = $1, action_taken_by_employee_id = $2,
       action_taken_by_role = $3, action_taken_at = now(), action_taken_note = $4, action_taken_tags = $5
     WHERE id = $6 RETURNING ${ALARM_COLS}`,
    [actor.name, actor.employeeId, actor.role, note, tagList, id]);
  await logEvent(row, 'ACTION_TAKEN', actor, note || 'Marked as noted');
  remember(row);
  const tag = getTags().find((t) => t.id === row.tagId);
  if (tag && row.source === 'MANUAL') notifyTagSeverity(tag);
  bus.emit('alarm', { type: 'action_taken', alarm: row });
  return row;
}

export async function returnForAction(id, user, note) {
  if (!isAdminUser(user)) throw fail(403, 'Only admins can return a note for more action');
  const existing = await loadAlarm(id);
  if (existing.handlingStatus !== 'ACTION_TAKEN') throw fail(409, 'No pending note to return');
  if (existing.state !== 'ACTIVE') throw fail(409, 'Only active alarms can be returned for more action');
  const text = cleanText(note, 500, 'Return note') || 'Returned for more action';
  const actor = actorOf(user);
  const { rows: [row] } = await query(
    "UPDATE alarms SET handling_status = 'RETURNED' WHERE id = $1 RETURNING " + ALARM_COLS, [id]);
  await logEvent(row, 'RETURNED', actor, text);
  remember(row);
  const tag = getTags().find((t) => t.id === row.tagId);
  if (tag && row.source === 'MANUAL') notifyTagSeverity(tag);
  bus.emit('alarm', { type: 'returned', alarm: row });
  return row;
}

export async function addInfo(id, user, note) {
  const existing = await loadAlarm(id);
  if (existing.source !== 'SIMULATED') throw fail(400, 'Information can only be added to simulated alarms');
  if (existing.state === 'CLEARED' || existing.state === 'REMOVED') throw fail(400, 'Alarm is already closed');
  const text = cleanText(note, 500, 'Information');
  if (!text) throw fail(400, 'Information is required');
  await logEvent(existing, 'INFO_ADDED', actorOf(user), text);
  bus.emit('alarm', { type: 'info', alarm: existing });
  return { ok: true };
}

export async function removeManualAlarm(id, user, reason) {
  const existing = await loadAlarm(id);
  if (existing.source !== 'MANUAL') throw fail(403, 'Simulated alarms cannot be removed');
  const mine = existing.raisedByEmployeeId
    ? existing.raisedByEmployeeId === user?.employeeId
    : existing.raisedBy === user?.name;
  if (!mine) throw fail(403, 'Only the person who raised this alarm can remove it');
  if (existing.state === 'REMOVED') throw fail(409, 'Alarm is already removed');
  if (existing.state !== 'ACTIVE' || existing.handlingStatus !== 'OPEN') {
    throw fail(409, 'Alarm can only be removed before it is acknowledged or noted');
  }
  const text = cleanText(reason, 300, 'Removal reason');
  if (!text) throw fail(400, 'Removal reason is required');
  const actor = actorOf(user);
  const { rows: [row] } = await query(
    `UPDATE alarms SET state = 'REMOVED', removed_by = $1, removed_by_employee_id = $2, removed_by_role = $3,
       removed_at = now(), removal_reason = $4
     WHERE id = $5 RETURNING ${ALARM_COLS}`,
    [actor.name, actor.employeeId, actor.role, text, id]);
  await logEvent(row, 'REMOVED', actor, text);
  manualActive.delete(row.id);
  const tag = getTags().find((t) => t.id === row.tagId);
  if (tag) notifyTagSeverity(tag);
  bus.emit('alarm', { type: 'removed', alarm: row });
  return row;
}

export async function listAlarms({ state, severity, site, tagId, source, limit = 100 } = {}) {
  const w = [], p = [];
  const add = (sql, ...vals) => {
    let s = sql;
    for (const v of vals) { p.push(v); s = s.replace('?', '$' + p.length); }
    w.push(s);
  };
  const st = String(state || '').toUpperCase();
  if (st === 'ACTIVE') add("state = ?", 'ACTIVE');
  else if (st === 'ACKNOWLEDGED') add("state = ?", 'ACKNOWLEDGED');
  else if (st === 'REMOVED') add("state = ?", 'REMOVED');
  else if (st === 'CLEARED') add("state = ?", 'CLEARED');
  if (severity) add('severity = ?', String(severity).toUpperCase());
  if (site) add('site_id = ?', site);
  if (tagId) add('tag_id = ?', tagId);
  if (source) add('source = ?', String(source).toUpperCase());
  const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 500);
  const { rows } = await query(`SELECT ${ALARM_COLS} FROM alarms ${where} ORDER BY raised_at DESC LIMIT ${lim}`, p);
  return rows;
}

export async function listActions({ limit = 100, alarmId, site } = {}) {
  const w = [], p = [];
  if (alarmId) { p.push(alarmId); w.push(`e.alarm_id = $${p.length}`); }
  if (site) { p.push(site); w.push(`a.site_id = $${p.length}`); }
  const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 500);
  const { rows } = await query(
    `SELECT ${EVENT_COLS}
       FROM alarm_events e LEFT JOIN alarms a ON a.id = e.alarm_id
       ${where}
      ORDER BY e.at DESC, e.id DESC LIMIT ${lim}`, p);
  return rows;
}

export async function getActiveAlarmCounts() {
  const { rows } = await query(`SELECT severity, count(*)::int AS n FROM alarms WHERE state IN ('ACTIVE','ACKNOWLEDGED') GROUP BY severity`);
  const out = { WARNING: 0, CRITICAL: 0, NOTE: 0, total: 0 };
  for (const r of rows) { out[r.severity] = r.n; out.total += r.n; }
  return out;
}

// Used by the command handler (command_failed is a simulated alarm that does not auto-clear).
export async function raiseCommandAlarm(tagId, message) {
  return raiseAlarm({ tagId, rule: 'command_failed', severity: 'WARNING', message });
}
