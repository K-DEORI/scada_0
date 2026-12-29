import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import { query } from './db.js';
import { hashPassword, verifyPassword, needsRehash } from './passwords.js';
import * as L from './lib.js';
import monitoringRouter from './monitoring/router.js';

const r = Router(), up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const wrap = (f) => (q, s, n) => Promise.resolve(f(q, s, n)).catch(n);
const log = (u, action, id) => query('INSERT INTO audits (actor, action, entity_id) VALUES ($1, $2, $3)', [u?.employeeId, action, id || null]).catch(() => {});
const USER_COLS = 'id, employee_id AS "employeeId", name, role, password_hash AS "passwordHash", active';
const TYPES = ['PRODUCTION', 'DRILLING'];
const fail = (status, message) => Object.assign(new Error(message), { status });
const today = () => new Date().toISOString().slice(0, 10);
const dateQ = (q) => String(q.query.date || today());
// JWT session cookie. `secure` is required whenever the site is served over HTTPS.
const COOKIE = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 3600 * 1000 };
const CLEAR_COOKIE = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' };
const session = (s, id) => s.cookie('token', jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '8h', algorithm: 'HS256' }), COOKIE);
// Admin maintenance screens. A user has admin access when their role is
// DEVELOPER or their employee ID is listed in DEVELOPER_EMPLOYEE_IDS.
const DEV_IDS = new Set(String(process.env.DEVELOPER_EMPLOYEE_IDS || '').split(',').map((x) => x.trim()).filter(Boolean));
const isDev = (u) => !!u && (u.role === 'DEVELOPER' || DEV_IDS.has(u.employeeId));
const devOnly = (q, s, n) => (isDev(q.user) ? n() : s.status(403).json({ error: 'Admin access only' }));
const me = (u) => ({ employeeId: u.employeeId, name: u.name, role: u.role, isDeveloper: isDev(u) });

// Failed-login limiter, kept per account identifier and per IP.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_ID_FAILS = 5;
const MAX_IP_FAILS = 20;
const loginFails = new Map();
const failEntry = (key) => {
  const e = loginFails.get(key);
  if (!e) return null;
  if (e.resetAt <= Date.now()) { loginFails.delete(key); return null; }
  return e;
};
const recordFail = (key) => {
  const e = failEntry(key);
  if (e) { e.count += 1; return e; }
  const entry = { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS };
  loginFails.set(key, entry);
  return entry;
};
const pruneLoginFails = () => {
  const now = Date.now();
  for (const [key, e] of loginFails) if (e.resetAt <= now) loginFails.delete(key);
};
setInterval(pruneLoginFails, 60 * 1000).unref();
const clientIp = (q) => q.ip || q.socket?.remoteAddress || 'unknown';
const retryAfter = (entry) => Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_EMAIL_DOMAINS = new Set(String(process.env.ALLOWED_EMAIL_DOMAINS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
const newEmployeeId = (name) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24) || 'user';
  return `${base}${randomBytes(3).toString('hex')}`;
};
const INVALID_LOGIN = 'Invalid email or password';

r.post('/auth/login', wrap(async (q, s) => {
  const ip = clientIp(q);
  const ipKey = `ip:${ip}`;
  const ipLimit = failEntry(ipKey);
  if (ipLimit && ipLimit.count >= MAX_IP_FAILS) {
    s.set('Retry-After', String(retryAfter(ipLimit)));
    return s.status(429).json({ error: 'Too many attempts, please try again later' });
  }
  const body = q.body ?? {};
  const { email, password } = body;
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || email.length > 254 || password.length > 72) {
    throw fail(400, INVALID_LOGIN);
  }
  const identifier = email.trim();
  const accountKey = `account:${identifier.toLowerCase()}`;
  const accountLimit = failEntry(accountKey);
  if (accountLimit && accountLimit.count >= MAX_ID_FAILS) {
    recordFail(ipKey);
    throw fail(401, INVALID_LOGIN);
  }
  // Old accounts without an email can still sign in with their legacy employee ID.
  const { rows: [u] } = await query(
    `SELECT ${USER_COLS} FROM users WHERE lower(email) = lower($1) OR (coalesce(email, '') = '' AND lower(employee_id) = lower($1))`,
    [identifier]);
  if (!u || !u.active || !(await verifyPassword(u.passwordHash, password))) {
    recordFail(accountKey);
    recordFail(ipKey);
    throw fail(401, INVALID_LOGIN);
  }
  loginFails.delete(accountKey);
  if (needsRehash(u.passwordHash)) {
    try {
      const passwordHash = await hashPassword(password);
      await query('UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1', [u.id, passwordHash]);
    } catch (e) {
      console.error('Password rehash failed:', e.message);
    }
  }
  session(s, u.id); log(u, 'LOGIN'); s.json(me(u));
}));
r.post('/auth/signup', wrap(async (q, s) => {
  const name = String(q.body.name ?? '').trim();
  const email = String(q.body.email ?? '').trim().toLowerCase();
  const password = String(q.body.password ?? '');
  const errors = [];
  if (name.length < 2 || name.length > 80) errors.push('Name must be 2-80 characters');
  if (email.length > 254 || !EMAIL_RE.test(email)) errors.push('Enter a valid email address');
  else if (ALLOWED_EMAIL_DOMAINS.size && !ALLOWED_EMAIL_DOMAINS.has(email.split('@')[1])) errors.push('Sign up is not allowed for this email domain');
  if (password.length < 8 || password.length > 72) errors.push('Password must be 8-72 characters');
  if (!/[a-z]/i.test(password) || !/[0-9]/.test(password)) errors.push('Password must contain at least one letter and one number');
  if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 400, errors });
  // New self-registered accounts always start as EMPLOYEE; roles are never taken from the client.
  // employee_id is generated internally (never shown) so existing report/uploader records stay intact.
  const passwordHash = await hashPassword(password);
  let u;
  for (let attempt = 0; ; attempt++) {
    try {
      ({ rows: [u] } = await query(
        `INSERT INTO users (employee_id, name, email, role, password_hash) VALUES ($1, $2, $3, 'EMPLOYEE', $4) RETURNING id, employee_id AS "employeeId", name, role`,
        [newEmployeeId(name), name, email, passwordHash]));
      break;
    } catch (e) {
      if (e.code === '23505' && e.constraint === 'users_employee_id_key' && attempt < 5) continue;
      if (e.code === '23505') throw fail(409, 'Could not create account');
      throw e;
    }
  }
  session(s, u.id); log(u, 'SIGNUP'); s.status(201).json(me(u));
}));
r.post('/auth/logout', (q, s) => s.clearCookie('token', CLEAR_COOKIE).json({ ok: true }));
r.use(async (q, s, n) => {
  let u;
  try { ({ rows: [u] } = await query(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [jwt.verify(q.cookies.token, process.env.JWT_SECRET, { algorithms: ['HS256'] }).id])); } catch {}
  if (!u?.active) return s.status(401).json({ error: 'Please log in' });
  q.user = u; n();
});
r.get('/auth/me', (q, s) => s.json(me(q.user)));

// Live monitoring (DEMO data) - mounted after the auth middleware so every route requires login.
r.use('/monitoring', monitoringRouter);

// ---- Site master data (admin maintenance) ----------------------------------------------------
const PROD_SITE_COLS = 'id, name, status, notes, updated_at AS "updatedAt"';
const DRILL_SITE_COLS = 'id, name, data, status, location, notes, updated_at AS "updatedAt"';
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, fallback = '') => { const s = String(v ?? '').trim(); return s || fallback; };
const prodSiteBody = (b) => {
  const name = txt(b.name);
  if (!name) throw fail(400, 'Site name is required');
  return { name, status: txt(b.status ?? b.dataStatus, 'OK'), notes: txt(b.notes) };
};
const drillSiteBody = (b) => {
  const name = txt(b.name);
  if (!name) throw fail(400, 'Site name is required');
  return { name, data: txt(b.data, '—'), status: txt(b.status, 'OK'), location: txt(b.location), notes: txt(b.notes) };
};
// Reads are available to every signed-in user so the dashboard can show site status;
// only admins can create, edit or delete site records.
r.get('/production-sites', wrap(async (q, s) => {
  const { rows } = await query(`SELECT ${PROD_SITE_COLS} FROM production_sites ORDER BY name COLLATE "C"`);
  s.json(rows);
}));
r.post('/production-sites', devOnly, wrap(async (q, s) => {
  const b = prodSiteBody(q.body);
  const { rows: [row] } = await query(
    `INSERT INTO production_sites (name, status, notes) VALUES ($1,$2,$3) RETURNING ${PROD_SITE_COLS}`,
    [b.name, b.status, b.notes]);
  log(q.user, 'PROD_SITE_CREATE'); s.status(201).json(row);
}));
r.put('/production-sites/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Site not found');
  const b = prodSiteBody(q.body);
  const { rows: [row] } = await query(
    `UPDATE production_sites SET name = $1, status = $2, notes = $3, updated_at = now() WHERE id = $4 RETURNING ${PROD_SITE_COLS}`,
    [b.name, b.status, b.notes, q.params.id]);
  if (!row) throw fail(404, 'Site not found');
  log(q.user, 'PROD_SITE_UPDATE'); s.json(row);
}));
r.delete('/production-sites/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Site not found');
  const { rowCount } = await query('DELETE FROM production_sites WHERE id = $1', [q.params.id]);
  if (!rowCount) throw fail(404, 'Site not found');
  log(q.user, 'PROD_SITE_DELETE'); s.json({ ok: true });
}));

r.get('/drilling-sites', wrap(async (q, s) => {
  const { rows } = await query(`SELECT ${DRILL_SITE_COLS} FROM drilling_sites ORDER BY name COLLATE "C"`);
  s.json(rows);
}));
r.post('/drilling-sites', devOnly, wrap(async (q, s) => {
  const b = drillSiteBody(q.body);
  const { rows: [row] } = await query(
    `INSERT INTO drilling_sites (name, data, status, location, notes) VALUES ($1,$2,$3,$4,$5) RETURNING ${DRILL_SITE_COLS}`,
    [b.name, b.data, b.status, b.location, b.notes]);
  log(q.user, 'DRILL_SITE_CREATE'); s.status(201).json(row);
}));
r.put('/drilling-sites/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Site not found');
  const b = drillSiteBody(q.body);
  const { rows: [row] } = await query(
    `UPDATE drilling_sites SET name = $1, data = $2, status = $3, location = $4, notes = $5, updated_at = now()
      WHERE id = $6 RETURNING ${DRILL_SITE_COLS}`,
    [b.name, b.data, b.status, b.location, b.notes, q.params.id]);
  if (!row) throw fail(404, 'Site not found');
  log(q.user, 'DRILL_SITE_UPDATE'); s.json(row);
}));
r.delete('/drilling-sites/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Site not found');
  const { rowCount } = await query('DELETE FROM drilling_sites WHERE id = $1', [q.params.id]);
  if (!rowCount) throw fail(404, 'Site not found');
  log(q.user, 'DRILL_SITE_DELETE'); s.json({ ok: true });
}));

// ---- Admin-managed dashboard detail rows ---------------------------------------------------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v) => {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const nonNeg = (v, label) => {
  if (v === '' || v === null || v === undefined) return 0;
  const x = Number(v);
  if (!Number.isFinite(x) || x < 0) throw fail(400, `${label} must be a non-negative number`);
  return x;
};
const PROD_CUSTOM_COLS = `id, report_date AS "reportDate", area, installation, target_tpd AS "targetTpd", production_tpd AS "productionTpd", remarks, updated_at AS "updatedAt"`;
const DRILL_CUSTOM_COLS = `id, report_date AS "reportDate", area, rig, well, well_type AS "wellType", plan_depth_m AS "planDepthM", actual_depth_m AS "actualDepthM", status, remarks, updated_at AS "updatedAt"`;
const prodCustomBody = (b) => {
  const reportDate = txt(b.reportDate || b.date), area = txt(b.area), installation = txt(b.installation);
  if (!isDate(reportDate)) throw fail(400, 'A valid report date is required');
  if (!area) throw fail(400, 'Area is required');
  if (!installation) throw fail(400, 'Installation is required');
  return {
    reportDate, area, installation,
    targetTpd: nonNeg(b.targetTpd, 'Target (TPD)'),
    productionTpd: nonNeg(b.productionTpd, 'Production (TPD)'),
    remarks: txt(b.remarks),
  };
};
const drillCustomBody = (b) => {
  const reportDate = txt(b.reportDate || b.date), area = txt(b.area), rig = txt(b.rig);
  if (!isDate(reportDate)) throw fail(400, 'A valid report date is required');
  if (!area) throw fail(400, 'Area is required');
  if (!rig) throw fail(400, 'Rig is required');
  const wellType = txt(b.wellType, 'DEVELOPMENT').toUpperCase();
  if (!['EXPLORATORY', 'DEVELOPMENT'].includes(wellType)) throw fail(400, 'Well type must be EXPLORATORY or DEVELOPMENT');
  return {
    reportDate, area, rig, well: txt(b.well), wellType,
    planDepthM: nonNeg(b.planDepthM, 'Plan depth (m)'),
    actualDepthM: nonNeg(b.actualDepthM, 'Actual depth (m)'),
    status: txt(b.status), remarks: txt(b.remarks),
  };
};
const listDate = (q) => {
  const date = String(q.query.date || today());
  if (!isDate(date)) throw fail(400, 'A valid date is required');
  return date;
};
const conflict = (e, message) => { if (e.code === '23505') return fail(409, message); return e; };

r.get('/dashboard/production-custom', devOnly, wrap(async (q, s) => {
  const { rows } = await query(
    `SELECT ${PROD_CUSTOM_COLS} FROM production_custom_rows WHERE report_date = $1 ORDER BY area COLLATE "C", installation COLLATE "C"`,
    [listDate(q)]);
  s.json(rows);
}));
r.post('/dashboard/production-custom', devOnly, wrap(async (q, s) => {
  const b = prodCustomBody(q.body ?? {});
  const { rows: [row] } = await query(
    `INSERT INTO production_custom_rows (report_date, area, installation, target_tpd, production_tpd, remarks)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${PROD_CUSTOM_COLS}`,
    [b.reportDate, b.area, b.installation, b.targetTpd, b.productionTpd, b.remarks]).catch((e) => { throw conflict(e, 'A custom row already exists for this area and installation on this date'); });
  log(q.user, 'PROD_CUSTOM_CREATE'); s.status(201).json(row);
}));
r.put('/dashboard/production-custom/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Custom row not found');
  const b = prodCustomBody(q.body ?? {});
  const { rows: [row] } = await query(
    `UPDATE production_custom_rows SET report_date = $1, area = $2, installation = $3, target_tpd = $4, production_tpd = $5, remarks = $6, updated_at = now()
      WHERE id = $7 RETURNING ${PROD_CUSTOM_COLS}`,
    [b.reportDate, b.area, b.installation, b.targetTpd, b.productionTpd, b.remarks, q.params.id]).catch((e) => { throw conflict(e, 'A custom row already exists for this area and installation on this date'); });
  if (!row) throw fail(404, 'Custom row not found');
  log(q.user, 'PROD_CUSTOM_UPDATE'); s.json(row);
}));
r.delete('/dashboard/production-custom/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Custom row not found');
  const { rowCount } = await query('DELETE FROM production_custom_rows WHERE id = $1', [q.params.id]);
  if (!rowCount) throw fail(404, 'Custom row not found');
  log(q.user, 'PROD_CUSTOM_DELETE'); s.json({ ok: true });
}));

r.get('/dashboard/drilling-custom', devOnly, wrap(async (q, s) => {
  const { rows } = await query(
    `SELECT ${DRILL_CUSTOM_COLS} FROM drilling_custom_rows WHERE report_date = $1 ORDER BY area COLLATE "C", rig COLLATE "C", well COLLATE "C"`,
    [listDate(q)]);
  s.json(rows);
}));
r.post('/dashboard/drilling-custom', devOnly, wrap(async (q, s) => {
  const b = drillCustomBody(q.body ?? {});
  const { rows: [row] } = await query(
    `INSERT INTO drilling_custom_rows (report_date, area, rig, well, well_type, plan_depth_m, actual_depth_m, status, remarks)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${DRILL_CUSTOM_COLS}`,
    [b.reportDate, b.area, b.rig, b.well, b.wellType, b.planDepthM, b.actualDepthM, b.status, b.remarks]).catch((e) => { throw conflict(e, 'A custom row already exists for this area, rig and well on this date'); });
  log(q.user, 'DRILL_CUSTOM_CREATE'); s.status(201).json(row);
}));
r.put('/dashboard/drilling-custom/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Custom row not found');
  const b = drillCustomBody(q.body ?? {});
  const { rows: [row] } = await query(
    `UPDATE drilling_custom_rows SET report_date = $1, area = $2, rig = $3, well = $4, well_type = $5,
       plan_depth_m = $6, actual_depth_m = $7, status = $8, remarks = $9, updated_at = now()
      WHERE id = $10 RETURNING ${DRILL_CUSTOM_COLS}`,
    [b.reportDate, b.area, b.rig, b.well, b.wellType, b.planDepthM, b.actualDepthM, b.status, b.remarks, q.params.id]).catch((e) => { throw conflict(e, 'A custom row already exists for this area, rig and well on this date'); });
  if (!row) throw fail(404, 'Custom row not found');
  log(q.user, 'DRILL_CUSTOM_UPDATE'); s.json(row);
}));
r.delete('/dashboard/drilling-custom/:id', devOnly, wrap(async (q, s) => {
  if (!uuidRe.test(q.params.id)) throw fail(404, 'Custom row not found');
  const { rowCount } = await query('DELETE FROM drilling_custom_rows WHERE id = $1', [q.params.id]);
  if (!rowCount) throw fail(404, 'Custom row not found');
  log(q.user, 'DRILL_CUSTOM_DELETE'); s.json({ ok: true });
}));

// ---- Admin employee account management and activity ----------------------------------------
const USER_ADMIN_COLS = `id, employee_id AS "employeeId", email, name, role, active, created_at AS "createdAt", updated_at AS "updatedAt"`;
const EMPLOYEE_ID_RE = /^[A-Za-z0-9._-]{2,40}$/;
const newPassword = (value) => {
  const password = typeof value === 'string' ? value : '';
  if (password.length < 8 || password.length > 72) throw fail(400, 'Password must be 8-72 characters');
  if (!/[a-z]/i.test(password) || !/[0-9]/.test(password)) throw fail(400, 'Password must contain at least one letter and one number');
  return password;
};
const managedAccount = async (id, actorId) => {
  if (!uuidRe.test(id)) throw fail(404, 'Account not found');
  const { rows: [u] } = await query('SELECT id, employee_id, name, role, active FROM users WHERE id = $1', [id]);
  if (!u) throw fail(404, 'Account not found');
  if (u.role === 'DEVELOPER') throw fail(400, 'Admin accounts are protected');
  if (u.id === actorId) throw fail(400, 'You cannot change your own account');
  return u;
};

r.get('/users', devOnly, wrap(async (q, s) => {
  const { rows } = await query(
    `SELECT u.id, u.employee_id AS "employeeId", u.email, u.name, u.role, u.active,
            u.created_at AS "createdAt", u.updated_at AS "updatedAt",
            (SELECT max(a.at) FROM audits a WHERE a.actor = u.employee_id AND a.action = 'LOGIN') AS "lastLoginAt",
            (SELECT count(*)::int FROM audits a WHERE a.actor = u.employee_id) AS "activityCount"
       FROM users u
      ORDER BY CASE WHEN u.role = 'DEVELOPER' THEN 0 ELSE 1 END, u.name COLLATE "C"`);
  s.json(rows);
}));

r.post('/users', devOnly, wrap(async (q, s) => {
  const b = q.body ?? {};
  const name = txt(b.name), employeeId = txt(b.employeeId), email = txt(b.email).toLowerCase();
  if (name.length < 2 || name.length > 80) throw fail(400, 'Name must be 2-80 characters');
  if (!EMPLOYEE_ID_RE.test(employeeId)) throw fail(400, 'Employee ID must be 2-40 letters, numbers, dots, dashes or underscores');
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) throw fail(400, 'Enter a valid email address');
  const password = newPassword(b.password);
  const { rows: [dup] } = await query(
    `SELECT EXISTS (SELECT 1 FROM users WHERE lower(employee_id) = lower($1)) AS "employeeId",
            EXISTS (SELECT 1 FROM users WHERE $2 <> '' AND lower(email) = lower($2)) AS email,
            EXISTS (SELECT 1 FROM users WHERE lower(name) = lower($3)) AS name`, [employeeId, email, name]);
  if (dup.employeeId) throw fail(409, 'Employee ID already exists');
  if (dup.email) throw fail(409, 'Email already exists');
  if (dup.name) throw fail(409, 'An account with that name already exists');
  const passwordHash = await hashPassword(password);
  let u;
  try {
    ({ rows: [u] } = await query(
      `INSERT INTO users (employee_id, name, email, role, password_hash, active) VALUES ($1,$2,$3,'EMPLOYEE',$4,true)
       RETURNING ${USER_ADMIN_COLS}`, [employeeId, name, email || null, passwordHash]));
  } catch (e) {
    if (e.code === '23505') throw fail(409, 'An account with those details already exists');
    throw e;
  }
  await log(q.user, 'USER_CREATE');
  s.status(201).json(u);
}));

r.patch('/users/:id/access', devOnly, wrap(async (q, s) => {
  const target = await managedAccount(q.params.id, q.user.id);
  if (typeof q.body?.active !== 'boolean') throw fail(400, 'Active must be true or false');
  const { rows: [row] } = await query(
    `UPDATE users SET active = $1, updated_at = now() WHERE id = $2 RETURNING ${USER_ADMIN_COLS}`, [q.body.active, target.id]);
  await log(q.user, q.body.active ? 'USER_ENABLE' : 'USER_DISABLE');
  s.json(row);
}));

r.post('/users/:id/reset-password', devOnly, wrap(async (q, s) => {
  const target = await managedAccount(q.params.id, q.user.id);
  const password = newPassword(q.body?.password);
  const passwordHash = await hashPassword(password);
  await query('UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1', [target.id, passwordHash]);
  await log(q.user, 'USER_RESET_PASSWORD');
  s.json({ ok: true });
}));

r.delete('/users/:id', devOnly, wrap(async (q, s) => {
  const target = await managedAccount(q.params.id, q.user.id);
  await query('DELETE FROM users WHERE id = $1', [target.id]);
  await log(q.user, 'USER_DELETE');
  s.json({ ok: true });
}));

r.get('/users/activity', devOnly, wrap(async (q, s) => {
  const days = Math.min(365, Math.max(1, Number.parseInt(q.query.days, 10) || 30));
  const cutoff = new Date(Date.now() - days * 864e5).toISOString();
  const actor = txt(q.query.actor);
  const params = [cutoff];
  let eventWhere = 'a.at >= $1';
  if (actor) { params.push(actor); eventWhere += ` AND a.actor = $${params.length}`; }
  const [{ rows: employees }, { rows: events }] = await Promise.all([
    query(
      `SELECT u.employee_id AS "employeeId", u.name, u.role, u.active,
              count(a.id)::int AS "eventCount",
              count(a.id) FILTER (WHERE a.action = 'LOGIN')::int AS "loginCount",
              count(a.id) FILTER (WHERE a.action IN ('UPLOAD', 'NEW_VERSION'))::int AS "uploadCount",
              max(a.at) AS "lastActiveAt",
              max(a.at) FILTER (WHERE a.action = 'LOGIN') AS "lastLoginAt"
         FROM users u
         LEFT JOIN audits a ON a.actor = u.employee_id AND a.at >= $1
        GROUP BY u.id
        ORDER BY CASE WHEN u.role = 'DEVELOPER' THEN 0 ELSE 1 END, u.name COLLATE "C"`, [cutoff]),
    query(
      `SELECT a.id, a.actor, coalesce(u.name, a.actor) AS "actorName", u.role, u.active,
              a.action, a.entity_id AS "entityId", a.at,
              d.report_type AS "reportType", d.report_date AS "reportDate", d.area, d.version
         FROM audits a
         LEFT JOIN users u ON u.employee_id = a.actor
         LEFT JOIN dprs d ON d.id = a.entity_id
        WHERE ${eventWhere}
        ORDER BY a.at DESC, a.id DESC
        LIMIT 300`, params),
  ]);
  s.json({ days, employees, events });
}));

r.get('/templates/:type', wrap(async (q, s) => {
  const t = q.params.type.toUpperCase(); if (!TYPES.includes(t)) throw fail(404, 'Unknown report type');
  const row = t === 'PRODUCTION' ? { installation: 'GGS-1', targetTpd: 100, productionTpd: 95 } : { rig: 'RIG-101', well: 'W-01', wellType: 'DEVELOPMENT', planDepthM: 3000, actualDepthM: 2900, status: 'Drilling' };
  const buf = await L.buildWorkbook(t, { reportDate: 'YYYY-MM-DD', area: 'AREA-A', rows: [row] });
  s.set('Content-Disposition', `attachment; filename=${t.toLowerCase()}_dpr_template.xlsx`).type('xlsx').send(buf);
}));

r.post('/dprs/preview', up.single('file'), wrap(async (q, s) => {
  const t = q.body.reportType; if (!q.file || !TYPES.includes(t)) throw fail(400, 'File and report type are required');
  const p = await L.parseWorkbook(q.file.buffer, t);
  const existingVersion = p.reportDate && p.area ? await L.latestVersion(t, p.reportDate, p.area) : 0;
  s.json({ ...p, existingVersion });
}));
r.post('/dprs', up.single('file'), wrap(async (q, s) => {
  const t = q.body.reportType; if (!q.file || !TYPES.includes(t)) throw fail(400, 'File and report type are required');
  const d = await L.createDpr({ buf: q.file.buffer, originalName: q.file.originalname, type: t, user: q.user, changeReason: (q.body.changeReason || '').trim() });
  log(q.user, d.version > 1 ? 'NEW_VERSION' : 'UPLOAD', d.id); s.status(201).json(d);
}));
r.get('/dprs', wrap(async (q, s) => {
  const { type, area, from, to, uploader, all, page = 1 } = q.query, lim = 20, w = [], p = [];
  const add = (sql, v) => { p.push(String(v)); w.push(sql.replace('?', '$' + p.length)); };
  if (type) add('report_type = ?', type);
  if (area) add('area = ?', area);
  if (from) add('report_date >= ?', from);
  if (to) add('report_date <= ?', to);
  if (uploader) add('uploaded_by_employee_id = ?', uploader === 'me' ? q.user.employeeId : uploader);
  const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
  // Filters apply first, then (unless all=1) the latest version of each (type, date, area) is kept.
  const base = all === '1'
    ? `SELECT ${L.DPR_COLS} FROM dprs ${where}`
    : `SELECT DISTINCT ON (report_type, report_date, area) ${L.DPR_COLS} FROM dprs ${where} ORDER BY report_type, report_date, area, version DESC`;
  const order = all === '1' ? 'report_date DESC, uploaded_at DESC, version DESC' : 'report_date DESC, area ASC, report_type ASC';
  const pg = Math.min(Math.max(Math.floor(+page) || 1, 1), 1e6);
  const [{ rows: [{ n }] }, { rows }] = await Promise.all([
    query(`SELECT count(*)::int AS n FROM (${base}) c`, p),
    query(`SELECT * FROM (${base}) c ORDER BY ${order} LIMIT ${lim} OFFSET ${(pg - 1) * lim}`, p),
  ]);
  s.json({ total: n, page: pg, pageSize: lim, items: rows.map(L.shape) });
}));
const find = async (id, data = true) => { const d = await L.getDpr(id, { data }); if (!d) throw fail(404, 'Report not found'); return d; };
r.get('/dprs/:id', wrap(async (q, s) => { const d = await find(q.params.id); log(q.user, 'VIEW', d.id); s.json(d); }));
r.get('/dprs/:id/versions', wrap(async (q, s) => {
  const d = await find(q.params.id, false);
  const { rows } = await query(`SELECT ${L.DPR_COLS} FROM dprs WHERE report_type = $1 AND report_date = $2 AND area = $3 ORDER BY version DESC`, [d.reportType, d.reportDate, d.area]);
  s.json(rows.map(L.shape));
}));
r.get('/dprs/:id/file', wrap(async (q, s) => { const d = await find(q.params.id, false); log(q.user, 'DOWNLOAD', d.id); s.set('Content-Disposition', `attachment; filename="${d.file.originalName.replace(/"/g, '')}"`).type('xlsx').send(L.readFile(d.file.storageKey)); }));
r.get('/dprs/:id/verify', wrap(async (q, s) => { const d = await find(q.params.id); log(q.user, 'VERIFY', d.id); s.json(L.verifyDpr(d)); }));
// Deliberately no PUT / PATCH / DELETE for /dprs (and the database triggers would refuse them anyway).

const sum = (a, k) => a.reduce((t, x) => t + (x[k] || 0), 0);
const normKey = (...parts) => parts.map((p) => String(p ?? '').trim().toLowerCase()).join('\u0000');
const mergeCustomRows = (dprRows, customRows, keyFn) => {
  const customByKey = new Map(customRows.map((c) => [keyFn(c), c]));
  const dprKeys = new Set(dprRows.map(keyFn));
  return [
    ...dprRows.map((r) => {
      const c = customByKey.get(keyFn(r));
      return c ? { ...r, ...c, custom: true } : r;
    }),
    ...customRows.filter((c) => !dprKeys.has(keyFn(c))).map((c) => ({ ...c, custom: true })),
  ];
};
r.get('/analytics/production', wrap(async (q, s) => {
  const date = dateQ(q);
  const [{ rows: dprRows }, { rows: customRows }] = await Promise.all([
    query(
      `SELECT d.area, p.installation, p.target_tpd AS "targetTpd", p.production_tpd AS "productionTpd", p.remarks
         FROM current_dprs d JOIN production_rows p ON p.dpr_id = d.id
        WHERE d.report_type = 'PRODUCTION' AND d.report_date = $1
        ORDER BY d.area COLLATE "C", p.row_no`, [date]),
    query(
      `SELECT area, installation, target_tpd AS "targetTpd", production_tpd AS "productionTpd", remarks
         FROM production_custom_rows WHERE report_date = $1`, [date]),
  ]);
  const rows = mergeCustomRows(dprRows, customRows, (x) => normKey(x.area, x.installation));
  const by = {};
  rows.forEach((x) => { const a = (by[x.area] ??= { area: x.area, target: 0, production: 0 }); a.target += x.targetTpd; a.production += x.productionTpd; });
  s.json({ date, rows, areas: Object.values(by), totalTarget: sum(rows, 'targetTpd'), totalProduction: sum(rows, 'productionTpd') });
}));
r.get('/analytics/trend', wrap(async (q, s) => {
  const from = new Date(Date.now() - Math.min(+q.query.days || 30, 365) * 864e5).toISOString().slice(0, 10);
  const { rows } = await query(
    `SELECT d.report_date AS date, sum(p.target_tpd) AS target, sum(p.production_tpd) AS production
       FROM current_dprs d JOIN production_rows p ON p.dpr_id = d.id
      WHERE d.report_type = 'PRODUCTION' AND d.report_date >= $1
      GROUP BY d.report_date ORDER BY d.report_date`, [from]);
  s.json(rows);
}));
r.get('/analytics/drilling', wrap(async (q, s) => {
  const date = dateQ(q);
  const [{ rows: dprRows }, { rows: [totals] }, { rows: customRows }] = await Promise.all([
    query(
      `SELECT d.area, r.rig, r.well, r.well_type AS "wellType", r.plan_depth_m AS "planDepthM", r.actual_depth_m AS "actualDepthM", r.status, r.remarks
         FROM current_dprs d JOIN drilling_rows r ON r.dpr_id = d.id
        WHERE d.report_type = 'DRILLING' AND d.report_date = $1
        ORDER BY d.area COLLATE "C", r.row_no`, [date]),
    query(
      `SELECT coalesce(sum(s.fy_target_m), 0) AS "fyTargetM", coalesce(sum(s.meterage_achieved_m), 0) AS "meterageAchievedM",
              coalesce(sum(s.planned_wells), 0) AS "plannedWells", coalesce(sum(s.completed_wells), 0) AS "completedWells"
         FROM current_dprs d JOIN drilling_summaries s ON s.dpr_id = d.id
        WHERE d.report_type = 'DRILLING' AND d.report_date = $1`, [date]),
    query(
      `SELECT area, rig, well, well_type AS "wellType", plan_depth_m AS "planDepthM", actual_depth_m AS "actualDepthM", status, remarks
         FROM drilling_custom_rows WHERE report_date = $1`, [date]),
  ]);
  const rows = mergeCustomRows(dprRows, customRows, (x) => normKey(x.area, x.rig, x.well));
  s.json({ date, rows, ...totals });
}));
r.get('/analytics/submissions', wrap(async (q, s) => {
  const out = [], date = dateQ(q);
  for (const type of TYPES) {
    const [{ rows: areas }, { rows: docs }] = await Promise.all([
      query('SELECT area FROM (SELECT DISTINCT area FROM dprs WHERE report_type = $1) a ORDER BY area COLLATE "C"', [type]),
      query('SELECT area, uploaded_by_name, uploaded_at, version FROM current_dprs WHERE report_type = $1 AND report_date = $2', [type, date]),
    ]);
    areas.forEach(({ area }) => { const d = docs.find((x) => x.area === area); out.push({ type, area, submitted: !!d, by: d?.uploaded_by_name, at: d?.uploaded_at, version: d?.version }); });
  }
  s.json(out);
}));
r.get('/timeline', wrap(async (q, s) => {
  const { rows } = await query(`SELECT ${L.DPR_COLS} FROM dprs ORDER BY uploaded_at DESC, version DESC LIMIT 200`);
  s.json(rows.map((d) => ({ id: d.id, at: d.uploaded_at, type: d.report_type, date: d.report_date, area: d.area, version: d.version, reason: d.change_reason ?? undefined, by: d.uploaded_by_name, employeeId: d.uploaded_by_employee_id })));
}));
export default r;
