export const ALARM_TAGS = [
  'Gas Leak', 'Fire/Smoke', 'Oil Spill', 'Safety Hazard',
  'Equipment Failure', 'Rotating Equipment', 'Valve/Line', 'Instrument/Sensor', 'Power Failure', 'SCADA/Communication',
  'Pressure', 'Temperature', 'Level', 'Flow', 'Flare',
  'Maintenance', 'Environmental', 'Other',
];

export const SOURCE_LABEL = { SIMULATED: 'Simulated', MANUAL: 'Manual' };

export const SEVERITY_LABEL = { WARNING: 'Warning', CRITICAL: 'Critical', NOTE: 'Note' };

export function severityTone(severity) {
  const s = String(severity || '').toUpperCase();
  return s === 'CRITICAL' ? 'crit' : s === 'NOTE' ? 'note' : 'warn';
}

export const HANDLING_LABEL = {
  ACTION_TAKEN: 'Noted — pending admin confirmation',
  CONFIRMED: 'Confirmed by admin',
  RETURNED: 'Returned for more action',
};

export const EVENT_LABEL = {
  RAISED: 'Raised',
  ACKNOWLEDGED: 'Acknowledged',
  CLEARED: 'Cleared',
  REMOVED: 'Removed',
  ACTION_TAKEN: 'Noted',
  CONFIRMED: 'Confirmed by admin',
  RETURNED: 'Returned for more action',
  INFO_ADDED: 'Info added',
};

export const STATE_LABEL = {
  ACTIVE: 'Active',
  ACKNOWLEDGED: 'Acknowledged',
  CLEARED: 'Cleared',
  REMOVED: 'Removed',
};

export const ROLE_LABEL = {
  ADMIN: 'Admin',
  DEVELOPER: 'Developer',
  SUPERVISOR: 'Supervisor',
  EMPLOYEE: 'Employee',
  SIMULATOR: 'Simulator',
};

export function roleLabel(role) {
  if (!role) return '';
  return ROLE_LABEL[String(role).toUpperCase()] || String(role);
}

export function isAdminUser(user) {
  return !!user && (user.isDeveloper || ['ADMIN', 'DEVELOPER'].includes(user.role));
}

export function isPendingReview(alarm) {
  return ['ACTION_TAKEN', 'RETURNED'].includes(alarm?.handlingStatus);
}

export function canAcknowledgeAlarm(alarm, user) {
  if (!alarm || !user || alarm.state !== 'ACTIVE') return false;
  if (alarm.source === 'MANUAL') return isAdminUser(user);
  if (isPendingReview(alarm)) return isAdminUser(user);
  return isAdminUser(user) || user.role === 'SUPERVISOR';
}

export function ackHint(alarm, user) {
  if (!alarm || !user || alarm.state !== 'ACTIVE') return '';
  if (alarm.source === 'MANUAL') return 'Admin only for manual alarms';
  if (isPendingReview(alarm)) return 'Admin confirmation required';
  return 'Supervisor or admin only';
}

export function canMarkActionTaken(alarm, user) {
  return !!alarm && !!user && alarm.state === 'ACTIVE'
    && !['ACTION_TAKEN', 'CONFIRMED'].includes(alarm.handlingStatus);
}

export function canReturnAlarm(alarm, user) {
  return !!alarm && !!user && isAdminUser(user)
    && alarm.state === 'ACTIVE' && alarm.handlingStatus === 'ACTION_TAKEN';
}

export function canAddInfo(alarm, user) {
  return !!alarm && !!user && alarm.source === 'SIMULATED'
    && !['CLEARED', 'REMOVED'].includes(alarm.state);
}

export function canRemoveAlarm(alarm, user) {
  if (!alarm || !user || alarm.source !== 'MANUAL') return false;
  if (alarm.state !== 'ACTIVE' || (alarm.handlingStatus || 'OPEN') !== 'OPEN') return false;
  return alarm.raisedByEmployeeId
    ? alarm.raisedByEmployeeId === user.employeeId
    : alarm.raisedBy === user.name;
}

export function actorLine(name, role) {
  if (!name) return '';
  return role ? `${name} · ${roleLabel(role)}` : name;
}
