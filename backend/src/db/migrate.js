// Light migration runner — applies anything in src/db/migrations/*.sql
// that hasn't already been recorded in the _migrations table. Each
// migration runs in its own transaction; failure aborts boot.
//
// init.sql / 002-auth.sql / 003-ratings-unique.sql still ship via
// docker-entrypoint-initdb.d for fresh volumes. New incremental work
// goes here, not into init.sql.
//
// Convention: src/db/migrations/NNN-short-description.sql, NNN zero-padded.

import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export async function runMigrations(pool, log = console) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT NOW()
    )
  `);

  const dir = fileURLToPath(new URL('./migrations/', import.meta.url));
  let files;
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  if (files.length === 0) return;

  const { rows } = await pool.query('SELECT filename FROM _migrations');
  const applied = new Set(rows.map((r) => r.filename));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(dir, file), 'utf-8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      log.info?.({ migration: file }, 'migration applied') ?? log.log?.(`[migrate] applied ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${err.message}`);
    } finally {
      client.release();
    }
  }
}
