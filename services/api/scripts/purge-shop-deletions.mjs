import { createPostgresCp2Store } from "../dist/cp2/postgres-store.js";
import { Pool } from "pg";
import { databasePoolConfig, readDatabaseUrl } from "./database-connection.mjs";
import { requireCurrentSchema } from "./pending-migrations.mjs";
import { attachSmsErasure } from "./sms-erasure.mjs";

const databaseUrl = readDatabaseUrl();

if (databaseUrl === null) {
  console.error("DATABASE_URL or DIRECT_DATABASE_URL is required to purge expired shops.");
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

const store = await createPostgresCp2Store({ databaseUrl });

const sms = attachSmsErasure(store, databaseUrl);

try {
  const now = new Date();
  const purged = store.purgeExpiredShopDeletions(now);
  await store.flush();
  // After the purge is saved: erases SMS companion rows of every PURGED shop, idempotently, so a
  // failure here is caught up by the next run and never undoes the purge.
  let smsShopErasure;
  try {
    smsShopErasure = await store.purgeSmsCompanionDataForPurgedShops(now);
  } catch (error) {
    smsShopErasure = "failed";
    console.error(
      JSON.stringify({
        status: "sms_erasure_failed",
        error: error instanceof Error ? error.message : String(error)
      })
    );
    process.exitCode = 1;
  }
  console.log(
    JSON.stringify({ status: "ok", purged, smsShopErasure, checkedAt: new Date().toISOString() })
  );
} finally {
  await sms.close();
  await store.close();
}
