import 'dotenv/config';
import { pool } from '../db.js';
import { seedReference } from './reference-data.js';

const counts = await seedReference();
console.log(`Reference data seeded (idempotent): ${counts.sites} sites, ${counts.facilities} facilities, ${counts.rigs} rigs, ${counts.scadaGroups} SCADA groups, ${counts.parameters} parameter definitions.`);
await pool.end();
