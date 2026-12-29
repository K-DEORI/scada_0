import { memo } from 'react';

export const Icon = ({ name }) => <span className="material-symbols-outlined" aria-hidden="true">{name}</span>;
export const DemoBadge = () => <span className="demo-badge" title="All live monitoring values are simulated"><Icon name="science" /> DEMO DATA</span>;

export const valText = (tag, v = tag.value) => (v == null ? '—' : Number(v).toFixed(tag.decimals ?? 1));
const trim = (v, d = 0) => (v == null ? '' : Number(v).toFixed(d).replace(/\.0+$/, ''));
export const clamp01 = (x) => Math.min(1, Math.max(0, x));

const SHORT_NAMES = {
  flowing_status: (t) => `Well ${t.unitIndex || ''} flowing`.trim(),
  group_header_pressure: () => 'Group header pressure',
  bath_heater_temperature: () => 'Bath heater temp',
  heater_treater_temperature: () => 'Heater outlet temp',
  heater_treater_pressure: () => 'Heater treater pressure',
  group_gas_meter: () => 'Group gas meter',
  flare_gas_meter: () => 'Flare gas meter',
  test_gas_meter: () => 'Test gas meter',
  test_liquid_meter: () => 'Test liquid meter',
  crude_oil_dispatch_meter: () => 'Crude dispatch meter',
  internal_consumption_gas_meter: () => 'Internal gas meter',
  effluent_drain_meter: () => 'Effluent drain meter',
  gas_lift_header_pressure: () => 'Gas lift header pressure',
  gas_lift_header_temperature: () => 'Gas lift header temp',
  water_injection_header_pressure: () => 'Injection header pressure',
  continuous_gas_lift_well_flow: (t) => `Gas-lift flow ${t.unitIndex || ''}`.trim(),
  intermittent_gas_lift_well_pressure: (t) => `Gas-lift pressure ${t.unitIndex || ''}`.trim(),
  water_injection_well_flow: (t) => `Injection well ${t.unitIndex || ''}`.trim(),
  inlet_gas_flow_meter: () => 'Inlet gas flow',
  outlet_gas_flow_meter: () => 'Outlet gas flow',
  gas_turbine_status: () => 'Gas turbine',
  compressor_status: () => 'Compressor',
  condensate_tank_level: () => 'Condensate tank',
  inlet_crude_receipt_meter: () => 'Inlet crude receipt',
  outlet_crude_dispatch_meter: () => 'Outlet crude dispatch',
  inlet_effluent_meter: () => 'Inlet effluent',
  outlet_effluent_meter: () => 'Outlet effluent',
  oil_recovered: () => 'Oil recovered',
  outlet_power_meter: () => 'Outlet power meter',
  injection_header_pressure: () => 'Injection header pressure',
  injection_water_turbidity: () => 'Water turbidity',
  tubing_head_pressure: () => 'Tubing head pressure',
  after_bean_pressure: () => 'After-bean pressure',
  annulus_pressure: () => 'Annulus pressure',
  flow_arm_temperature: () => 'Flow arm temperature',
  downhole_pressure: () => 'Down-hole pressure',
  downhole_temperature: () => 'Down-hole temperature',
  downhole_flow: () => 'Down-hole flow',
  casing_head_gas_pressure: () => 'Casing head gas pressure',
  gas_flow_rate: () => 'Gas flow rate',
  water_flow_rate: () => 'Water flow rate',
  pump_motor_current: () => 'Pump motor current',
  motor_on_off: () => 'Motor on/off',
  flow_line_pressure: () => 'Flow-line pressure',
  srp_motor_current: () => 'SRP motor current',
  motor_running_status: () => 'Motor running',
};
SHORT_NAMES.tank_level = (t) => (t.unitIndex ? `Tank ${t.unitIndex} level` : 'Tank level');
SHORT_NAMES.pump_status = (t) => {
  const pump = t.unitIndex ? `${t.facilityType === 'GGS' || t.facilityType === 'CTF' || t.facilityType === 'GCS' ? 'Dispatch' : ''} pump ${t.unitIndex}` : 'Pump';
  return pump.replace(/\s+/g, ' ').trim();
};

export function shortName(tag) {
  const mapped = SHORT_NAMES[tag.paramKey];
  if (mapped) return mapped(tag);
  const prefix = `${tag.facilityLabel} · `;
  return tag.name?.startsWith(prefix) ? tag.name.slice(prefix.length) : (tag.name || tag.paramKey || tag.id);
}

export function toneOf(tag) {
  if (tag.state !== 'normal') return 'dead';
  if (tag.alarmSeverity === 'CRITICAL') return 'crit';
  if (tag.alarmSeverity === 'WARNING' || tag.stale || tag.fault || tag.quality === 'BAD' || tag.quality === 'UNCERTAIN') return 'warn';
  if (tag.alarmSeverity === 'NOTE') return 'note';
  return 'normal';
}

export function stateOfTag(tag) {
  if (tag.state !== 'normal') {
    return { label: tag.state === 'NOT_INTEGRATED' ? 'NOT INTEGRATED' : 'NOT INSTALLED', tone: 'dead' };
  }
  if (tag.alarmSeverity === 'CRITICAL') return { label: 'CRITICAL', tone: 'crit' };
  if (tag.alarmSeverity === 'WARNING') return { label: 'WARNING', tone: 'warn' };
  if (tag.stale) return { label: 'STALE', tone: 'stale' };
  if (tag.fault) return { label: String(tag.fault).toUpperCase(), tone: tag.fault === 'trip' ? 'crit' : 'warn' };
  if (tag.kind === 'STATUS' || tag.kind === 'CONTROL') {
    const on = Number(tag.value) === 1;
    return { label: on ? (tag.kind === 'STATUS' ? 'RUNNING' : 'ON') : 'OFF', tone: on ? 'normal' : 'idle' };
  }
  if (tag.quality === 'UNCERTAIN' || tag.quality === 'BAD') return { label: String(tag.quality), tone: 'warn' };
  if (tag.alarmSeverity === 'NOTE') return { label: 'NOTE', tone: 'note' };
  return { label: 'NORMAL', tone: 'normal' };
}

export function limitText(tag) {
  if (!tag || tag.kind === 'STATUS' || tag.kind === 'CONTROL') return '';
  const low = tag.warnLow ?? tag.alarmLow;
  const high = tag.warnHigh ?? tag.alarmHigh;
  const unit = tag.unit ? ` ${tag.unit}` : '';
  if (low != null && high != null) return `Limits ${trim(low, 1)} to ${trim(high, 1)}${unit}`;
  if (high != null) return `Limit ${trim(high, 1)}${unit}`;
  if (low != null) return `Low limit ${trim(low, 1)}${unit}`;
  if (tag.min != null && tag.max != null) return `Range ${trim(tag.min, 1)} to ${trim(tag.max, 1)}${unit}`;
  return '';
}

export function deltaText(tag) {
  const hist = (tag.history || []).filter((h) => Number.isFinite(Number(h?.value ?? h))).slice(-24);
  if (hist.length < 2) return '';
  const first = Number(hist[0]?.value ?? hist[0]);
  const last = Number(hist[hist.length - 1]?.value ?? hist[hist.length - 1]);
  if (!Number.isFinite(first) || !Number.isFinite(last)) return '';
  if (first === 0) return last === 0 ? 'No change in recent samples' : 'Change from zero in recent samples';
  const pct = ((last - first) / Math.abs(first)) * 100;
  const dir = pct > 0 ? 'Up' : pct < 0 ? 'Down' : 'Flat';
  const t0 = hist[0]?.at;
  const t1 = hist[hist.length - 1]?.at;
  const span = t0 && t1 ? Math.max(1, Math.round((t1 - t0) / 1000)) : null;
  const when = span == null ? 'recently' : span >= 60 ? `in ${Math.round(span / 60)} min` : `in ${span} s`;
  return `${dir} ${Math.abs(pct).toFixed(1)}% ${when}`;
}

export function StatusChip({ state }) {
  return <span className={`mchip tone-${state.tone}`}>{state.label}</span>;
}

export const Sparkline = memo(function Sparkline({ data, tone = 'normal' }) {
  const vals = (data || []).map((d) => Number(d?.value ?? d)).filter((x) => Number.isFinite(x));
  if (vals.length < 2) return <div className="spark-empty">Collecting samples…</div>;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 100},${30 - ((v - min) / span) * 26}`).join(' ');
  return (
    <svg viewBox="0 0 100 34" preserveAspectRatio="none" className={`sparkline tone-${tone}`} aria-hidden="true">
      <polyline points={pts} fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

export function Gauge({ tag }) {
  const pct = tag.value == null ? 0 : clamp01((tag.value - tag.min) / (tag.max - tag.min || 1));
  const tone = toneOf(tag);
  return (
    <div className="mgauge-wrap">
      <svg viewBox="0 0 100 100" className={`mgauge tone-${tone}`} role="img" aria-label={`${tag.name}: ${valText(tag)} ${tag.unit}`}>
        <circle cx="50" cy="50" r="38" className="mgauge-track" pathLength="100" strokeDasharray="72 100" transform="rotate(144 50 50)" />
        <circle cx="50" cy="50" r="38" className="mgauge-value" pathLength="100" strokeDasharray={`${pct * 72} 100`} transform="rotate(144 50 50)" />
        <text x="50" y="50" textAnchor="middle" className="mgauge-num">{valText(tag)}</text>
        <text x="50" y="64" textAnchor="middle" className="mgauge-unit">{tag.unit}</text>
      </svg>
    </div>
  );
}

export function TankViz({ tag }) {
  const pct = tag.value == null ? 0 : clamp01((tag.value - tag.min) / (tag.max - tag.min || 1)) * 100;
  const tone = toneOf(tag);
  const top = 10, bottom = 90, innerH = 72;
  const fillH = (pct / 100) * innerH;
  const limit = tag.warnHigh ?? tag.alarmHigh;
  const limitPct = limit == null ? null : clamp01((limit - tag.min) / (tag.max - tag.min || 1)) * 100;
  return (
    <div className="mtank">
      <svg viewBox="0 0 64 100" className={`mtank-svg tone-${tone}`} role="img" aria-label={`${tag.name}: ${valText(tag)} ${tag.unit}`}>
        <rect x="13" y={top} width="38" height={bottom - top} rx="9" className="mtank-shell" />
        <rect x="17" y={bottom - fillH} width="30" height={fillH} rx="6" className="mtank-fill" />
        {limitPct != null && <line x1="9" x2="55" y1={bottom - (limitPct / 100) * innerH} y2={bottom - (limitPct / 100) * innerH} className="mtank-limit" />}
      </svg>
      <div className="mtank-read"><b>{valText(tag)}</b><span>{tag.unit}</span></div>
    </div>
  );
}

export function Led({ tag }) {
  const on = Number(tag.value) === 1;
  const tone = toneOf(tag);
  return (
    <div className={`mled-wrap tone-${tone}`}>
      <span className={`mled ${on ? 'on' : 'off'}`} aria-hidden="true" />
      <div><b>{on ? 'ON' : 'OFF'}</b><span>{tag.kind === 'CONTROL' ? 'Control' : tag.stale ? 'No recent update' : 'Status'}</span></div>
    </div>
  );
}

export function SubReadings({ tag }) {
  if (!tag.subKinds?.length) return null;
  return (
    <div className="sub-readings">
      {tag.subKinds.map((k) => <span key={k}><b>{k}</b> {tag.sub?.[k] != null ? Number(tag.sub[k]).toFixed(1) : '—'}</span>)}
    </div>
  );
}
