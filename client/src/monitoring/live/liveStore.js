import { api } from '../../api.js';

const HISTORY_LIMIT = 60;
const STALE_MS = 15000;
const FLUSH_MS = 1000;

const tags = new Map();
const pending = new Map();
const histories = new Map();
const aliveAt = new Map();
const staticById = new Map();
const tagSubs = new Map();
const catalogSubs = new Set();
const metaSubs = new Set();
const eventSubs = new Set();

let catalogSnapshot = [];
let catalogDirty = false;
let metaSnapshot = { status: 'connecting', updatedAt: 0, lastMessageAt: 0, hidden: false, stats: null };

let started = false;
let es = null;
let retryTimer = null;
let flushTimer = null;
let resyncInFlight = null;
let updatedAt = 0;
let lastMessageAt = 0;
let pendingMetaDirty = false;

const toMs = (x, fallback = Date.now()) => {
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  if (x) { const n = new Date(x).getTime(); if (Number.isFinite(n)) return n; }
  return fallback;
};
const signature = (t) => JSON.stringify([t.value, t.quality, t.state, t.alarmSeverity, t.fault, t.sub, t.manualAlarms]);
const staticFields = (t) => ({
  id: t.id, siteId: t.siteId, siteName: t.siteName, facilityId: t.facilityId, facilityType: t.facilityType,
  facilityLabel: t.facilityLabel, paramKey: t.paramKey, name: t.name, kind: t.kind, unit: t.unit,
  min: t.min, max: t.max, warnLow: t.warnLow, warnHigh: t.warnHigh, alarmLow: t.alarmLow, alarmHigh: t.alarmHigh,
  decimals: t.decimals, perUnit: t.perUnit, unitIndex: t.unitIndex, subKinds: t.subKinds || [], state: t.state,
});

function addStatic(tag) {
  if (!tag?.id) return;
  const prev = staticById.get(tag.id);
  const next = staticFields(tag);
  if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
    staticById.set(tag.id, next);
    catalogDirty = true;
  }
}

function emitMeta(patch) {
  const next = { ...metaSnapshot, ...patch };
  const changed = Object.keys(patch).some((k) => next[k] !== metaSnapshot[k]);
  if (!changed) return;
  metaSnapshot = next;
  for (const cb of [...metaSubs]) cb();
}

function appendHistory(tag, at, full) {
  let hist = histories.get(tag.id);
  if (!hist) {
    hist = [];
    if (Array.isArray(tag.trend)) {
      for (const p of tag.trend) {
        const v = Number(p?.value ?? p);
        if (Number.isFinite(v)) hist.push({ value: v, at: null });
      }
    }
    histories.set(tag.id, hist);
  }
  if (tag.state !== 'normal') return hist;
  const v = Number(tag.value);
  if (tag.value == null || !Number.isFinite(v)) return hist;
  const last = hist[hist.length - 1];
  if (!last || last.value !== v) {
    hist.push({ value: v, at });
    if (hist.length > HISTORY_LIMIT) hist.splice(0, hist.length - HISTORY_LIMIT);
  } else if (full && last.at == null) {
    last.at = at;
  }
  return hist;
}

function staleInfo(tag, base, now) {
  if (tag.state !== 'normal') return { stale: false, staleAge: null };
  const stale = tag.quality === 'BAD' || (base > 0 && now - base > STALE_MS);
  return { stale, staleAge: stale && base > 0 ? Math.max(0, Math.round((now - base) / 1000)) : null };
}

function notifyTag(id) {
  const set = tagSubs.get(id);
  if (!set) return;
  for (const cb of [...set]) cb();
}

function processTag(tag, at, full, now) {
  if (!tag?.id) return false;
  const prev = tags.get(tag.id);
  const sig = signature(tag);
  const hist = appendHistory(tag, at, full);
  if (prev && signature(prev) === sig) {
    // Keep the committed object stable when only liveness/history advanced.
    return false;
  }
  const base = aliveAt.get(tag.id) ?? toMs(tag.at, at);
  const next = {
    ...tag,
    history: hist.slice(),
    trend: hist.slice(-24).map((p) => ({ value: p.value })),
    seenAt: base,
    ...staleInfo(tag, base, now),
  };
  tags.set(tag.id, next);
  notifyTag(tag.id);
  return true;
}

function addIncoming(tag, at, full) {
  addStatic(tag);
  const ms = full ? toMs(tag.at, at) : at;
  if (tag.state === 'normal') aliveAt.set(tag.id, ms);
  else aliveAt.delete(tag.id);
  pending.set(tag.id, { tag, at: ms, full });
}

function computeStats() {
  let tagsLive = 0, stale = 0, activeAlarms = 0, critical = 0, warning = 0, notes = 0;
  const facilityAlarms = {};
  const siteAlarms = {};
  const bump = (obj, key, sev) => {
    const cur = obj[key] || (obj[key] = { total: 0, critical: 0, warning: 0, note: 0 });
    cur.total++;
    if (sev === 'CRITICAL') cur.critical++;
    else if (sev === 'NOTE') cur.note++;
    else cur.warning++;
  };
  const countAlarm = (tag, sev) => {
    activeAlarms++;
    if (sev === 'CRITICAL') critical++;
    else if (sev === 'NOTE') notes++;
    else warning++;
    bump(facilityAlarms, `${tag.siteId}|${tag.facilityType}`, sev);
    bump(siteAlarms, tag.siteId, sev);
  };
  for (const tag of tags.values()) {
    if (tag.state === 'normal') {
      tagsLive++;
      if (tag.stale) stale++;
    }
    if (tag.alarmSeverity) countAlarm(tag, tag.alarmSeverity);
    for (const manual of tag.manualAlarms || []) {
      if (manual.state === 'ACTIVE' || manual.state === 'ACKNOWLEDGED') countAlarm(tag, manual.severity);
    }
  }
  return { tagsLive, stale, activeAlarms, critical, warning, notes, facilityAlarms, siteAlarms };
}

function flush() {
  if (typeof document !== 'undefined' && document.hidden) return;
  const now = Date.now();
  let changed = false;
  if (pending.size) {
    const entries = [...pending.entries()];
    pending.clear();
    for (const [id, item] of entries) {
      if (processTag(item.tag, item.at, item.full, now)) changed = true;
    }
  }
  // Refresh stale flags only where the state/age actually changed.
  for (const [id, tag] of [...tags]) {
    if (tag.state !== 'normal') continue;
    const base = aliveAt.get(id) || 0;
    const info = staleInfo(tag, base, now);
    if (info.stale !== !!tag.stale || (info.stale && info.staleAge !== tag.staleAge)) {
      const next = { ...tag, ...info };
      tags.set(id, next);
      notifyTag(id);
      changed = true;
    }
  }
  if (catalogDirty) {
    catalogDirty = false;
    catalogSnapshot = [...staticById.values()];
    for (const cb of [...catalogSubs]) cb();
  }
  if (pendingMetaDirty) {
    pendingMetaDirty = false;
    const stats = changed ? computeStats() : metaSnapshot.stats;
    emitMeta({ updatedAt, lastMessageAt, stats });
  }
}

function resync() {
  if (resyncInFlight) return resyncInFlight;
  resyncInFlight = api('/monitoring/latest')
    .then((list) => {
      if (!Array.isArray(list)) return;
      const at = Date.now();
      for (const tag of list) addIncoming(tag, at, true);
      pendingMetaDirty = true;
      flush();
    })
    .catch(() => {})
    .finally(() => { resyncInFlight = null; });
  return resyncInFlight;
}

function handleTags(ev) {
  const at = Number(ev.at) || Date.now();
  updatedAt = at;
  const full = !!ev.full;
  for (const tag of ev.tags || []) addIncoming(tag, at, full);
  if (!full && Array.isArray(ev.alive)) {
    for (const id of ev.alive) aliveAt.set(id, at);
  }
  pendingMetaDirty = true;
}

function connect() {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
  try {
    es = new EventSource('/api/monitoring/stream');
  } catch {
    scheduleRetry();
    return;
  }
  es.onopen = () => emitMeta({ status: 'live' });
  es.onmessage = (e) => {
    let ev;
    try { ev = JSON.parse(e.data); } catch { return; }
    if (!ev || typeof ev !== 'object') return;
    if (ev.type === 'tags') handleTags(ev);
    else lastMessageAt = Date.now();
    for (const cb of [...eventSubs]) {
      try { cb(ev); } catch { /* listener errors must not break the stream */ }
    }
  };
  es.onerror = () => {
    emitMeta({ status: 'reconnecting' });
    try { es?.close(); } catch { /* ignore */ }
    es = null;
    scheduleRetry();
  };
}

function scheduleRetry() {
  if (retryTimer || !started) return;
  retryTimer = setTimeout(() => { retryTimer = null; if (started) connect(); }, 2500);
}

function onVisibility() {
  const hidden = !!document.hidden;
  emitMeta({ hidden });
  if (!hidden) {
    flush();
    resync();
  }
}

export function ensureLiveConnection() {
  if (started || typeof window === 'undefined') return;
  started = true;
  flushTimer = setInterval(flush, FLUSH_MS);
  document.addEventListener('visibilitychange', onVisibility);
  connect();
  resync();
}

export function subscribeTag(id, cb) {
  ensureLiveConnection();
  let set = tagSubs.get(id);
  if (!set) { set = new Set(); tagSubs.set(id, set); }
  set.add(cb);
  return () => {
    set.delete(cb);
    if (!set.size) tagSubs.delete(id);
  };
}
export function getTagSnapshot(id) { return tags.get(id); }

export function subscribeCatalog(cb) {
  ensureLiveConnection();
  catalogSubs.add(cb);
  return () => catalogSubs.delete(cb);
}
export function getCatalogSnapshot() { return catalogSnapshot; }

export function subscribeMeta(cb) {
  ensureLiveConnection();
  metaSubs.add(cb);
  return () => metaSubs.delete(cb);
}
export function getMetaSnapshot() { return metaSnapshot; }

export function subscribeEvents(cb) {
  ensureLiveConnection();
  eventSubs.add(cb);
  return () => eventSubs.delete(cb);
}

export const liveStore = {
  subscribeTag, getTagSnapshot, subscribeCatalog, getCatalogSnapshot,
  subscribeMeta, getMetaSnapshot, subscribeEvents, ensureLiveConnection,
  resync,
};
