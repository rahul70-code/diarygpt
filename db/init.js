/**
 * Database initializer.
 *
 * SQLite (local): schema is applied automatically on first adapter connection.
 *   node db/init.js
 *
 * PostgreSQL (cloud): schema.sql must be applied with psql (requires superuser
 * to CREATE EXTENSION). Run:
 *   psql $DATABASE_URL -f db/schema.sql
 *
 * Set STORAGE_MODE=cloud in .env to switch backends.
 */
import dotenv from 'dotenv';
dotenv.config();

const mode = process.env.STORAGE_MODE || 'local';

if (mode === 'cloud') {
  // schema.sql is idempotent (IF NOT EXISTS everywhere), so this is safe on every start.
  // Needs a role allowed to CREATE EXTENSION vector (the project owner on Neon/Supabase is).
  const { readFileSync } = await import('fs');
  const { default: pool } = await import('./connection.js');
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf-8');
  try {
    await pool.query(schema);
    console.log('PostgreSQL schema applied (idempotent).');
  } catch (err) {
    console.error('Failed to apply PostgreSQL schema:', err.message);
    console.error('Check DATABASE_URL and that the pgvector extension is available.');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
} else {
  // Importing the sqlite adapter triggers getDb() which applies the schema.
  const { query } = await import('./adapters/sqlite.js');
  await query('SELECT 1');

  const dbPath = process.env.SQLITE_PATH || './data/diary.db';
  console.log(`SQLite database initialised at: ${dbPath}`);
  console.log('Schema applied (idempotent — safe to run multiple times).');
}
