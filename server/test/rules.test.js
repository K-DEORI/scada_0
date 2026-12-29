import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTag, evaluateStale, evaluateMismatch } from '../src/monitoring/rules.js';

const base = (over = {}) => ({
  id: 'T1', name: 'Test tag', state: 'normal', kind: 'PT', unit: 'barg', decimals: 1,
  value: 40, min: 0, max: 100, warnLow: 10, warnHigh: 75, alarmLow: 3, alarmHigh: 90,
  rateFraction: 0.35, history: [40], ...over,
});
const rules = (tag) => evaluateTag(tag).map((a) => `${a.rule}:${a.severity}`);

test('high threshold warning and critical', () => {
  assert.deepEqual(rules(base({ value: 80, history: [79, 80] })), ['high:WARNING']);
  assert.deepEqual(rules(base({ value: 95, history: [94, 95] })), ['high:CRITICAL']);
});

test('low threshold warning and critical', () => {
  assert.deepEqual(rules(base({ value: 8, history: [8.5, 8] })), ['low:WARNING']);
  assert.deepEqual(rules(base({ value: 2, history: [2.5, 2] })), ['low:CRITICAL']);
});

test('rate of change spike', () => {
  const flow = base({ kind: 'FLOW', unit: 'm³/d', value: 3000, history: [500, 3000], warnHigh: 4500, alarmHigh: 4800, warnLow: 100, alarmLow: 20, max: 5000 });
  assert.deepEqual(rules(flow), ['rate_of_change:WARNING']);
});

test('flatline when five identical readings', () => {
  assert.deepEqual(rules(base({ value: 40, history: [40, 40, 40, 40, 40] })), ['flatline:WARNING']);
  assert.deepEqual(rules(base({ value: 40, history: [41, 40, 40, 40, 40] })), []);
});

test('stale when tag has not updated within the limit', () => {
  const now = 1_000_000;
  const tag = base({ at: now - 16000 });
  assert.deepEqual(evaluateStale(tag, now, 15000).map((a) => a.rule), ['stale']);
  assert.deepEqual(evaluateStale({ ...tag, at: now - 5000 }, now, 15000), []);
});

test('out of range', () => {
  assert.deepEqual(rules(base({ value: -5, history: [-5] })).includes('out_of_range:CRITICAL'), true);
  assert.deepEqual(rules(base({ value: 120, history: [120] })).includes('out_of_range:CRITICAL'), true);
});

test('status mismatch: compressor OFF with inlet flow high', () => {
  const tags = [
    base({ id: 'GCP::compressor_status', facilityId: 'S01-GCP', kind: 'STATUS', paramKey: 'compressor_status', value: 0, history: [0] }),
    base({ id: 'GCP::inlet_gas_flow_meter', facilityId: 'S01-GCP', kind: 'FLOW', paramKey: 'inlet_gas_flow_meter', value: 2500, unit: 'm³/d', history: [2500] }),
  ];
  const out = evaluateMismatch(tags);
  assert.equal(out.length, 1);
  assert.equal(out[0].rule, 'status_mismatch');
  assert.equal(out[0].tagId, 'GCP::inlet_gas_flow_meter');
  // compressor running -> no mismatch
  assert.deepEqual(evaluateMismatch([{ ...tags[0], value: 1 }, tags[1]]), []);
});

test('status mismatch: pump OFF with flow above zero', () => {
  const tags = [
    base({ id: 'GGS::pump_status::1', facilityId: 'S01-GGS', kind: 'STATUS', paramKey: 'pump_status', value: 0, history: [0] }),
    base({ id: 'GGS::pump_status::2', facilityId: 'S01-GGS', kind: 'STATUS', paramKey: 'pump_status', value: 0, history: [0] }),
    base({ id: 'GGS::crude_oil_dispatch_meter', facilityId: 'S01-GGS', kind: 'FLOW', paramKey: 'crude_oil_dispatch_meter', value: 2500, unit: 'm³/d', history: [2500] }),
  ];
  assert.equal(evaluateMismatch(tags).length, 1);
  // one pump still running -> no mismatch
  assert.deepEqual(evaluateMismatch([{ ...tags[0], value: 1 }, tags[1], tags[2]]), []);
});

test('not installed and not integrated tags never raise value alarms', () => {
  assert.deepEqual(evaluateTag(base({ state: 'NOT_INSTALLED', value: 999 })), []);
  assert.deepEqual(evaluateTag(base({ state: 'NOT_INTEGRATED', value: 999 })), []);
  assert.deepEqual(evaluateStale(base({ state: 'NOT_INSTALLED', at: 1 }), 1_000_000), []);
});

test('status tags skip numeric threshold rules', () => {
  assert.deepEqual(rules(base({ kind: 'STATUS', value: 0, history: [0] })), []);
});
