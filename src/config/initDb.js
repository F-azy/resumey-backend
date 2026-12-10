import { pool } from './db.js';
import * as User from '../models/user.model.js';
import * as Template from '../models/template.model.js';
import * as Purchase from '../models/purchase.model.js';
import * as Resume from '../models/resume.model.js';
import { templateSeeds } from './templateSeeds.js';
import * as Waitlist from '../models/waitlist.model.js';
import * as Otp from '../models/otp.model.js';



// Creates tables (order matters because of foreign keys) and keeps the built-in templates up to date.
export async function initDb() {
  await pool.query('SELECT 1');
  await User.createTable();
  await Template.createTable();
  await Otp.createTable();
  await Template.adoptLegacy();
  for (const seed of templateSeeds) await Template.upsertSeed(seed);
  await Purchase.createTable();
  await Resume.createTable();
  await Waitlist.createTable();
  console.log('Database ready');
}