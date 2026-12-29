import { Router } from 'express';
import { query } from '../db.js';
import * as sim from './simulator.js';
import * as alarms from './alarms.js';
import { bus } from './bus.js';
import * as commands from './commands.js';

const r = Router();
const wrap = (f) => (q, s, n) => Promise.resolve(f(q, s, n)).catch(n);
const fail = (status, message) => Object.assign(new Error(message), { status });
const requireRole = (...roles) => (q, s, n) => (roles.includes(q.user?.role) ? n() : s.status(403).json({ error: 'Insufficient permissions' }));
const adminOnly = (q, s, n) => (alarms.isAdminUser(q.user) ? n() : s.status(403).json({ error: 'Admin access only' }));
export const supervisorOrAdmin = (q, s, n) => (alarms.isAdminUser(q.user) || q.user?.role === 'SUPERVISOR' ? n() : s.status(403).json({ error: 'Insufficient permissions' }));

const SITE_COLS = 'id, name, integrated, sort_order AS "sortOrder"';
const RIG_COLS = 'name, location, well_type AS "wellType", status, remark';
const SCADA_COLS = 'code, name, status, installations, remark';
const PARAM_COLS = `id, facility_type AS "facilityType", param_key AS key, name, kind, unit,
  min_value AS "min", max_value AS "max", warn_low AS "warnLow", warn_high AS "warnHigh",
  alarm_low AS "alarmLow", alarm_high AS "alarmHigh", per_unit AS "perUnit", state,
  sub_kinds AS "subKinds", sort_order AS "sortOrder"`;

r.get('/sites', wrap(async (q, s) => {
  const [{ rows: sites }, { rows: facilities }] = await Promise.all([
    query(`SELECT ${SITE_COLS} FROM sites ORDER BY sort_order, id`),
    query('SELECT id, site_id AS "siteId", type, label, well_count AS "wellCount", tank_count AS "tankCount", pump_count AS "pumpCount" FROM facilities ORDER BY id'),
  ]);
  s.json(sites.map((site) => ({ ...site, facilities: facilities.filter((f) => f.siteId === site.id) })));
}));

r.get('/rigs', wrap(async (q, s) => {
  const { rows } = await query(`SELECT ${RIG_COLS} FROM rigs ORDER BY name COLLATE "C"`);
  s.json(rows);
}));

r.get('/scada-groups', wrap(async (q, s) => {
  const { rows } = await query(`SELECT ${SCADA_COLS} FROM scada_groups ORDER BY code COLLATE "C"`);
  s.json(rows);
}));

r.get('/parameters', wrap(async (q, s) => {
  const type = String(q.query.facility || '').trim().toUpperCase();
  if (!type) {
    const { rows } = await query(`SELECT ${PARAM_COLS} FROM parameter_defs ORDER BY facility_type, sort_order, id`);
    return s.json(rows);
  }
  const { rows } = await query(`SELECT ${PARAM_COLS} FROM parameter_defs WHERE facility_type = $1 ORDER BY sort_order, id`, [type]);
  if (!rows.length) throw fail(404, 'Unknown facility type');
  s.json(rows);
}));

r.get('/latest', wrap(async (q, s) => {
  const { site, facility } = q.query;
  s.json(sim.getLatest({ site, facility }));
}));

r.get('/sim/status', (q, s) => s.json(sim.status()));
r.post('/sim/pause', adminOnly, (q, s) => s.json(sim.pauseSim()));
r.post('/sim/resume', adminOnly, (q, s) => s.json(sim.resumeSim()));
r.post('/sim/speed', adminOnly, wrap(async (q, s) => {
  const st = sim.setSpeed(q.body?.speed);
  if (!st) throw fail(400, 'speed must be a positive number');
  s.json(st);
}));

const FAULTS = ['spike', 'stuck', 'dropout', 'trip'];
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

r.post('/sim/inject', adminOnly, wrap(async (q, s) => {
  const tag = String(q.body?.tag || q.body?.tagId || '').trim();
  const fault = String(q.body?.fault || '').trim().toLowerCase();
  if (!tag || !FAULTS.includes(fault)) throw fail(400, 'tag and fault (spike | stuck | dropout | trip) are required');
  const out = sim.injectFault(tag, fault);
  if (!out) throw fail(404, 'Tag not found or not live');
  s.json(out);
}));

// Server-Sent Events: full snapshot on connect, then only changed tags plus an `alive` id list
// every 2 s. Alarm/command events are immediate; heartbeat every 20 s. The frame shape remains
// { type:'tags', at, tags } so existing clients keep working.
const tagFingerprint = (t) => JSON.stringify([t.value, t.quality, t.state, t.alarmSeverity, t.fault, t.sub, t.manualAlarms]);
r.get('/stream', (q, s) => {
  s.status(200);
  s.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  s.flushHeaders?.();
  s.write(': connected\n\n');
  const send = (payload) => { try { s.write(`data: ${JSON.stringify(payload)}\n\n`); } catch {} };
  const lastFp = new Map(), lastAt = new Map();
  let ready = false;
  const buffered = [];
  const onTags = (payload) => {
    if (!ready) { buffered.push(payload); return; }
    const at = payload.at || Date.now();
    const changed = [], alive = [];
    for (const t of payload.tags || []) {
      const fp = tagFingerprint(t);
      if (lastFp.get(t.id) !== fp) { lastFp.set(t.id, fp); changed.push(t); }
      if (t.at && lastAt.get(t.id) !== t.at) {
        lastAt.set(t.id, t.at);
        if (at - t.at <= 5000) alive.push(t.id);
      }
    }
    send({ type: 'tags', at, tags: changed, alive });
  };
  const onAlarm = (payload) => send({ type: 'alarm', event: payload.type, alarm: payload.alarm });
  const onCommand = (payload) => send({ type: 'command', event: payload.type, command: payload.command });
  const connectAt = Date.now();
  const snapshot = sim.getLatest();
  const live = snapshot.filter((t) => t.state === 'normal');
  for (const t of live) { lastFp.set(t.id, tagFingerprint(t)); lastAt.set(t.id, t.at); }
  bus.on('tags', onTags);
  bus.on('alarm', onAlarm);
  bus.on('command', onCommand);
  send({
    type: 'tags', full: true, at: connectAt, tags: snapshot,
    alive: live.filter((t) => t.at && connectAt - t.at <= 5000).map((t) => t.id),
  });
  ready = true;
  while (buffered.length) onTags(buffered.shift());
  const hb = setInterval(() => { try { s.write(`: heartbeat ${Date.now()}\n\n`); } catch {} }, 20000);
  if (hb.unref) hb.unref();
  q.on('close', () => {
    clearInterval(hb);
    bus.off('tags', onTags);
    bus.off('alarm', onAlarm);
    bus.off('command', onCommand);
  });
});

r.get('/overview', wrap(async (q, s) => {
  const now = Date.now();
  const tags = sim.getTags();
  const paused = sim.isPaused();
  const staleLimit = sim.SIM_CONFIG.STALE_MS;
  const [{ rows: siteRows }, counts, events] = await Promise.all([
    query('SELECT id, name, integrated, sort_order AS "sortOrder" FROM sites ORDER BY sort_order, id'),
    alarms.getActiveAlarmCounts(),
    alarms.listActions({ limit: 25 }),
  ]);
  let staleTags = 0;
  const siteAgg = new Map();
  for (const t of tags) {
    let a = siteAgg.get(t.siteId);
    if (!a) { a = { live: 0, warn: 0, crit: 0, stale: 0 }; siteAgg.set(t.siteId, a); }
    if (t.state === 'normal') {
      a.live++;
      const stale = !paused && (t.quality === 'BAD' || (t.at && now - t.at > staleLimit));
      if (stale) { a.stale++; staleTags++; }
    }
    if (t.alarmSeverity === 'CRITICAL') a.crit++;
    else if (t.alarmSeverity === 'WARNING') a.warn++;
  }
  const sites = siteRows.map((site) => {
    const a = siteAgg.get(site.id) || { live: 0, warn: 0, crit: 0, stale: 0 };
    const status = !site.integrated ? 'not_integrated' : a.crit ? 'critical' : (a.warn || a.stale) ? 'warning' : 'online';
    return { ...site, ...a, status };
  });
  s.json({
    at: now, paused,
    kpis: { activeAlarms: counts, staleTags, sitesOnline: sites.filter((x) => x.integrated).length, sitesTotal: sites.length },
    sites, events,
  });
}));

r.get('/tags/:id/history', wrap(async (q, s) => {
  const id = q.params.id;
  const tag = sim.getTag(id);
  const [{ rows }, tagAlarms] = await Promise.all([
    query(`SELECT * FROM (
             SELECT at, value, quality FROM readings WHERE tag_id = $1 ORDER BY at DESC LIMIT 400
           ) x ORDER BY at ASC`, [id]),
    alarms.listAlarms({ tagId: id, state: 'ALL', limit: 20 }),
  ]);
  const byTime = new Map();
  for (const r of rows) byTime.set(new Date(r.at).getTime(), { at: r.at, value: r.value, quality: r.quality });
  for (const r of sim.getRecent(id)) byTime.set(r.at, { at: new Date(r.at).toISOString(), value: r.value, quality: 'GOOD' });
  const history = [...byTime.entries()].sort((a, b) => a[0] - b[0]).slice(-400).map(([, v]) => v);
  s.json({ tag: tag ? sim.publicTag(tag) : null, history, alarms: tagAlarms });
}));

r.get('/alarms', wrap(async (q, s) => {
  s.json(await alarms.listAlarms({
    state: q.query.state, severity: q.query.severity, site: q.query.site, tagId: q.query.tag,
    source: q.query.source, limit: q.query.limit,
  }));
}));

r.get('/actions', wrap(async (q, s) => {
  s.json(await alarms.listActions({
    limit: q.query.limit, alarmId: q.query.alarmId || q.query.alarm, site: q.query.site,
  }));
}));

const alarmId = (q) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Alarm not found');
  return q.params.id;
};

r.post('/alarms/manual', wrap(async (q, s) => {
  s.status(201).json(await alarms.raiseManualAlarm(q.body || {}, q.user));
}));

r.post('/alarms/:id/ack', wrap(async (q, s) => {
  s.json(await alarms.ackAlarm(alarmId(q), q.user, q.body?.note));
}));

r.post('/alarms/:id/action-taken', wrap(async (q, s) => {
  s.json(await alarms.markActionTaken(alarmId(q), q.user, q.body || {}));
}));

r.post('/alarms/:id/return', wrap(async (q, s) => {
  s.json(await alarms.returnForAction(alarmId(q), q.user, q.body?.note));
}));

r.post('/alarms/:id/info', wrap(async (q, s) => {
  s.json(await alarms.addInfo(alarmId(q), q.user, q.body?.note));
}));

r.post('/alarms/:id/remove', wrap(async (q, s) => {
  s.json(await alarms.removeManualAlarm(alarmId(q), q.user, q.body?.reason ?? q.body?.note));
}));

r.get('/commands', wrap(async (q, s) => {
  s.json(await commands.listCommands({ tagId: q.query.tagId || q.query.tag, limit: q.query.limit }));
}));

r.post('/commands', supervisorOrAdmin, wrap(async (q, s) => {
  const tagId = String(q.body?.tagId || q.body?.tag || '').trim();
  if (!tagId) throw fail(400, 'tagId is required');
  s.status(201).json(await commands.sendCommand(tagId, q.body?.action, q.user));
}));

export default r;
