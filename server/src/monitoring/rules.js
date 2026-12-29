// Pure rule evaluation for the monitoring anomaly engine. No DB or timer dependencies,
// so every rule is easy to unit-test with node:test.
export const RULES = ['high', 'low', 'rate_of_change', 'flatline', 'stale', 'out_of_range', 'status_mismatch', 'command_failed'];
export const FLATLINE_COUNT = 5;

const fmt = (v, d = 1) => (v == null ? '—' : Number(v).toFixed(d).replace(/\.0+$/, ''));

function result(rule, severity, tag, message) {
  return { rule, severity, message, value: tag.value };
}

// Threshold, out-of-range, rate-of-change and flatline rules for one tag.
export function evaluateTag(tag) {
  if (!tag || tag.state !== 'normal' || tag.value == null) return [];
  if (tag.kind === 'STATUS' || tag.kind === 'CONTROL') return [];
  const out = [];
  const v = tag.value, u = tag.unit ? ` ${tag.unit}` : '';
  const { min, max, warnLow, warnHigh, alarmLow, alarmHigh } = tag;

  if (alarmLow != null && v <= alarmLow) out.push(result('low', 'CRITICAL', tag, `${tag.name}: low critical (${fmt(v, tag.decimals)}${u})`));
  else if (warnLow != null && v <= warnLow) out.push(result('low', 'WARNING', tag, `${tag.name}: low warning (${fmt(v, tag.decimals)}${u})`));

  if (alarmHigh != null && v >= alarmHigh) out.push(result('high', 'CRITICAL', tag, `${tag.name}: high critical (${fmt(v, tag.decimals)}${u})`));
  else if (warnHigh != null && v >= warnHigh) out.push(result('high', 'WARNING', tag, `${tag.name}: high warning (${fmt(v, tag.decimals)}${u})`));

  if ((min != null && v < min) || (max != null && v > max)) {
    out.push(result('out_of_range', 'CRITICAL', tag, `${tag.name}: value ${fmt(v, tag.decimals)} outside sensor range ${fmt(min)}–${fmt(max)}`));
  }

  const hist = tag.history || [];
  const prev = hist.length >= 2 ? hist[hist.length - 2] : null;
  const span = (max != null && min != null) ? max - min : 0;
  if (prev != null && span > 0 && Math.abs(v - prev) >= span * (tag.rateFraction ?? 0.35)) {
    out.push(result('rate_of_change', 'WARNING', tag, `${tag.name}: sudden change ${fmt(prev, tag.decimals)} → ${fmt(v, tag.decimals)}${u}`));
  }

  if (hist.length >= FLATLINE_COUNT) {
    const tail = hist.slice(-FLATLINE_COUNT);
    if (tail.every((x) => x === tail[0])) {
      out.push(result('flatline', 'WARNING', tag, `${tag.name}: flatlined at ${fmt(v, tag.decimals)} for ${FLATLINE_COUNT} readings`));
    }
  }
  return out;
}

export function evaluateStale(tag, now, staleMs = 15000) {
  if (!tag || tag.state !== 'normal' || !tag.at) return [];
  if (now - tag.at > staleMs) {
    return [result('stale', 'WARNING', tag, `${tag.name}: no update for ${Math.round((now - tag.at) / 1000)} s`)];
  }
  return [];
}

// Status mismatch: key equipment (compressor, gas turbine, motor, all pumps) OFF while its flow/current is still high.
const MISMATCH_STATUS_KEYS = new Set(['compressor_status', 'gas_turbine_status', 'motor_running_status', 'pump_status']);

export function evaluateMismatch(tags) {
  const out = [];
  const byFacility = new Map();
  for (const t of tags) {
    if (!t || t.state !== 'normal') continue;
    if (!byFacility.has(t.facilityId)) byFacility.set(t.facilityId, []);
    byFacility.get(t.facilityId).push(t);
  }
  for (const list of byFacility.values()) {
    const statusGroups = new Map();
    for (const t of list) {
      if (t.kind === 'STATUS' && MISMATCH_STATUS_KEYS.has(t.paramKey)) {
        if (!statusGroups.has(t.paramKey)) statusGroups.set(t.paramKey, []);
        statusGroups.get(t.paramKey).push(t);
      }
    }
    for (const [key, group] of statusGroups) {
      if (!group.length || group.some((t) => t.value !== 0)) continue; // still running
      const flows = list.filter((t) => t.kind === 'FLOW' && t.value != null && t.value > (t.max ?? 0) * 0.05);
      if (flows.length) {
        for (const f of flows) {
          out.push({
            tagId: f.id, rule: 'status_mismatch', severity: 'WARNING', group: key,
            message: `${f.name}: flow ${fmt(f.value, f.decimals)} ${f.unit} while ${key.replace(/_/g, ' ')} is OFF`,
            value: f.value, tag: f,
          });
        }
      } else if (key === 'motor_running_status') {
        const currents = list.filter((t) => t.kind === 'CURRENT' && t.value != null && t.value > (t.max ?? 0) * 0.05);
        for (const c of currents) {
          out.push({
            tagId: c.id, rule: 'status_mismatch', severity: 'WARNING', group: key,
            message: `${c.name}: current ${fmt(c.value, c.decimals)} ${c.unit} while motor is OFF`,
            value: c.value, tag: c,
          });
        }
      }
    }
  }
  return out;
}

export function evaluateAll(tags, now, staleMs = 15000) {
  const out = [];
  for (const t of tags) {
    if (t.state !== 'normal') continue;
    for (const a of evaluateTag(t)) out.push({ tagId: t.id, tag: t, ...a });
    for (const a of evaluateStale(t, now, staleMs)) out.push({ tagId: t.id, tag: t, ...a });
  }
  for (const m of evaluateMismatch(tags)) out.push(m);
  return out;
}
