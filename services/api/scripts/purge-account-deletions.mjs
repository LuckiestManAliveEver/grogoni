import { readAccountDeletionProcessors } from "../dist/cp2/account-deletion-processors.js";
import { createPostgresCp2Store } from "../dist/cp2/postgres-store.js";
import { Pool } from "pg";
import { databasePoolConfig, readDatabaseUrl } from "./database-connection.mjs";
import { requireCurrentSchema } from "./pending-migrations.mjs";
import { attachSmsErasure } from "./sms-erasure.mjs";

const databaseUrl = readDatabaseUrl();

if (databaseUrl === null) {
  console.error("DATABASE_URL or DIRECT_DATABASE_URL is required to purge expired accounts.");
  process.exit(1);
}

const processors = readAccountDeletionProcessors();
if (processors.length === 0) {
  console.error("At least one account-deletion processor is required before account purge.");
  process.exit(1);
}

const preflight = new Pool(
  databasePoolConfig(databaseUrl, { applicationName: "grogoni-purge-preflight", max: 1 })
);
try {
  await requireCurrentSchema(preflight);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
} finally {
  await preflight.end();
}

const store = await createPostgresCp2Store({
  databaseUrl,
  accountDeletionProcessors: processors
});

// SMS companion rows are outside the store; the built-in processor erases them per account.
const sms = attachSmsErasure(store, databaseUrl);

try {
  const result = await store.purgeExpiredAccountDeletions(new Date());
  await store.flush();
  console.log(JSON.stringify({ status: "ok", ...result, checkedAt: new Date().toISOString() }));
  if (result.partiallyFailed > 0) process.exitCode = 1;
} finally {
  await sms.close();
  await store.close();
}
