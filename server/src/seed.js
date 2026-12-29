import 'dotenv/config';
import { pool, query, applySchema } from './db.js';
import { hashPassword } from './passwords.js';
import * as L from './lib.js';
import { seedReference, RIGS, SCADA_GROUPS } from './monitoring/reference-data.js';

if (process.env.NODE_ENV === 'production') { console.error('Refusing to seed a production database'); process.exit(1); }
// Allowed here: seed only, never exposed through the API. The immutability triggers also block
// TRUNCATE/DELETE, so a reset recreates the schema instead.
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await applySchema();
const reference = await seedReference();
const hash = await hashPassword('Passw0rd!');
const users = [];
for (const [employeeId, email, name, role] of [['admin01', 'admin01@example.test', 'Admin User', 'ADMIN'], ['sup101', 'sup101@example.test', 'Sunita Supervisor', 'SUPERVISOR'], ['emp101', 'emp101@example.test', 'Ravi Employee', 'EMPLOYEE'], ['emp102', 'emp102@example.test', 'Anita Employee', 'EMPLOYEE'], ['dev01', 'dev01@example.test', 'Admin', 'DEVELOPER']]) {
  const { rows: [u] } = await query('INSERT INTO users (employee_id, email, name, role, password_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id, employee_id AS "employeeId", email, name, role', [employeeId, email, name, role, hash]);
  users.push(u);
}
const rnd = (a, b) => Math.round(a + Math.random() * (b - a));
const iso = (i) => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
// Site master data mirrors the Data Availability reference data (SCADA groups and rigs)
// so the Dashboard site panels match the /availability tab. Independent of DPR versions,
// so it can be edited without touching reports.
const siteStatus = (s) => (['DATA_AVAILABLE', 'DRILLING_COMPLETED', 'OK'].includes(String(s || '').toUpperCase()) ? 'OK' : 'NOK');
for (const g of SCADA_GROUPS) {
  await query('INSERT INTO production_sites (name, status, notes) VALUES ($1, $2, $3)',
    [g.code, siteStatus(g.status || 'DATA_AVAILABLE'), g.name]);
}
for (const r of RIGS) {
  await query('INSERT INTO drilling_sites (name, data, status, location, notes) VALUES ($1, $2, $3, $4, $5)',
    [r.name, '—', siteStatus(r.status), r.location, r.remark || '']);
}
let k = 0, n = 0;
const put = async (type, reportDate, area, rows, x, extra = {}) => {
  const buf = await L.buildWorkbook(type, { reportDate, area, rows, x });
  await L.createDpr({ buf, originalName: `${type.toLowerCase()}_${area}_${reportDate}.xlsx`, type, user: users[2 + (k++ % 2)], uploadedAt: new Date(reportDate + 'T08:30:00Z'), ...extra }); n++;
};
const productionGroups = SCADA_GROUPS.map((g) => ({
  code: g.code,
  installations: String(g.installations || g.name).split(',').map((s) => s.trim()).filter(Boolean),
}));
const drillStatus = (s) => (s === 'DRILLING_COMPLETED' ? 'Completed' : s === 'RIG_BUILDING' ? 'Planned' : 'Drilling');
const rigRows = RIGS.map((r, idx) => ({
  ...r,
  well: `${r.location}-W${idx + 1}`,
  planDepthM: 2500 + ((idx * 370) % 1500),
}));
const drillAreas = [...new Set(rigRows.map((r) => r.location))].map((location) => ({
  area: location,
  rigs: rigRows.filter((r) => r.location === location),
}));
for (let i = 29; i >= 0; i--) {
  const d = iso(i);
  for (const { code, installations } of productionGroups) {
    const mk = (f) => installations.map((installation) => {
      const t = rnd(40, 250);
      return { installation, targetTpd: t, productionTpd: Math.round(t * f()), remarks: '' };
    });
    await put('PRODUCTION', d, code, mk(() => 0.85 + Math.random() * 0.25));
    if ((i === 3 && code === 'ASMRDSGGS01') || (i === 7 && code === 'ASMARPNZR')) await put('PRODUCTION', d, code, mk(() => 0.95 + Math.random() * 0.1), {}, { changeReason: 'Corrected installation figures after field verification' });
  }
  for (const { area, rigs } of drillAreas) {
    const progress = 26000 + (29 - i) * 300;
    const rows = rigs.map((r) => {
      const status = drillStatus(r.status);
      const actualDepthM = status === 'Planned' ? 0 : status === 'Completed' ? r.planDepthM : Math.round(r.planDepthM * (0.8 + Math.random() * 0.2));
      return { rig: r.name, well: r.well, wellType: r.wellType, planDepthM: r.planDepthM, actualDepthM, status, remarks: r.remark || '' };
    });
    await put('DRILLING', d, area, rows, {
      fyTargetM: Math.round(53000 * rigs.length / RIGS.length),
      meterageAchievedM: Math.round(progress * rigs.length / RIGS.length),
      plannedWells: rigs.length,
      completedWells: rows.filter((r) => r.status === 'Completed').length,
    });
  }
}
console.log(`Seeded ${users.length} users and ${n} DPR records. Seeded monitoring reference: ${reference.sites} sites, ${reference.rigs} rigs, ${reference.scadaGroups} SCADA groups, ${reference.parameters} parameters. Demo password for all users: Passw0rd!`);
await pool.end();
