import { URL } from "node:url";
import { databasePoolConfig, describeDatabaseTarget } from "./database-connection.mjs";

/**
 * An automatic release may only touch the database the live API uses. Migration 108 is opt-in and
 * is applied by hand, so a database without it is either not production or needs its runbook first
 * (docs/local-first-cloud-audit.md). Checked before `db:migrate`, because pointed at an empty
 * database that command builds a second Grogoni there, and the deploy then hands DATABASE_URL to
 * the whole Supabase project.
 */
const handAppliedMigration = "108_local_first_runtime_cleanup.sql";

/** Host and database, whichever role or Neon pooler host the address uses. */
function location(connectionString) {
  const url = new URL(connectionString);
  const [first, ...rest] = url.hostname.toLowerCase().split(".");
  return `${[first.replace(/-pooler$/u, ""), ...rest].join(".")}:${url.port || "5432"}${url.pathname}`;
}

/** Throws unless both addresses lead to one database that is already running Grogoni. */
export async function requireReleaseDatabase({ pooledUrl, directUrl, createPool }) {
  const targets = [
    ["DATABASE_URL", pooledUrl?.trim()],
    ["DIRECT_DATABASE_URL", directUrl?.trim()]
  ];
  for (const [name, url] of targets) {
    if (!url) throw new Error(`${name} is not configured.`);
    // Never echo the value: a mistyped address can still contain the password.
    if (!URL.canParse(url)) throw new Error(`${name} is not a database address.`);
  }
  const [pooled, direct] = targets.map(([, url]) => url);
  if (location(pooled) !== location(direct)) {
    throw new Error(
      `DATABASE_URL (${describeDatabaseTarget(pooled)}) and DIRECT_DATABASE_URL ` +
        `(${describeDatabaseTarget(direct)}) are different databases. Nothing was changed.`
    );
  }
  for (const [name, url] of targets) {
    const pool = createPool(
      databasePoolConfig(url, { applicationName: "grogoni-release-check", max: 1 })
    );
    try {
      await requireRunningGrogoni(pool, `${name} (${describeDatabaseTarget(url)})`);
    } finally {
      await pool.end();
    }
  }
}

async function requireRunningGrogoni(pool, target) {
  const { rows: tables } = await pool.query(
    `select to_regclass('grogoni_schema_migrations') is not null
        and to_regclass('cp2_businesses') is not null as present`
  );
  if (!tables[0]?.present) {
    throw new Error(`${target} has no Grogoni data, so it is not production. Nothing was changed.`);
  }
  const { rows } = await pool.query(
    `select exists (select 1 from grogoni_schema_migrations where filename = $1) as hand_applied,
            exists (select 1 from cp2_businesses) as has_shops`,
    [handAppliedMigration]
  );
  if (!rows[0]?.has_shops) {
    throw new Error(`${target} has no shops, so it is not production. Nothing was changed.`);
  }
  if (!rows[0]?.hand_applied) {
    throw new Error(
      `${target} does not have ${handAppliedMigration}, which is applied by hand ` +
        "(docs/local-first-cloud-audit.md). Nothing was changed."
    );
  }
}
