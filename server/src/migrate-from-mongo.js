// One-off: copy an existing MongoDB database into the new PostgreSQL schema.
//   npm --prefix server i mongodb   (already a devDependency)
//   set MONGODB_URI (old data) and DATABASE_URL (new, empty database) in server/.env, then:
//   npm run migrate:mongo
// Runs in ONE transaction and re-verifies every record hash from the rebuilt rows before committing.
import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { pool, applySchema } from './db.js';
import * as L from './lib.js';

const mongo = await new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dpr_portal').connect();
const mdb = mongo.db();
await applySchema();
const c = await pool.connect();
try {
  await c.query('BEGIN');
  const { rows: [{ n }] } = await c.query('SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM dprs) AS n');
  if (+n) throw new Error('Target database already has data; run this against a fresh, empty database.');

  const users = await mdb.collection('users').find().toArray();
  for (const u of users) {
    await c.query('INSERT INTO users (employee_id, name, role, password_hash, active, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [u.employeeId, u.name, u.role || 'EMPLOYEE', u.passwordHash, u.active !== false, u.createdAt || new Date(), u.updatedAt || u.createdAt || new Date()]);
  }

  const idMap = new Map(), dprs = await mdb.collection('dprs').find().sort({ reportDate: 1, area: 1, version: 1 }).toArray();
  for (const d of dprs) {
    const { rows: [row] } = await c.query(
      `INSERT INTO dprs (report_type, report_date, area, version, change_reason, uploaded_by_employee_id, uploaded_by_name, uploaded_at, file_original_name, file_size_bytes, file_sha256, file_storage_key, record_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [d.reportType, d.reportDate, d.area, d.version, d.changeReason || null, d.uploadedBy.employeeId, d.uploadedBy.name, d.uploadedAt, d.file.originalName, d.file.sizeBytes, d.file.sha256, d.file.storageKey, d.recordHash]);
    idMap.set(String(d._id), row.id);
    await L.insertRows(c, row.id, d.reportType, d.data);
  }

  const audits = await mdb.collection('audits').find().sort({ at: 1 }).toArray();
  for (const a of audits) await c.query('INSERT INTO audits (actor, action, entity_id, at) VALUES ($1,$2,$3,$4)', [a.actor, a.action, idMap.get(String(a.entityId)) ?? null, a.at]);

  // Integrity check: rebuild each record's data from the SQL rows and recompute its hash.
  const { rows } = await c.query(`SELECT ${L.DPR_COLS} FROM dprs`);
  const bad = [];
  for (let i = 0; i < rows.length; i += 500) {
    for (const d of await L.withData(rows.slice(i, i + 500).map(L.shape), c)) if (L.hashOf(d) !== d.recordHash) bad.push(`${d.reportType} ${d.reportDate} ${d.area} v${d.version}`);
  }
  if (bad.length) throw new Error(`Record hash mismatch after migration for ${bad.length} record(s), e.g. ${bad.slice(0, 3).join('; ')}`);

  await c.query('COMMIT');
  console.log(`Migrated ${users.length} users, ${dprs.length} DPR records (all hashes verified), ${audits.length} audit events.`);
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error('Migration failed, nothing was written:', e.message);
  process.exitCode = 1;
} finally { c.release(); await pool.end(); await mongo.close(); }
