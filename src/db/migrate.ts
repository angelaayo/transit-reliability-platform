/**
 * Minimal forward-only migration runner.
 *
 * It applies every `migrations/NNN_*.sql` file, in filename order, that has not
 * been applied yet, and records each in a `schema_migrations` table. Each file
 * runs inside its own transaction, so a failing migration leaves the database
 * exactly as it was. Re-running is safe: already-applied files are skipped.
 *
 * Run with: `npm run db:migrate`
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./pool.js";

const MIGRATIONS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "migrations",
);

async function ensureMigrationsTable(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function appliedMigrations(): Promise<Set<string>> {
  const { rows } = await pool.query<{ filename: string }>("SELECT filename FROM schema_migrations");
  return new Set(rows.map((r) => r.filename));
}

async function migrate(): Promise<void> {
  await ensureMigrationsTable();
  const applied = await appliedMigrations();

  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  const pending = files.filter((f) => !applied.has(f));

  if (pending.length === 0) {
    console.log("No pending migrations — database is up to date.");
    return;
  }

  for (const file of pending) {
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`✓ applied ${file}`);
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(`✗ failed ${file} (rolled back): ${(err as Error).message}`);
      throw err;
    } finally {
      client.release();
    }
  }
  console.log(`Applied ${pending.length} migration(s).`);
}

migrate()
  .then(() => pool.end())
  .catch((err: unknown) => {
    console.error(`Migration run failed: ${err instanceof Error ? err.message : String(err)}`);
    void pool.end();
    process.exitCode = 1;
  });
