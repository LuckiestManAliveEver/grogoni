/**
 * Attaches the SMS gateway companion's erasure to a CP2 store for the purge scripts
 * (purge-account-deletions.mjs, purge-shop-deletions.mjs), which the scheduled GitHub workflow
 * runs against production. Mirrors the Edge purge job: always PostgreSQL-backed, whatever
 * SMS_GATEWAY_ENABLED says, because a shop may have connected while it was on. Upstream cleanup
 * needs SMS_GATEWAY_CREDENTIAL_KEY (or AUTH_TOKEN_ENCRYPTION_KEY); without it a live connection
 * stays pending rather than being erased with its webhooks left at the gateway
 * (docs/messaging/android-sms-gateway/security.md#erasure).
 */
import { createRequire } from "node:module";
import {
  SmsGatewayService,
  createPostgresSmsGatewayRepository,
  readSmsGatewayConfig,
  smsGatewayDatabaseFromPool
} from "../dist/messaging/sms-gateway/index.js";
import { databasePoolConfig } from "./database-connection.mjs";

const require = createRequire(import.meta.url);

export function attachSmsErasure(store, databaseUrl, options = {}) {
  const { Pool } = require("pg");
  const pool = options.pool ?? new Pool({ ...databasePoolConfig(databaseUrl), max: 2 });
  const service = new SmsGatewayService({
    config: readSmsGatewayConfig(options.environment ?? process.env),
    repository: createPostgresSmsGatewayRepository(smsGatewayDatabaseFromPool(pool)),
    // Never fall back to the local development key against production data.
    production: true
  });
  store.attachSmsCompanion(service);
  store.beginSmsErasureRun();
  return {
    service,
    async close() {
      store.endSmsErasureRun();
      if (options.pool === undefined) await pool.end();
    }
  };
}
