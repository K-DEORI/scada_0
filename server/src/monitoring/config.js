// Editable engineering config for simulated tags. One place for units, ranges and alarm thresholds per kind.
// All values are realistic oil & gas process numbers and exist ONLY for DEMO data.

// Thresholds are relative to each tag's own min/max unless a parameter overrides them.
export const KIND_CONFIG = {
  PT: { unit: 'barg', min: 0, max: 100, warnLow: 10, warnHigh: 75, alarmLow: 3, alarmHigh: 90, decimals: 1, rateFraction: 0.35 },
  TT: { unit: '°C', min: -10, max: 150, warnLow: 20, warnHigh: 90, alarmLow: 5, alarmHigh: 105, decimals: 1, rateFraction: 0.3 },
  DPT: { unit: 'kPa', min: 0, max: 500, warnLow: 20, warnHigh: 400, alarmLow: 5, alarmHigh: 460, decimals: 1, rateFraction: 0.35 },
  FLOW: { unit: 'm³/d', min: 0, max: 5000, warnLow: 100, warnHigh: 4500, alarmLow: 20, alarmHigh: 4800, decimals: 1, rateFraction: 0.4 },
  LEVEL: { unit: '%', min: 0, max: 100, warnLow: 15, warnHigh: 85, alarmLow: 5, alarmHigh: 95, decimals: 1, rateFraction: 0.3 },
  STATUS: { unit: '', min: 0, max: 1, decimals: 0 },
  CONTROL: { unit: '', min: 0, max: 1, decimals: 0 },
  WATERCUT: { unit: '%', min: 0, max: 100, warnLow: null, warnHigh: 40, alarmLow: null, alarmHigh: 60, decimals: 1, rateFraction: 0.3 },
  ELEC: { unit: 'kW', min: 0, max: 2000, warnLow: null, warnHigh: 1700, alarmLow: null, alarmHigh: 1900, decimals: 0, rateFraction: 0.35 },
  TURBIDITY: { unit: 'NTU', min: 0, max: 50, warnLow: null, warnHigh: 10, alarmLow: null, alarmHigh: 20, decimals: 1, rateFraction: 0.4 },
  CURRENT: { unit: 'A', min: 0, max: 100, warnLow: null, warnHigh: 80, alarmLow: null, alarmHigh: 90, decimals: 1, rateFraction: 0.35 },
};

export const STATUS_LABELS = {
  DATA_AVAILABLE: 'Data available',
  UNSUBSCRIBED: 'Unsubscribed',
  DRILLING_COMPLETED: 'Drilling completed',
  DATA_NOT_AVAILABLE: 'Data not available',
  RIG_BUILDING: 'Rig building',
};
