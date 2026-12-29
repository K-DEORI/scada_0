import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import routes from './routes.js';
import { pool, applySchema } from './db.js';
import { startSimulator } from './monitoring/simulator.js';
import { ensureReady as initAlarms } from './monitoring/alarms.js';

const jwtSecret = process.env.JWT_SECRET || '';
if (jwtSecret.length < 32) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to start: JWT_SECRET must be at least 32 characters in production');
    process.exit(1);
  }
  console.warn('Warning: JWT_SECRET is shorter than 32 characters. Set a long random secret.');
}
const app = express();
app.use(helmet(), cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }), express.json(), cookieParser());
app.get('/api/health', (q, s) => s.json({ ok: true }));
app.use('/api', routes);
// Postgres codes: 23505 unique violation (concurrent upload of the same version), 22xxx bad input (malformed id/date).
app.use((e, q, s, n) => {
  const dup = e.code === '23505', badInput = /^22/.test(e.code || '') || e.name === 'MulterError';
  const st = e.status || (dup ? 409 : badInput ? 400 : 500);
  if (st === 500) console.error(e);
  const msg = st === 500 ? 'Something went wrong' : dup ? 'A report already exists for this date and area. Reload and upload it as a new version.' : e.code ? 'Invalid request' : e.message;
  s.status(st).json({ error: msg, errors: e.errors, existingVersion: e.existingVersion });
});
try { await pool.query('SELECT 1'); }
catch (e) { console.error(`Cannot reach PostgreSQL (check DATABASE_URL and run "npm run migrate"): ${e.message}`); process.exit(1); }
try { await applySchema(); } catch (e) { console.error(`Schema apply warning: ${e.message}`); }
try { await startSimulator(); await initAlarms(); } catch (e) { console.error(`Monitoring simulator failed to start: ${e.message}`); }
const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
