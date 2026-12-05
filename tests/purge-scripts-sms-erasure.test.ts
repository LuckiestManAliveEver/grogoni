import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

/**
 * The scheduled GitHub workflow purges production through these scripts, not the in-process
 * runners. Each must attach the SMS companion erasure (scripts/sms-erasure.mjs), or a purge marks
 * accounts deleted while their sms_* rows and gateway webhooks remain.
 */
const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

describe("production purge scripts erase SMS companion data", () => {
  it("the account purge attaches the erasure before purging and closes it after", async () => {
    const script = await read("services/api/scripts/purge-account-deletions.mjs");
    expect(script).toContain('import { attachSmsErasure } from "./sms-erasure.mjs";');
    const attach = script.indexOf("attachSmsErasure(store, databaseUrl)");
    expect(attach).toBeGreaterThan(-1);
    expect(attach).toBeLessThan(script.indexOf("store.purgeExpiredAccountDeletions("));
    expect(script).toContain("await sms.close();");
  });

  it("the shop purge attaches the erasure and sweeps purged shops after saving", async () => {
    const script = await read("services/api/scripts/purge-shop-deletions.mjs");
    expect(script).toContain("attachSmsErasure(store, databaseUrl)");
    const flush = script.indexOf("await store.flush();");
    const sweep = script.indexOf("store.purgeSmsCompanionDataForPurgedShops(now)");
    expect(sweep).toBeGreaterThan(flush);
    expect(script).toContain("await sms.close();");
  });

  it("the helper is always PostgreSQL-backed and never uses the development key", async () => {
    const helper = await read("services/api/scripts/sms-erasure.mjs");
    expect(helper).toContain(
      "createPostgresSmsGatewayRepository(smsGatewayDatabaseFromPool(pool))"
    );
    expect(helper).toContain("production: true");
    expect(helper).toContain("store.beginSmsErasureRun();");
    expect(helper).toContain("store.endSmsErasureRun();");
  });

  it("the workflow gives both purge jobs the SMS credential key", async () => {
    const workflow = await read(".github/workflows/scheduled-maintenance.yml");
    const key = "SMS_GATEWAY_CREDENTIAL_KEY: ${{ secrets.SMS_GATEWAY_CREDENTIAL_KEY }}";
    const shop = workflow.slice(
      workflow.indexOf("  shop-purge:"),
      workflow.indexOf("  account-purge:")
    );
    const account = workflow.slice(
      workflow.indexOf("  account-purge:"),
      workflow.indexOf("  db-health:")
    );
    expect(shop).toContain(key);
    expect(account).toContain(key);
  });
});
