import 'dotenv/config';
import { pool, query, applySchema } from './db.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const [employeeIdArg, emailArg] = process.argv.slice(2);
if (!employeeIdArg || !emailArg) {
  console.error('Usage: npm run set-email -- <employee_id> <email>');
  process.exit(1);
}
const employeeId = employeeIdArg.trim();
const email = emailArg.trim().toLowerCase();
if (!employeeId || !EMAIL_RE.test(email) || email.length > 254) {
  console.error('Invalid employee ID or email address');
  process.exit(1);
}

await applySchema();
try {
  const { rows } = await query(
    'UPDATE users SET email = $2, updated_at = now() WHERE lower(employee_id) = lower($1) RETURNING id',
    [employeeId, email]);
  if (!rows.length) {
    console.error(`No user found for employee ID: ${employeeId}`);
    process.exitCode = 1;
  } else {
    console.log(`Email set for ${employeeId}`);
  }
} catch (e) {
  if (e.code === '23505') console.error('That email is already in use');
  else console.error(e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
