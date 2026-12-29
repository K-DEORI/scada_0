// Reference data for the DEMO live-monitoring layer, typed from the site status
// boards and the "Parameters to be monitored - onshore production" appendix.
import { query } from '../db.js';
import { KIND_CONFIG } from './config.js';

// 23 production sites. Facilities per site; sites 11 and 14 are NOT yet integrated.
export const SITES = [
  { code: 'S01', name: 'Lakwa-GGS I / CTF / GCP-1 / CPP', facilities: ['GGS', 'CTF', 'GCP', 'CPP'] },
  { code: 'S02', name: 'Lakwa-GGS II', facilities: ['GGS'] },
  { code: 'S03', name: 'Lakwa-GGS III / ETP-1 / WIP-II', facilities: ['GGS', 'ETP', 'WIP'] },
  { code: 'S04', name: 'Lakwa-GGS IV', facilities: ['GGS'] },
  { code: 'S05', name: 'Lakwa-GGS V', facilities: ['GGS'] },
  { code: 'S06', name: 'Lakwa-GGS VI / WIP-III', facilities: ['GGS', 'WIP'] },
  { code: 'S07', name: 'Lakwa-GGS VII', facilities: ['GGS'] },
  { code: 'S08', name: 'Lakwa-GGS VIII', facilities: ['GGS'] },
  { code: 'S09', name: 'Lakwa-GCP II / GCP-III', facilities: ['GCP'] },
  { code: 'S10', name: 'ETP II', facilities: ['ETP'] },
  { code: 'S11', name: 'WIP-I (WMI Lakwa)', facilities: ['WIP'], integrated: false },
  { code: 'S12', name: 'New DML GGS', facilities: ['GGS'] },
  { code: 'S13', name: 'SAFARAI-EPS', facilities: ['GCS'] },
  { code: 'S14', name: 'Moran-CTF', facilities: ['CTF'], integrated: false },
  { code: 'S15', name: 'Gelki-GGS1', facilities: ['GGS'] },
  { code: 'S16', name: 'Gelki-GGS2 / CTF / WIP / ETP / CPP', facilities: ['GGS', 'CTF', 'WIP', 'ETP', 'CPP'] },
  { code: 'S17', name: 'Gelki-GGS3', facilities: ['GGS'] },
  { code: 'S18', name: 'RDS-GGS I', facilities: ['GGS'] },
  { code: 'S19', name: 'RDS-GGS II / ETP / GCP / WIP / CPP', facilities: ['GGS', 'ETP', 'GCP', 'WIP', 'CPP'] },
  { code: 'S20', name: 'RDS-GGS III', facilities: ['GGS'] },
  { code: 'S21', name: 'RDS-GGS IV', facilities: ['GGS'] },
  { code: 'S22', name: 'RDS-CHARALI', facilities: ['GGS'] },
  { code: 'S23', name: 'RDS-CMG-EPS', facilities: ['GCS'], cbm: true }, // assumption: GCS + CBM wells
];

export const RIGS = [
  { name: 'ARMCUE-1', location: 'GKCC', wellType: 'EXPLORATORY', status: 'DATA_AVAILABLE', remark: '' },
  { name: 'E-1400-4', location: 'RSFB_S', wellType: 'DEVELOPMENT', status: 'DATA_AVAILABLE', remark: '' },
  { name: 'E-1400-6', location: 'LKHY', wellType: 'DEVELOPMENT', status: 'DATA_AVAILABLE', remark: '' },
  { name: 'E-1400-13', location: 'GKLG', wellType: 'DEVELOPMENT', status: 'DATA_AVAILABLE', remark: '' },
  { name: 'E-3000-1', location: 'NZAD', wellType: 'EXPLORATORY', status: 'UNSUBSCRIBED', remark: 'As per DIC instruction, RTDMMA is unsubscribed' },
  { name: 'EV-2000-3', location: 'LKHW', wellType: 'DEVELOPMENT', status: 'DRILLING_COMPLETED', remark: 'Rig was released on 14.12.2026 at 06:00 hrs' },
  { name: 'EV-2000-4', location: 'RSAT', wellType: 'EXPLORATORY', status: 'DATA_NOT_AVAILABLE', remark: 'Rig-data server issue observed since 09:25 hrs, instrumentation team informed' },
  { name: 'EV-2000-5', location: 'NGAC', wellType: 'EXPLORATORY', status: 'DATA_AVAILABLE', remark: '' },
  { name: 'M-6100-1', location: 'LPES_S', wellType: 'DEVELOPMENT', status: 'DATA_AVAILABLE', remark: '' },
  { name: 'M-4900', location: 'GKKU', wellType: 'DEVELOPMENT', status: 'DATA_AVAILABLE', remark: '' },
  { name: 'NG-2000-4', location: 'HPAA', wellType: 'EXPLORATORY', status: 'RIG_BUILDING', remark: '' },
  { name: 'NG-1500-6', location: 'LPEX', wellType: 'DEVELOPMENT', status: 'RIG_BUILDING', remark: '' },
  { name: 'NG-2000-6', location: 'GKLD', wellType: 'DEVELOPMENT', status: 'DATA_NOT_AVAILABLE', remark: 'Data latency: parameter backfilling delayed by approximately 1 hour' },
];

export const SCADA_GROUPS = [
  { code: 'ASMRDSGGS01', name: 'RDS GGS01', installations: 'RDS GGS01' },
  { code: 'ASMRDSGGS02', name: 'RDS GGS02', installations: 'RDS GGS02' },
  { code: 'ASMRDSGGS03', name: 'RDS GGS03', installations: 'RDS GGS03' },
  { code: 'ASMRDSGGS04', name: 'RDS GGS04', installations: 'RDS GGS04' },
  { code: 'ASMDHLGGS01', name: 'Demualgaon GGS', installations: 'Demualgaon GGS' },
  { code: 'ASMSFREPS01', name: 'Safrai QPS', installations: 'Safrai QPS' },
  { code: 'ASMARPNZR', name: 'ARP 09 Installations', installations: 'Lakwa GGS01, Lakwa GGS03, Lakwa GGS08, Lakhmani GGS04, Lakhmani GGS05, Lakwa ETP, Lakhmani ETP, Lakwa CPP, Lakwa GCP' },
  { code: 'ASMGLK', name: 'Geleky 05 Installations', installations: 'Geleky GGS01, Geleky GGS02, Geleky CTF, Geleky GGS03, RDS Charali GGS' },
];

const p = (paramKey, name, kind, opts = {}) => ({ paramKey, name, kind, perUnit: 'none', state: 'normal', subKinds: [], ...opts });

// Parameter counts per facility type: GGS 20, GCS 9, GCP 4, ETP 4, WIP 4, CTF 4, CPP 3, WHI 7, WHI-SRP 4, WHI-CBM 5.
export const PARAMS = {
  GGS: [
    p('flowing_status', 'Flowing status of high-producing well flow line', 'STATUS', { perUnit: 'well' }),
    p('group_header_pressure', 'Group header pressure', 'PT'),
    p('bath_heater_temperature', 'Bath heater inlet and outlet temperature', 'TT'),
    p('test_gas_meter', 'Test gas meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('test_liquid_meter', 'Test liquid meter', 'FLOW'),
    p('group_gas_meter', 'Group gas meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('internal_consumption_gas_meter', 'Internal-consumption gas meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('flare_gas_meter', 'Flare gas meter', 'FLOW'),
    p('heater_treater_pressure', 'Heater treater pressure', 'PT'),
    p('heater_treater_temperature', 'Heater treater temperature', 'TT'),
    p('effluent_drain_meter', 'Effluent drain meter', 'FLOW'),
    p('tank_level', 'Level of tank', 'LEVEL', { perUnit: 'tank' }),
    p('crude_oil_dispatch_meter', 'Crude oil dispatch meter', 'FLOW', { subKinds: ['WATERCUT', 'PT', 'TT'] }),
    p('gas_lift_header_pressure', 'Gas lift header pressure', 'PT'),
    p('gas_lift_header_temperature', 'Gas lift header temperature', 'TT'),
    p('continuous_gas_lift_well_flow', 'Continuous gas-lift well flow', 'FLOW', { perUnit: 'well' }),
    p('intermittent_gas_lift_well_pressure', 'Intermittent gas-lift well pressure', 'PT', { perUnit: 'well' }),
    p('water_injection_header_pressure', 'Water injection header pressure', 'PT'),
    p('water_injection_well_flow', 'Water injection well flow', 'FLOW', { perUnit: 'well' }),
    p('pump_status', 'Oil dispatch and other pumps status', 'STATUS', { perUnit: 'pump' }),
  ],
  GCS: [
    p('flowing_status', 'Flowing status of high-producing well flow line', 'STATUS', { perUnit: 'well' }),
    p('group_header_pressure', 'Group header pressure', 'PT'),
    p('test_gas_meter', 'Test gas meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('test_liquid_meter', 'Test liquid meter', 'FLOW'),
    p('group_gas_meter', 'Group gas meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('group_separator_liquid_meter', 'GCS group separator liquid meter', 'FLOW'),
    p('flare_gas_meter', 'Flare gas meter', 'FLOW'),
    p('tank_level', 'Level of tank', 'LEVEL', { perUnit: 'tank' }),
    p('pump_status', 'Dispatch and other pumps status', 'STATUS', { perUnit: 'pump' }),
  ],
  GCP: [
    p('inlet_gas_flow_meter', 'Inlet gas flow meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('outlet_gas_flow_meter', 'Outlet gas flow meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('compressor_status', 'Compressor on/off status', 'STATUS'),
    p('condensate_tank_level', 'Level transmitter of condensate tank', 'LEVEL'),
  ],
  ETP: [
    p('inlet_effluent_meter', 'ETP inlet effluent meter', 'FLOW'),
    p('outlet_effluent_meter', 'ETP outlet effluent meter', 'FLOW'),
    p('oil_recovered', 'Flow and quantity of oil recovered', 'FLOW'),
    p('pump_status', 'Dispatch and other pumps status', 'STATUS', { perUnit: 'pump' }),
  ],
  WIP: [
    p('injection_header_pressure', 'WIP injection header pressure', 'PT'),
    p('injection_water_turbidity', 'Online turbidity meter for injection water quality', 'TURBIDITY'),
    p('water_injection_well_flow', 'Flow of each water injection well', 'FLOW', { perUnit: 'well' }),
    p('pump_status', 'Injection and other pumps status', 'STATUS', { perUnit: 'pump' }),
  ],
  CTF: [
    p('inlet_crude_receipt_meter', 'Inlet crude oil receipt meter', 'FLOW', { subKinds: ['WATERCUT', 'PT', 'TT'] }),
    p('outlet_crude_dispatch_meter', 'Outlet crude oil dispatch meter', 'FLOW', { subKinds: ['WATERCUT', 'PT', 'TT'] }),
    p('tank_level', 'Tank level transmitter', 'LEVEL', { perUnit: 'tank' }),
    p('pump_status', 'Dispatch and other pumps status', 'STATUS', { perUnit: 'pump' }),
  ],
  CPP: [
    p('inlet_gas_flow_meter', 'Inlet gas flow meter', 'FLOW', { subKinds: ['PT', 'DPT', 'TT'] }),
    p('outlet_power_meter', 'Outlet electrical energy / power meter', 'ELEC'),
    p('gas_turbine_status', 'Gas turbine on/off status', 'STATUS'),
  ],
  WHI: [
    p('tubing_head_pressure', 'Tubing head pressure', 'PT'),
    p('after_bean_pressure', 'After-bean pressure', 'PT'),
    p('annulus_pressure', 'Annulus pressure', 'PT'),
    p('flow_arm_temperature', 'Flow arm temperature', 'TT'),
    p('downhole_pressure', 'Down-hole pressure', 'PT', { state: 'not_installed' }),
    p('downhole_temperature', 'Down-hole temperature', 'TT', { state: 'not_installed' }),
    p('downhole_flow', 'Down-hole flow', 'FLOW', { state: 'not_installed' }),
  ],
  'WHI-SRP': [
    p('flow_line_pressure', 'Flow-line pressure', 'PT'),
    p('srp_motor_current', 'SRP motor current', 'CURRENT'),
    p('motor_running_status', 'Motor running status', 'STATUS'),
    p('motor_on_off', 'Motor on/off control', 'CONTROL'),
  ],
  'WHI-CBM': [
    p('casing_head_gas_pressure', 'Flowing gas pressure from casing head', 'PT'),
    p('gas_flow_rate', 'Gas flow rate', 'FLOW'),
    p('water_flow_rate', 'Water flow rate (tank level)', 'LEVEL'),
    p('pump_motor_current', 'Load current of surface pump motor', 'CURRENT'),
    p('motor_on_off', 'Motor on/off control', 'CONTROL'),
  ],
};

export const FACILITY_TYPES = Object.keys(PARAMS);

const TANK_PUMP_TYPES = new Set(['GGS', 'GCS', 'CTF', 'ETP', 'WIP']);

export function buildFacilities() {
  const out = [];
  SITES.forEach((s, idx) => {
    const n = idx + 1;
    for (const type of s.facilities) {
      out.push({
        id: `${s.code}-${type}`,
        siteId: s.code,
        type,
        label: type,
        wellCount: type === 'GGS' ? 3 + ((n - 1) % 4) : 0,
        tankCount: ['GGS', 'GCS', 'CTF'].includes(type) ? 2 + (n % 2) : 0,
        pumpCount: TANK_PUMP_TYPES.has(type) ? 2 + (n % 2) : 0,
      });
    }
    if (s.facilities.includes('GGS')) {
      const wells = 3 + ((n - 1) % 4);
      for (let w = 1; w <= wells; w++) out.push({ id: `${s.code}-WHI-${w}`, siteId: s.code, type: 'WHI', label: `WHI ${w}`, wellCount: 0, tankCount: 0, pumpCount: 0 });
      if (n % 3 === 1) out.push({ id: `${s.code}-WHI-SRP-1`, siteId: s.code, type: 'WHI-SRP', label: 'WHI-SRP 1', wellCount: 0, tankCount: 0, pumpCount: 0 });
    }
    if (s.cbm) {
      const wells = 3 + (n % 2); // 4 CBM wells at site 23
      for (let w = 1; w <= wells; w++) out.push({ id: `${s.code}-WHI-CBM-${w}`, siteId: s.code, type: 'WHI-CBM', label: `CBM well ${w}`, wellCount: 0, tankCount: 0, pumpCount: 0 });
    }
  });
  return out;
}

export async function seedReference(q = query) {
  for (const [i, s] of SITES.entries()) {
    await q(
      `INSERT INTO sites (id, name, integrated, sort_order) VALUES ($1,$2,$3,$4)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, integrated = EXCLUDED.integrated, sort_order = EXCLUDED.sort_order`,
      [s.code, s.name, s.integrated !== false, i + 1]);
  }
  for (const f of buildFacilities()) {
    await q(
      `INSERT INTO facilities (id, site_id, type, label, well_count, tank_count, pump_count) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET site_id = EXCLUDED.site_id, type = EXCLUDED.type, label = EXCLUDED.label,
         well_count = EXCLUDED.well_count, tank_count = EXCLUDED.tank_count, pump_count = EXCLUDED.pump_count`,
      [f.id, f.siteId, f.type, f.label, f.wellCount, f.tankCount, f.pumpCount]);
  }
  for (const r of RIGS) {
    await q(
      `INSERT INTO rigs (name, location, well_type, status, remark) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (name) DO UPDATE SET location = EXCLUDED.location, well_type = EXCLUDED.well_type, status = EXCLUDED.status, remark = EXCLUDED.remark`,
      [r.name, r.location, r.wellType, r.status, r.remark]);
  }
  for (const g of SCADA_GROUPS) {
    await q(
      `INSERT INTO scada_groups (code, name, status, installations, remark) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, status = EXCLUDED.status, installations = EXCLUDED.installations, remark = EXCLUDED.remark`,
      [g.code, g.name, g.status || 'DATA_AVAILABLE', g.installations, g.remark || '']);
  }
  for (const [facilityType, list] of Object.entries(PARAMS)) {
    for (const [i, d] of list.entries()) {
      const kc = KIND_CONFIG[d.kind] || KIND_CONFIG.PT;
      await q(
        `INSERT INTO parameter_defs (facility_type, param_key, name, kind, unit, min_value, max_value, warn_low, warn_high, alarm_low, alarm_high, per_unit, state, sub_kinds, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (facility_type, param_key) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, unit = EXCLUDED.unit,
           min_value = EXCLUDED.min_value, max_value = EXCLUDED.max_value, warn_low = EXCLUDED.warn_low, warn_high = EXCLUDED.warn_high,
           alarm_low = EXCLUDED.alarm_low, alarm_high = EXCLUDED.alarm_high, per_unit = EXCLUDED.per_unit, state = EXCLUDED.state,
           sub_kinds = EXCLUDED.sub_kinds, sort_order = EXCLUDED.sort_order`,
        [facilityType, d.paramKey, d.name, d.kind, kc.unit, kc.min, kc.max, kc.warnLow ?? null, kc.warnHigh ?? null,
          kc.alarmLow ?? null, kc.alarmHigh ?? null, d.perUnit, d.state, d.subKinds || [], i + 1]);
    }
  }
  return {
    sites: SITES.length,
    facilities: buildFacilities().length,
    rigs: RIGS.length,
    scadaGroups: SCADA_GROUPS.length,
    parameters: Object.values(PARAMS).reduce((n, l) => n + l.length, 0),
  };
}
