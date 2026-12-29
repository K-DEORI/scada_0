import fs from 'fs';
import pg from 'pg';

const { Pool, types } = pg;
// Return DATE columns as plain 'YYYY-MM-DD' strings (no timezone shifting), as the API always did.
types.setTypeParser(1082, (v) => v);

export const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/dpr_portal' });
export const query = (text, params) => pool.query(text, params);

export const applySchema = async () => {
  await pool.query(fs.readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8'));
  await pool.query(fs.readFileSync(new URL('../sql/monitoring.sql', import.meta.url), 'utf8'));
  await pool.query(fs.readFileSync(new URL('../sql/accounts.sql', import.meta.url), 'utf8'));
};
