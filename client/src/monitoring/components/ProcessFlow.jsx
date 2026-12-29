import { useLiveTag, useLiveTags } from '../live/LiveProvider.jsx';
import { valText } from './primitives.jsx';

const SPECS = {
  GGS: {
    stages: [
      { id: 'wells', label: 'Wells flowing', key: 'flowing_status', agg: 'wells' },
      { id: 'header', label: 'Group header pressure', key: 'group_header_pressure' },
      { id: 'heater', label: 'Heater outlet temp', key: 'heater_treater_temperature' },
      { id: 'tanks', label: 'Tanks', key: 'tank_level', agg: 'tanks' },
      { id: 'pump', label: 'Dispatch pump', key: 'pump_status', agg: 'pump' },
    ],
    branch: { under: 'heater', id: 'flare', label: 'Flare gas', key: 'flare_gas_meter' },
  },
  GCP: {
    stages: [
      { id: 'inlet', label: 'Inlet gas flow', key: 'inlet_gas_flow_meter' },
      { id: 'compressor', label: 'Compressor', key: 'compressor_status', display: 'runstate' },
      { id: 'outlet', label: 'Outlet gas flow', key: 'outlet_gas_flow_meter' },
    ],
    branch: { under: 'compressor', id: 'condensate', label: 'Condensate tank', key: 'condensate_tank_level' },
  },
  GCS: {
    stages: [
      { id: 'wells', label: 'Wells flowing', key: 'flowing_status', agg: 'wells' },
      { id: 'header', label: 'Group header pressure', key: 'group_header_pressure' },
      { id: 'gas', label: 'Group gas meter', key: 'group_gas_meter' },
      { id: 'tanks', label: 'Tanks', key: 'tank_level', agg: 'tanks' },
    ],
    branch: { under: 'gas', id: 'flare', label: 'Flare gas', key: 'flare_gas_meter' },
  },
  CTF: {
    stages: [
      { id: 'inlet', label: 'Inlet crude receipt', key: 'inlet_crude_receipt_meter' },
      { id: 'tanks', label: 'Tanks', key: 'tank_level', agg: 'tanks' },
      { id: 'pump', label: 'Dispatch pump', key: 'pump_status', agg: 'pump' },
      { id: 'outlet', label: 'Outlet dispatch', key: 'outlet_crude_dispatch_meter' },
    ],
  },
  ETP: {
    stages: [
      { id: 'inlet', label: 'Inlet effluent', key: 'inlet_effluent_meter' },
      { id: 'pump', label: 'Pumps', key: 'pump_status', agg: 'pump' },
      { id: 'oil', label: 'Oil recovered', key: 'oil_recovered' },
      { id: 'outlet', label: 'Outlet effluent', key: 'outlet_effluent_meter' },
    ],
  },
  WIP: {
    stages: [
      { id: 'header', label: 'Injection header pressure', key: 'injection_header_pressure' },
      { id: 'pump', label: 'Injection pumps', key: 'pump_status', agg: 'pump' },
      { id: 'wells', label: 'Injection well flow', key: 'water_injection_well_flow', agg: 'flow' },
    ],
    branch: { under: 'header', id: 'turbidity', label: 'Water turbidity', key: 'injection_water_turbidity' },
  },
  CPP: {
    stages: [
      { id: 'turbine', label: 'Gas turbine', key: 'gas_turbine_status', display: 'runstate' },
      { id: 'inlet', label: 'Inlet gas flow', key: 'inlet_gas_flow_meter' },
      { id: 'power', label: 'Power meter', key: 'outlet_power_meter' },
    ],
  },
  WHI: {
    stages: [
      { id: 'tubing', label: 'Tubing head pressure', key: 'tubing_head_pressure' },
      { id: 'afterbean', label: 'After-bean pressure', key: 'after_bean_pressure' },
      { id: 'flowarm', label: 'Flow arm temp', key: 'flow_arm_temperature' },
      { id: 'flow', label: 'Down-hole flow', key: 'downhole_flow' },
    ],
  },
  'WHI-SRP': {
    stages: [
      { id: 'flowline', label: 'Flow-line pressure', key: 'flow_line_pressure' },
      { id: 'current', label: 'SRP motor current', key: 'srp_motor_current' },
      { id: 'motor', label: 'Motor', key: 'motor_running_status', display: 'runstate' },
    ],
  },
  'WHI-CBM': {
    stages: [
      { id: 'casing', label: 'Casing head gas pressure', key: 'casing_head_gas_pressure' },
      { id: 'gas', label: 'Gas flow rate', key: 'gas_flow_rate' },
      { id: 'water', label: 'Water flow rate', key: 'water_flow_rate' },
      { id: 'motor', label: 'Pump motor', key: 'motor_on_off' },
    ],
  },
};

function rankTone(t) {
  if (t?.state !== 'normal') return 'dead';
  if (t?.alarmSeverity === 'CRITICAL') return 'crit';
  if (t?.alarmSeverity === 'WARNING' || t?.stale || t?.fault) return 'warn';
  return 'normal';
}
function worstTone(list) {
  const live = list.filter((t) => t && t.state === 'normal');
  if (!live.length) return 'dead';
  if (live.some((t) => rankTone(t) === 'crit')) return 'crit';
  if (live.some((t) => rankTone(t) === 'warn')) return 'warn';
  return 'normal';
}

function buildNodes(tags, type) {
  const spec = SPECS[type];
  if (!spec) return { stages: [], branch: null };
  const make = (s) => {
    const list = tags.filter((t) => t.paramKey === s.key);
    if (!list.length) return null;
    if (s.agg) return { id: s.id, label: s.label, agg: s.agg, ids: list.map((t) => t.id), display: s.display };
    return { id: s.id, label: s.label, tagId: list[0].id, display: s.display };
  };
  const stages = spec.stages.map(make).filter(Boolean);
  let branch = null;
  if (spec.branch) {
    const b = make(spec.branch);
    if (b) {
      const under = stages.findIndex((s) => s.id === spec.branch.under);
      if (under >= 0) branch = { ...b, underIndex: under };
    }
  }
  if (!stages.length) {
    const fallback = tags.filter((t) => t.state === 'normal').slice(0, 4);
    return { stages: fallback.map((t) => ({ id: t.id, label: t.name.split(' · ').pop(), tagId: t.id })), branch: null };
  }
  return { stages, branch };
}

function NodeBox({ label, value, tone }) {
  return (
    <div className={`proc-node tone-${tone}`}>
      <span className="proc-node-label">{label}</span>
      <b>{value}</b>
    </div>
  );
}

function SingleNode({ node, last }) {
  const tag = useLiveTag(node.tagId);
  let value = 'Collecting…', tone = 'normal';
  if (tag) {
    const dead = tag.state !== 'normal';
    tone = dead ? 'dead' : rankTone(tag);
    if (dead) value = tag.state === 'NOT_INTEGRATED' ? 'Not integrated' : 'Not installed';
    else if (node.display === 'runstate') value = Number(tag.value) === 1 ? 'Running' : 'Stopped';
    else value = `${valText(tag)} ${tag.unit}`.trim();
  }
  return <div className="proc-step"><NodeBox label={node.label} value={value} tone={tone} />{!last && <span className="proc-arrow" aria-hidden="true">→</span>}</div>;
}

function AggregateNode({ node, last }) {
  const list = useLiveTags(node.ids);
  const live = list.filter((t) => t && t.state === 'normal');
  let value = 'Collecting…', tone = 'normal';
  if (list.length && !live.length) {
    tone = 'dead';
    value = 'Not installed';
  } else if (live.length) {
    tone = worstTone(live);
    if (node.agg === 'wells') {
      const on = live.filter((t) => Number(t.value) === 1).length;
      value = `${on} of ${list.length}`;
      if (tone === 'normal' && on < live.length) tone = 'warn';
    } else if (node.agg === 'tanks') {
      value = live.map((t) => `${valText(t)}${t.unit === '%' ? '%' : ` ${t.unit}`}`).join(' | ');
    } else if (node.agg === 'pump') {
      const on = live.filter((t) => Number(t.value) === 1).length;
      value = live.length > 1 ? (on === live.length ? `Running (${on}/${live.length})` : on === 0 ? 'Stopped' : `${on} of ${live.length} running`) : (on ? 'Running' : 'Stopped');
      if (tone === 'normal' && on === 0) tone = 'idle';
    } else if (node.agg === 'flow') {
      value = `${valText(live[0])} ${live[0].unit}`.trim();
    }
  }
  return <div className="proc-step"><NodeBox label={node.label} value={value} tone={tone} />{!last && <span className="proc-arrow" aria-hidden="true">→</span>}</div>;
}

export default function ProcessFlow({ tags, type, title }) {
  const primaryFacility = tags[0]?.facilityId;
  const scoped = tags.filter((t) => t.facilityId === primaryFacility);
  const { stages, branch } = buildNodes(scoped, type);
  if (!stages.length) return null;
  return (
    <section className="proc-card">
      <div className="proc-head">
        <div>
          <h3>Process flow: {scoped[0]?.facilityLabel || title}</h3>
          <p>Live values on the real route of the oil and gas</p>
        </div>
        <div className="proc-legend" aria-label="Process flow status legend">
          <span><i className="dot normal" />Normal</span>
          <span><i className="dot warn" />Warning</span>
          <span><i className="dot crit" />Critical</span>
        </div>
      </div>
      <p className="proc-note">Flow direction: wells and inlets toward dispatch. Values come from the live simulation.</p>
      <div className="proc-scroll" style={{ '--cols': stages.length }}>
        <div className="proc-track">
          {stages.map((node, i) => (node.agg
            ? <AggregateNode key={node.id} node={node} last={i === stages.length - 1} />
            : <SingleNode key={node.id} node={node} last={i === stages.length - 1} />))}
        </div>
        {branch && (
          <div className="proc-branch" style={{ '--col': branch.underIndex + 1 }}>
            <span className="proc-down-arrow" aria-hidden="true">↓</span>
            {branch.agg
              ? <AggregateNode node={branch} last />
              : <SingleNode node={branch} last />}
          </div>
        )}
      </div>
    </section>
  );
}
