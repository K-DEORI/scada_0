import test from 'node:test';
import assert from 'node:assert/strict';
import { episodeTarget } from '../src/monitoring/simulator.js';

const tag = (over = {}) => ({
  state: 'normal', kind: 'PT', min: 0, max: 100,
  warnLow: 10, warnHigh: 75, alarmLow: 3, alarmHigh: 90, decimals: 1, value: 40, ...over,
});

test('episodeTarget picks warning-band values without entering critical bands', () => {
  const high = tag({ warnLow: null, alarmLow: null });
  for (let i = 0; i < 25; i++) {
    const v = episodeTarget(high, 'WARNING');
    assert.ok(v != null);
    assert.ok(v >= 75 && v < 90, `high warning target ${v} should be in [75, 90)`);
  }
  const low = tag({ warnHigh: null, alarmHigh: null });
  for (let i = 0; i < 25; i++) {
    const v = episodeTarget(low, 'WARNING');
    assert.ok(v != null);
    assert.ok(v > 3 && v <= 10, `low warning target ${v} should be in (3, 10]`);
  }
});

test('episodeTarget picks critical values beyond alarm thresholds', () => {
  const high = tag({ warnLow: null, alarmLow: null });
  for (let i = 0; i < 25; i++) {
    const v = episodeTarget(high, 'CRITICAL');
    assert.ok(v != null && v >= 90, `high critical target ${v} should be >= 90`);
  }
  const low = tag({ warnHigh: null, alarmHigh: null });
  for (let i = 0; i < 25; i++) {
    const v = episodeTarget(low, 'CRITICAL');
    assert.ok(v != null && v <= 3, `low critical target ${v} should be <= 3`);
  }
});

test('episodeTarget rounds thresholds onto the tag decimal grid', () => {
  const high = tag({ warnLow: null, alarmLow: null, warnHigh: 75.05, alarmHigh: 90, decimals: 1 });
  const v = episodeTarget(high, 'WARNING');
  assert.equal(v, 75.1);
});

test('episodeTarget skips ineligible tags and unsupported severities', () => {
  assert.equal(episodeTarget(tag({ state: 'NOT_INSTALLED' }), 'WARNING'), null);
  assert.equal(episodeTarget(tag({ kind: 'STATUS' }), 'WARNING'), null);
  assert.equal(episodeTarget(tag({ kind: 'CONTROL' }), 'CRITICAL'), null);
  assert.equal(episodeTarget(tag({ warnLow: null, warnHigh: null, alarmLow: null, alarmHigh: null }), 'WARNING'), null);
  assert.equal(episodeTarget(tag(), 'INFO'), null);
});
