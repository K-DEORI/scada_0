import ExcelJS from 'exceljs';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pool, query } from './db.js';

export const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const DIR = path.resolve(process.env.STORAGE_DIR || 'storage');
// Write-once, content-addressed storage (swap this pair for S3 later).
export function saveFile(buf) {
  fs.mkdirSync(DIR, { recursive: true });
  const key = sha(buf) + '.xlsx', p = path.join(DIR, key);
  if (!fs.existsSync(p)) { fs.writeFileSync(p, buf); fs.chmodSync(p, 0o444); }
  return key;
}
export const readFile = (key) => fs.readFileSync(path.join(DIR, path.basename(key)));

const COLS = { PRODUCTION: ['Installation', 'Target (TPD)', 'Production (TPD)', 'Remarks'], DRILLING: ['Rig', 'Well', 'Well Type', 'Plan Depth (m)', 'Actual Depth (m)', 'Status', 'Remarks'] };
export async function buildWorkbook(type, { reportDate = '', area = '', rows = [], x = {} } = {}) {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('DPR');
  ws.addRow(['Report Date', reportDate]); ws.addRow(['Area', area]);
  if (type === 'DRILLING') [['FY Target (m)', x.fyTargetM], ['Metreage Achieved (m)', x.meterageAchievedM], ['Planned Wells', x.plannedWells], ['Completed Wells', x.completedWells]].forEach(([k, v]) => ws.addRow([k, v ?? '']));
  ws.addRow([]); ws.addRow(COLS[type]).font = { bold: true };
  rows.forEach((r) => ws.addRow(type === 'PRODUCTION' ? [r.installation, r.targetTpd, r.productionTpd, r.remarks] : [r.rig, r.well, r.wellType, r.planDepthM, r.actualDepthM, r.status, r.remarks]));
  ws.columns.forEach((c) => (c.width = 22));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const real = (t) => { const d = new Date(t + 'T00:00:00Z'); return /^\d{4}-\d{2}-\d{2}$/.test(t) && t >= '1900-01-01' && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t ? t : ''; };
const ymd = (v) => { if (v instanceof Date) return real(v.toISOString().slice(0, 10)); return real(String(v?.text ?? v ?? '').trim()); };
const num = (v, n, col, errors) => { const x = Number(v?.result ?? v); if (v === null || v === '' || v === undefined || Number.isNaN(x) || x < 0) { errors.push(`Row ${n}: ${col} must be a number >= 0`); return 0; } return x; };
export async function parseWorkbook(buf, type) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { return { errors: ['Not a valid .xlsx file'] }; }
  const ws = wb.worksheets[0], errors = [], kv = {}, first = type === 'PRODUCTION' ? 'Installation' : 'Rig';
  let hdr = 0;
  ws.eachRow((row, n) => { if (hdr) return; const a = String(row.getCell(1).text || '').trim(); if (a === first) hdr = n; else if (a) kv[a.toLowerCase()] = row.getCell(2).value; });
  if (!hdr) return { errors: [`Header row starting with "${first}" not found`] };
  const reportDate = ymd(kv['report date']), area = String(kv['area']?.text ?? kv['area'] ?? '').trim();
  if (!reportDate) errors.push('Report Date must be YYYY-MM-DD');
  else if (reportDate > new Date().toISOString().slice(0, 10)) errors.push('Report Date cannot be in the future');
  if (!area) errors.push('Area is required');
  const rows = [];
  for (let n = hdr + 1; n <= ws.rowCount; n++) {
    const r = ws.getRow(n), c = (i) => r.getCell(i).value, t = (i) => String(r.getCell(i).text || '').trim();
    if (!t(1)) continue;
    if (type === 'PRODUCTION') rows.push({ installation: t(1), targetTpd: num(c(2), n, 'Target', errors), productionTpd: num(c(3), n, 'Production', errors), remarks: t(4) });
    else {
      const wt = t(3).toUpperCase();
      if (!['EXPLORATORY', 'DEVELOPMENT'].includes(wt)) errors.push(`Row ${n}: Well Type must be EXPLORATORY or DEVELOPMENT`);
      rows.push({ rig: t(1), well: t(2), wellType: wt, planDepthM: num(c(4), n, 'Plan Depth', errors), actualDepthM: num(c(5), n, 'Actual Depth', errors), status: t(6), remarks: t(7) });
    }
  }
  if (!rows.length) errors.push('No data rows found');
  let data = { rows };
  if (type === 'DRILLING') { const g = (k) => Number(kv[k]?.result ?? kv[k]) || 0; data = { rows, fyTargetM: g('fy target (m)'), meterageAchievedM: g('metreage achieved (m)'), plannedWells: g('planned wells'), completedWells: g('completed wells') }; }
  return { reportDate, area, data, errors };
}

export const hashOf = (d) => sha(JSON.stringify({ t: d.reportType, d: d.reportDate, a: d.area, data: d.data, f: d.file.sha256, v: d.version }));

// ---- Database access -------------------------------------------------------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
export const DPR_COLS = 'id, report_type, report_date, area, version, change_reason, uploaded_by_employee_id, uploaded_by_name, uploaded_at, file_original_name, file_size_bytes, file_sha256, file_storage_key, record_hash';
// DB row -> the same JSON shape the API has always returned (minus `data`).
export const shape = (r) => ({
  id: r.id, reportType: r.report_type, reportDate: r.report_date, area: r.area, version: r.version,
  ...(r.change_reason && { changeReason: r.change_reason }),
  uploadedBy: { employeeId: r.uploaded_by_employee_id, name: r.uploaded_by_name },
  uploadedAt: r.uploaded_at,
  file: { originalName: r.file_original_name, sizeBytes: r.file_size_bytes, sha256: r.file_sha256, storageKey: r.file_storage_key },
  recordHash: r.record_hash,
});

// Rebuilds `data` with exactly the key order parseWorkbook produced, so recordHash still verifies.
export async function withData(dprs, db = pool) {
  if (!dprs.length) return dprs;
  const ids = dprs.map((d) => d.id), by = new Map();
  const [prod, drill, summ] = await Promise.all([
    db.query('SELECT * FROM production_rows WHERE dpr_id = ANY($1) ORDER BY dpr_id, row_no', [ids]),
    db.query('SELECT * FROM drilling_rows WHERE dpr_id = ANY($1) ORDER BY dpr_id, row_no', [ids]),
    db.query('SELECT * FROM drilling_summaries WHERE dpr_id = ANY($1)', [ids]),
  ]);
  prod.rows.forEach((r) => push(by, r.dpr_id, { installation: r.installation, targetTpd: r.target_tpd, productionTpd: r.production_tpd, remarks: r.remarks }));
  drill.rows.forEach((r) => push(by, r.dpr_id, { rig: r.rig, well: r.well, wellType: r.well_type, planDepthM: r.plan_depth_m, actualDepthM: r.actual_depth_m, status: r.status, remarks: r.remarks }));
  const sum = new Map(summ.rows.map((s) => [s.dpr_id, s]));
  return dprs.map((d) => {
    const rows = by.get(d.id) || [], s = sum.get(d.id);
    const data = d.reportType === 'DRILLING' ? { rows, fyTargetM: s?.fy_target_m ?? 0, meterageAchievedM: s?.meterage_achieved_m ?? 0, plannedWells: s?.planned_wells ?? 0, completedWells: s?.completed_wells ?? 0 } : { rows };
    return { ...d, data };
  });
}

export async function getDpr(id, { data = true } = {}) {
  if (!UUID.test(String(id))) return null;
  const { rows: [r] } = await query(`SELECT ${DPR_COLS} FROM dprs WHERE id = $1`, [id]);
  if (!r) return null;
  return data ? (await withData([shape(r)]))[0] : shape(r);
}

export async function latestVersion(type, reportDate, area, db = pool) {
  const { rows: [r] } = await db.query('SELECT version FROM dprs WHERE report_type = $1 AND report_date = $2 AND area = $3 ORDER BY version DESC LIMIT 1', [type, reportDate, area]);
  return r?.version || 0;
}

export async function insertRows(db, id, type, data) {
  let i = 0;
  if (type === 'PRODUCTION') {
    for (const r of data.rows) await db.query('INSERT INTO production_rows (dpr_id, row_no, installation, target_tpd, production_tpd, remarks) VALUES ($1,$2,$3,$4,$5,$6)', [id, ++i, r.installation, r.targetTpd, r.productionTpd, r.remarks ?? '']);
  } else {
    for (const r of data.rows) await db.query('INSERT INTO drilling_rows (dpr_id, row_no, rig, well, well_type, plan_depth_m, actual_depth_m, status, remarks) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, ++i, r.rig, r.well ?? '', r.wellType, r.planDepthM, r.actualDepthM, r.status ?? '', r.remarks ?? '']);
    await db.query('INSERT INTO drilling_summaries (dpr_id, fy_target_m, meterage_achieved_m, planned_wells, completed_wells) VALUES ($1,$2,$3,$4,$5)', [id, data.fyTargetM ?? 0, data.meterageAchievedM ?? 0, data.plannedWells ?? 0, data.completedWells ?? 0]);
  }
}

export async function createDpr({ buf, originalName, type, user, changeReason, uploadedAt }) {
  const p = await parseWorkbook(buf, type);
  if (p.errors.length) throw Object.assign(new Error(p.errors.join('; ')), { status: 422, errors: p.errors });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const last = await latestVersion(type, p.reportDate, p.area, c);
    if (last && !changeReason) throw Object.assign(new Error('A report already exists for this date and area. Upload it as a new version with a reason.'), { status: 409, existingVersion: last });
    const file = { originalName, sizeBytes: buf.length, sha256: sha(buf), storageKey: saveFile(buf) };
    const doc = { reportType: type, reportDate: p.reportDate, area: p.area, version: last + 1, changeReason: last ? changeReason : undefined, uploadedBy: { employeeId: user.employeeId, name: user.name }, file, data: p.data };
    doc.recordHash = hashOf(doc);
    const { rows: [row] } = await c.query(
      `INSERT INTO dprs (report_type, report_date, area, version, change_reason, uploaded_by_employee_id, uploaded_by_name, uploaded_at, file_original_name, file_size_bytes, file_sha256, file_storage_key, record_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7, COALESCE($8, now()), $9,$10,$11,$12,$13) RETURNING id, uploaded_at`,
      [type, p.reportDate, p.area, doc.version, doc.changeReason ?? null, user.employeeId, user.name, uploadedAt ?? null, file.originalName, file.sizeBytes, file.sha256, file.storageKey, doc.recordHash]);
    await insertRows(c, row.id, type, p.data);
    await c.query('COMMIT');
    return { ...doc, id: row.id, uploadedAt: row.uploaded_at };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}

export function verifyDpr(d) {
  let fileOk = false;
  try { fileOk = sha(readFile(d.file.storageKey)) === d.file.sha256; } catch {}
  const recordOk = hashOf(d) === d.recordHash;
  return { fileOk, recordOk, verified: fileOk && recordOk };
}
