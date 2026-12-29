import { readdir } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";

const migrationsDir = fileURLToPath(new URL("../../../infra/db/migrations", import.meta.url));

/** The repository's migrations that this database has not applied, oldest first. */
export async function findPendingMigrations(pool, directory = migrationsDir) {
  const known = (await readdir(directory)).filter((filename) => filename.endsWith(".sql")).sort();
  const { rows } = await pool.query("select filename from grogoni_schema_migrations");
  const applied = new Set(rows.map((row) => row.filename));
  return known.filter((filename) => !applied.has(filename));
}

/** What is wrong and what to do about it; without this the first symptom is a bare 42P01. */
export function describePendingMigrations(pending) {
  return (
    `The database is behind this code: ${pending.length} migration(s) not applied ` +
    `(${pending.join(", ")}). Run "pnpm db:migrate" against it, then deploy the API ` +
    `(deployment.md, "Release order").`
  );
}

/** Stops a maintenance job before it reads tables the database does not have yet. */
export async function requireCurrentSchema(pool) {
  const pending = await findPendingMigrations(pool);
  if (pending.length > 0) throw new Error(describePendingMigrations(pending));
}
