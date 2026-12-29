// In-memory tag simulator. Generates DEMO values for every live tag every ~2 seconds,
// persists downsampled history to PostgreSQL and keeps only the latest value in memory.
import { query } from '../db.js';
import { KIND_CONFIG } from './config.js';
import { bus } from './bus.js';

const TICK_MS = 2000;
const PERSIST_MS = 30000;
const STALE_MS = 15000;
const PRUNE_MS = 5 * 60 * 1000;
const FAULT_MS = 45000;
const FIRST_WARNING_MS = 30000;
const FIRST_CRITICAL_MS = 150000;
const WARNING_MIN_MS = 120000;
const WARNING_MAX_MS = 240000;
const CRITICAL_MIN_MS = 480000;
const CRITICAL_MAX_MS = 720000;
const EPISODE_MIN_MS = 30000;
const EPISODE_MAX_MS = 60000;

const tags = new Map();
let tagList = [];
let paused = false;
let speed = 1;
let started = false;
let timer = null;
let pruneTimer = null;
let lastFlush = 0;
let flushing = false;
let nextWarningAt = null;
let nextCriticalAt = null;
const pending = new Map();

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const round = (v, d) => { const f = 10 ** d; return Math.round(v * f) / f; };
const rand = (a, b) => a + Math.random() * (b - a);

function defaultSetpoint(kind, min, max) {
  const span = max - min;
  switch (kind) {
    case 'STATUS': case 'CONTROL': return 1;
    case 'LEVEL': return min + span * rand(0.4, 0.7);
    case 'WATERCUT': return min + span * rand(0.08, 0.22);
    case 'TURBIDITY': return min + span * rand(0.04, 0.12);
    case 'ELEC': return min + span * rand(0.45, 0.7);
    case 'CURRENT': return min + span * rand(0.35, 0.6);
    default: return min + span * rand(0.3, 0.58);
  }
}

function subInitial(kind, kc) {
  if (!kc || kc.min == null) return 0;
  switch (kind) {
    case 'PT': return kc.min + (kc.max - kc.min) * rand(0.3, 0.5);
    case 'DPT': return kc.min + (kc.max - kc.min) * rand(0.2, 0.35);
    case 'TT': return kc.min + (kc.max - kc.min) * rand(0.35, 0.5);
    case 'WATERCUT': return kc.min + (kc.max - kc.min) * rand(0.08, 0.2);
    default: return kc.min + (kc.max - kc.min) * rand(0.3, 0.5);
  }
}

const UNIT_LABEL = { well: 'Well', tank: 'Tank', pump: 'Pump' };

function buildTag(facility, site, def, unitIndex) {
  const kc = KIND_CONFIG[def.kind] || KIND_CONFIG.PT;
  const min = def.min_value ?? kc.min ?? 0;
  const max = def.max_value ?? kc.max ?? 100;
  const perUnit = def.per_unit || 'none';
  const unitSuffix = perUnit !== 'none' ? `::${unitIndex}` : '';
  const id = `${facility.id}::${def.key}${unitSuffix}`;
  const unitLabel = perUnit !== 'none' ? ` · ${UNIT_LABEL[perUnit] || perUnit} ${unitIndex}` : '';
  const name = `${facility.label || facility.type} · ${def.name}${unitLabel}`;
  const state = !site.integrated ? 'NOT_INTEGRATED' : def.state === 'not_installed' ? 'NOT_INSTALLED' : 'normal';
  return {
    id,
    siteId: site.id,
    siteName: site.name,
    facilityId: facility.id,
    facilityType: facility.type,
    facilityLabel: facility.label || facility.type,
    paramKey: def.key,
    name,
    kind: def.kind,
    unit: def.unit || kc.unit || '',
    min, max,
    warnLow: def.warn_low, warnHigh: def.warn_high,
    alarmLow: def.alarm_low, alarmHigh: def.alarm_high,
    decimals: kc.decimals ?? 1,
    rateFraction: kc.rateFraction ?? 0.35,
    perUnit,
    unitIndex: perUnit !== 'none' ? unitIndex : null,
    subKinds: def.sub_kinds || [],
    state,
    value: null,
    quality: state === 'normal' ? 'GOOD' : 'NO_DATA',
    at: null,
    setpoint: null,
    sub: {},
    history: [], recent: [],
    lastChangedAt: null,
    alarmSeverity: null,
    forcePersist: false,
    fault: null,
  };
}

function initTag(tag) {
  if (tag.state !== 'normal') return;
  const kc = KIND_CONFIG[tag.kind] || KIND_CONFIG.PT;
  if (tag.kind === 'STATUS' || tag.kind === 'CONTROL') {
    tag.setpoint = 1;
    tag.value = 1;
  } else {
    tag.setpoint = defaultSetpoint(tag.kind, tag.min, tag.max);
    tag.value = round(rand(tag.min, tag.max), tag.decimals);
    // Start near setpoint for a realistic first frame.
    tag.value = round(clamp(tag.setpoint + rand(-0.02, 0.02) * (tag.max - tag.min), tag.min, tag.max), tag.decimals);
  }
  tag.sub = {};
  for (const sk of tag.subKinds) {
    const skc = KIND_CONFIG[sk] || KIND_CONFIG.PT;
    tag.sub[sk] = round(subInitial(sk, skc), skc.decimals ?? 1);
  }
  tag.at = Date.now();
  tag.lastChangedAt = tag.at;
  tag.history = [];
  tag.recent = [];
}

export async function loadTags() {
  const [{ rows: sites }, { rows: facilities }, { rows: defs }] = await Promise.all([
    query('SELECT id, name, integrated FROM sites ORDER BY sort_order, id'),
    query('SELECT id, site_id AS "siteId", type, label, well_count AS "wellCount", tank_count AS "tankCount", pump_count AS "pumpCount" FROM facilities ORDER BY id'),
    query('SELECT facility_type AS "facilityType", param_key AS key, name, kind, unit, min_value, max_value, warn_low, warn_high, alarm_low, alarm_high, per_unit, state, sub_kinds FROM parameter_defs ORDER BY facility_type, sort_order'),
  ]);
  const siteById = new Map(sites.map((s) => [s.id, s]));
  const defsByType = new Map();
  for (const d of defs) {
    if (!defsByType.has(d.facilityType)) defsByType.set(d.facilityType, []);
    defsByType.get(d.facilityType).push(d);
  }
  tags.clear();
  for (const facility of facilities) {
    const site = siteById.get(facility.siteId);
    if (!site) continue;
    for (const def of defsByType.get(facility.type) || []) {
      const perUnit = def.per_unit || 'none';
      const count = perUnit === 'well' ? facility.wellCount : perUnit === 'tank' ? facility.tankCount : perUnit === 'pump' ? facility.pumpCount : 1;
      for (let i = 1; i <= Math.max(count, 1); i++) {
        const tag = buildTag(facility, site, def, i);
        initTag(tag);
        tags.set(tag.id, tag);
      }
    }
  }
  tagList = [...tags.values()];
  return tagList;
}

function stepTag(tag, now) {
  if (tag.state !== 'normal') return;
  if (tag.episode) {
    if (now >= tag.episode.until) {
      tag.episode = null;
      tag.value = round(clamp(tag.setpoint ?? tag.value, tag.min, tag.max), tag.decimals);
      tag.at = now;
      tag.quality = 'GOOD';
      tag.forcePersist = true;
    } else {
      tag.value = tag.episode.value;
      tag.quality = 'GOOD';
      tag.at = now;
      pushHistory(tag);
      return;
    }
  }
  if (tag.fault) {
    if (now >= tag.fault.until) {
      const was = tag.fault.type;
      tag.fault = null;
      if (was === 'spike') {
        tag.value = round(clamp(tag.setpoint, tag.min, tag.max), tag.decimals);
        tag.at = now;
      }
      if (was === 'trip') {
        for (const other of tagList) {
          if (other.facilityId === tag.facilityId && other.state === 'normal' && other.kind === 'STATUS') {
            other.value = 1;
            other.at = now;
          }
        }
      }
    } else {
      const type = tag.fault.type;
      if (type === 'stuck') { pushHistory(tag); return; }
      if (type === 'dropout') { tag.quality = 'BAD'; return; }
      if (type === 'spike') {
        tag.value = round(tag.fault.spikeValue ?? clamp(tag.setpoint * 1.8, tag.min, tag.max), tag.decimals);
        tag.quality = 'GOOD';
        tag.at = now;
        return;
      }
      if (type === 'trip') { tag.at = now; return; }
    }
  }
  tag.quality = 'GOOD';
  if (tag.kind === 'STATUS') {
    const chance = tag.value ? 0.0006 : 0.02;
    if (Math.random() < chance) {
      tag.value = tag.value ? 0 : 1;
      tag.lastChangedAt = now;
    }
    tag.at = now;
    return;
  }
  if (tag.kind === 'CONTROL') {
    tag.at = now;
    return;
  }
  const span = tag.max - tag.min;
  const noise = span * 0.008;
  const pull = (tag.setpoint - tag.value) * 0.06;
  tag.value = round(clamp(tag.value + pull + rand(-noise, noise), tag.min, tag.max), tag.decimals);
  if (Math.abs(tag.value - (tag.lastChangedAt ? tag.value : 0)) > 0) tag.lastChangedAt = now;
  tag.at = now;
  for (const sk of tag.subKinds) {
    const skc = KIND_CONFIG[sk] || KIND_CONFIG.PT;
    const sspan = skc.max - skc.min;
    const base = tag.sub[sk] ?? subInitial(sk, skc);
    tag.sub[sk] = round(clamp(base + (subInitial(sk, skc) - base) * 0.02 + rand(-sspan * 0.01, sspan * 0.01), skc.min, skc.max), skc.decimals ?? 1);
  }
  pushHistory(tag);
}

function pushHistory(tag) {
  tag.history.push(tag.value);
  if (tag.history.length > 60) tag.history.shift();
  if (tag.at) {
    tag.recent.push({ at: tag.at, value: tag.value });
    if (tag.recent.length > 180) tag.recent.shift();
  }
}

function flushPending() {
  if (flushing || !pending.size) return;
  const rows = [...pending.values()];
  pending.clear();
  flushing = true;
  const ids = rows.map((r) => r.id), vals = rows.map((r) => r.value), quals = rows.map((r) => r.quality), ats = rows.map((r) => new Date(r.at));
  query(
    `INSERT INTO readings (tag_id, value, quality, at)
     SELECT * FROM unnest($1::text[], $2::float8[], $3::text[], $4::timestamptz[])`,
    [ids, vals, quals, ats]
  ).catch((e) => console.error('readings flush failed:', e.message)).finally(() => { flushing = false; });
}

export function episodeTarget(tag, severity) {
  if (!tag || tag.state !== 'normal' || tag.value == null || tag.kind === 'STATUS' || tag.kind === 'CONTROL') return null;
  const { min, max, warnLow, warnHigh, alarmLow, alarmHigh, decimals = 1 } = tag;
  if (severity === 'WARNING') {
    const candidates = [];
    const step = 10 ** -decimals;
    if (warnHigh != null) {
      const threshold = Number(warnHigh);
      const rounded = round(threshold, decimals);
      const v = rounded >= threshold ? rounded : round(rounded + step, decimals);
      if (Number.isFinite(v)
        && (alarmHigh == null || v < alarmHigh)
        && (max == null || v <= max)
        && (min == null || v >= min)
        && (alarmLow == null || v > alarmLow)) candidates.push(v);
    }
    if (warnLow != null) {
      const threshold = Number(warnLow);
      const rounded = round(threshold, decimals);
      const v = rounded <= threshold ? rounded : round(rounded - step, decimals);
      if (Number.isFinite(v)
        && (alarmLow == null || v > alarmLow)
        && (min == null || v >= min)
        && (max == null || v <= max)
        && (alarmHigh == null || v < alarmHigh)) candidates.push(v);
    }
    if (!candidates.length) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
  if (severity === 'CRITICAL') {
    const candidates = [];
    const step = 10 ** -decimals;
    if (alarmHigh != null) {
      const v = Number(alarmHigh);
      if (Number.isFinite(v)) {
        const rounded = round(v, decimals);
        candidates.push(rounded >= v ? rounded : round(rounded + step, decimals));
      }
    }
    if (alarmLow != null) {
      const v = Number(alarmLow);
      if (Number.isFinite(v)) {
        const rounded = round(v, decimals);
        candidates.push(rounded <= v ? rounded : round(rounded - step, decimals));
      }
    }
    if (!candidates.length) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
  return null;
}

function spawnEpisode(severity, now) {
  const eligible = tagList.filter((t) => t.state === 'normal' && !t.fault && !t.episode && t.kind !== 'STATUS' && t.kind !== 'CONTROL');
  if (!eligible.length) return false;
  const start = Math.floor(Math.random() * eligible.length);
  for (let i = 0; i < eligible.length; i++) {
    const tag = eligible[(start + i) % eligible.length];
    const value = episodeTarget(tag, severity);
    if (value == null) continue;
    tag.episode = { severity, value, until: now + EPISODE_MIN_MS + Math.random() * (EPISODE_MAX_MS - EPISODE_MIN_MS) };
    tag.value = value;
    tag.at = now;
    tag.quality = 'GOOD';
    tag.forcePersist = true;
    return true;
  }
  return false;
}

function scheduleEpisodes(now) {
  if (nextWarningAt == null) nextWarningAt = now + FIRST_WARNING_MS;
  if (nextCriticalAt == null) nextCriticalAt = now + FIRST_CRITICAL_MS;
  if (now >= nextWarningAt) {
    const ok = spawnEpisode('WARNING', now);
    nextWarningAt = ok ? now + WARNING_MIN_MS + Math.random() * (WARNING_MAX_MS - WARNING_MIN_MS) : now + 10000;
  }
  if (now >= nextCriticalAt) {
    const ok = spawnEpisode('CRITICAL', now);
    nextCriticalAt = ok ? now + CRITICAL_MIN_MS + Math.random() * (CRITICAL_MAX_MS - CRITICAL_MIN_MS) : now + 30000;
  }
}

export function tick(now = Date.now()) {
  if (paused) return;
  scheduleEpisodes(now);
  for (const tag of tagList) stepTag(tag, now);
  for (const tag of tagList) {
    if (tag.state !== 'normal') continue;
    if (tag.forcePersist || now - (tag.lastPersist || 0) >= PERSIST_MS) {
      if (tag.value != null) pending.set(tag.id, { id: tag.id, value: tag.value, quality: tag.quality, at: tag.at });
      tag.lastPersist = now;
      tag.forcePersist = false;
    }
  }
  bus.emit('tick', { tags: tagList, now });
  flushPending();
  if (now - lastFlush >= 2000) {
    lastFlush = now;
    bus.emit('tags', { at: now, tags: tagList.filter((t) => t.state === 'normal').map(publicTag) });
  }
}

export function publicTag(t) {
  return {
    id: t.id, siteId: t.siteId, siteName: t.siteName, facilityId: t.facilityId, facilityType: t.facilityType,
    facilityLabel: t.facilityLabel, paramKey: t.paramKey, name: t.name, kind: t.kind, unit: t.unit,
    value: t.value, quality: t.quality, state: t.state, at: t.at, sub: t.sub,
    min: t.min, max: t.max, warnLow: t.warnLow, warnHigh: t.warnHigh, alarmLow: t.alarmLow, alarmHigh: t.alarmHigh,
    decimals: t.decimals, perUnit: t.perUnit, unitIndex: t.unitIndex, subKinds: t.subKinds,
    alarmSeverity: t.alarmSeverity, fault: t.fault?.type || null, manualAlarms: t.manualAlarms || [],
    trend: t.history.slice(-24).map((v) => ({ value: v })),
  };
}

export function getTag(id) { return tags.get(id); }
export function getRecent(id) { return tags.get(id)?.recent || []; }
export function getTags() { return tagList; }
export function getLatest({ site, facility } = {}) {
  let list = tagList;
  if (site) list = list.filter((t) => t.siteId === site || t.siteName === site);
  if (facility) {
    const f = String(facility).toUpperCase();
    const byType = list.some((t) => t.facilityType === f);
    list = list.filter((t) => byType ? t.facilityType === f : t.facilityId === facility);
  }
  return list.map(publicTag);
}
export function getSiteFilterOptions() {
  const sites = new Map();
  for (const t of tagList) if (!sites.has(t.siteId)) sites.set(t.siteId, { id: t.siteId, name: t.siteName });
  return [...sites.values()];
}

export function injectFault(tagId, fault) {
  const tag = tags.get(tagId);
  if (!tag) return null;
  if (!['spike', 'stuck', 'dropout', 'trip'].includes(fault)) return null;
  if (tag.state !== 'normal') return null;
  const now = Date.now();
  if (fault === 'trip') {
    const until = now + FAULT_MS;
    for (const other of tagList) {
      if (other.facilityId === tag.facilityId && other.state === 'normal' && (other.kind === 'STATUS' || other.id === tag.id)) {
        other.value = 0;
        other.at = now;
        other.fault = { type: 'trip', until };
        other.forcePersist = true;
      }
    }
    tag.fault = { type: 'trip', until };
    tag.forcePersist = true;
    return { tagId, fault, until };
  }
  const spikeValue = fault === 'spike' ? clamp(Math.max(tag.setpoint * 1.8, tag.max * 0.96), tag.min, tag.max) : undefined;
  tag.fault = { type: fault, until: now + FAULT_MS, spikeValue };
  if (fault === 'dropout') { tag.quality = 'BAD'; }
  if (fault === 'spike') { tag.value = round(spikeValue, tag.decimals); tag.at = now; }
  tag.forcePersist = true;
  return { tagId, fault, until: tag.fault.until };
}

export function clearFault(tagId) {
  const tag = tags.get(tagId);
  if (tag) { tag.fault = null; tag.quality = tag.state === 'normal' ? 'GOOD' : 'NO_DATA'; }
}

export function pauseSim() { paused = true; return status(); }
export function resumeSim() { paused = false; return status(); }
export function setSpeed(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return null;
  speed = clamp(v, 0.25, 10);
  restartTimer();
  return status();
}
export function isPaused() { return paused; }
export function getSpeed() { return speed; }
export function status() {
  return { started, paused, speed, tags: tagList.length, liveTags: tagList.filter((t) => t.state === 'normal').length, intervalMs: Math.round(TICK_MS / speed) };
}
export function persistNow(tag) {
  if (tag) tag.forcePersist = true;
}

function restartTimer() {
  if (timer) clearInterval(timer);
  timer = setInterval(() => tick(), Math.max(200, TICK_MS / speed));
}

export async function pruneOldReadings() {
  try {
    const { rowCount } = await query("DELETE FROM readings WHERE at < now() - interval '3 days'");
    if (rowCount) console.log(`Pruned ${rowCount} readings older than 3 days`);
  } catch (e) { console.error('prune failed:', e.message); }
}

export async function startSimulator() {
  if (started) return status();
  await loadTags();
  nextWarningAt = null;
  nextCriticalAt = null;
  started = true;
  const ready = tagList.length;
  restartTimer();
  if (!pruneTimer) {
    pruneOldReadings();
    pruneTimer = setInterval(pruneOldReadings, PRUNE_MS);
    if (pruneTimer.unref) pruneTimer.unref();
  }
  if (timer.unref) timer.unref();
  console.log(`Monitoring simulator started: ${ready} tags (${tagList.filter((t) => t.state === 'normal').length} live), tick ${TICK_MS} ms`);
  return status();
}

export function stopSimulator() {
  if (timer) clearInterval(timer);
  if (pruneTimer) clearInterval(pruneTimer);
  timer = null; pruneTimer = null; started = false;
}

export const SIM_CONFIG = { TICK_MS, PERSIST_MS, STALE_MS, FAULT_MS };
