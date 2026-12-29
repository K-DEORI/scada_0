import 'dotenv/config';
import { applySchema, pool } from './db.js';

await applySchema();
console.log('Schema applied.');
await pool.end();
