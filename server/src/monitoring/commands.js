// Command ("to and fro") lifecycle for CONTROL tags. The commands table is append-only:
// every state transition (SENT, ACKED, FAILED, TIMEOUT) is a new row sharing a command_id.
import crypto from 'node:crypto';
import { query } from '../db.js';
import { bus } from './bus.js';
import { getTag, getTags, publicTag } from './simulator.js';
import { raiseCommandAlarm } from './alarms.js';

const COLS = `id, command_id AS "commandId", tag_id AS "tagId", action, state, actor, detail, at`;
const fail = (status, message) => Object.assign(new Error(message), { status });
const ACTIONS = { START: 1, STOP: 0 };
const FAIL_RATE = 0.1;
const TIMEOUT_RATE = 0.05;

async function addRow(commandId, tagId, action, state, actor, detail = '') {
  const { rows: [row] } = await query(
    `INSERT INTO commands (command_id, tag_id, action, state, actor, detail) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLS}`,
    [commandId, tagId, action, state, actor, detail]);
  return row;
}

export async function sendCommand(tagId, actionRaw, user) {
  const action = String(actionRaw || '').trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) throw fail(400, 'action must be START or STOP');
  const tag = getTag(tagId);
  if (!tag) throw fail(404, 'Tag not found');
  if (tag.kind !== 'CONTROL') throw fail(400, 'Commands are only allowed for CONTROL tags');
  if (tag.state !== 'normal') throw fail(400, 'Tag is not live');
  const commandId = crypto.randomUUID();
  const actor = user.name;
  const row = await addRow(commandId, tagId, action, 'SENT', actor, `Requested ${action}`);
  bus.emit('command', { command: row });
  const delay = 1000 + Math.floor(Math.random() * 2000); // 1-3 seconds
  setTimeout(() => {
    complete(commandId, tagId, action, actor).catch((e) => console.error('command completion failed:', e.message));
  }, delay);
  return { ...row, events: [{ state: 'SENT', at: row.at, detail: row.detail }] };
}

async function complete(commandId, tagId, action, actor) {
  const tag = getTag(tagId);
  if (!tag) return;
  const roll = Math.random();
  if (roll < FAIL_RATE) {
    const row = await addRow(commandId, tagId, action, 'FAILED', actor, 'Simulator failed to acknowledge command');
    bus.emit('command', { command: row });
    await raiseCommandAlarm(tagId, `Command ${action} FAILED on ${tag.name}`);
    return;
  }
  if (roll < FAIL_RATE + TIMEOUT_RATE) {
    setTimeout(async () => {
      try {
        const row = await addRow(commandId, tagId, action, 'TIMEOUT', actor, 'Simulator did not acknowledge in time');
        bus.emit('command', { command: row });
        const t = getTag(tagId);
        await raiseCommandAlarm(tagId, `Command ${action} TIMED OUT on ${t?.name || tagId}`);
      } catch (e) { console.error('command timeout handling failed:', e.message); }
    }, 4000);
    return;
  }
  const val = ACTIONS[action];
  const now = Date.now();
  const changed = [];
  tag.value = val;
  tag.at = now;
  tag.quality = 'GOOD';
  tag.forcePersist = true;
  changed.push(tag);
  // Flip the matching STATUS tag in the same facility (e.g. motor_running_status).
  const statusTag = getTags().find((t) => t.facilityId === tag.facilityId && t.state === 'normal' && t.kind === 'STATUS');
  if (statusTag) {
    statusTag.value = val;
    statusTag.at = now;
    statusTag.forcePersist = true;
    changed.push(statusTag);
  }
  const row = await addRow(commandId, tagId, action, 'ACKED', actor, `Simulator acknowledged ${action}`);
  bus.emit('command', { command: row });
  bus.emit('tags', { at: now, tags: changed.map(publicTag) });
}

export async function listCommands({ tagId, limit = 50 } = {}) {
  const p = [];
  let where = '';
  if (tagId) { p.push(tagId); where = 'WHERE tag_id = $1'; }
  const { rows } = await query(`SELECT ${COLS} FROM commands ${where} ORDER BY at DESC LIMIT 500`, p);
  const map = new Map();
  for (const r of rows) {
    let c = map.get(r.commandId);
    if (!c) { c = { ...r, events: [] }; map.set(r.commandId, c); }
    c.events.push({ state: r.state, at: r.at, detail: r.detail });
  }
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const out = [...map.values()].slice(0, lim);
  for (const c of out) c.events.reverse();
  return out;
}
