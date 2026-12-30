import { describe, expect, it } from "vitest";
import { requireReleaseDatabase } from "../services/api/scripts/release-database.mjs";

const pooledUrl = "postgres://app:s3cret@ep-live-shop-pooler.us-east-2.aws.neon.tech/neondb";
const directUrl = "postgres://app:s3cret@ep-live-shop.us-east-2.aws.neon.tech/neondb";
const production = { present: true, has_shops: true, hand_applied: true };

function check(database: Partial<typeof production>, urls = { pooledUrl, directUrl }) {
  const seen = { queries: [] as string[], opened: 0, closed: 0 };
  const result = requireReleaseDatabase({
    ...urls,
    createPool: () => {
      seen.opened += 1;
      return {
        query: async (sql: string) => {
          seen.queries.push(sql);
          return { rows: [{ ...production, ...database }] };
        },
        end: async () => {
          seen.closed += 1;
        }
      };
    }
  });
  return { result, seen };
}

describe("the database an automatic release may change", () => {
  it("accepts production through its pooled and direct addresses, only reading", async () => {
    const { result, seen } = check({});
    await expect(result).resolves.toBeUndefined();
    expect(seen).toMatchObject({ opened: 2, closed: 2 });
    expect(seen.queries.every((sql) => sql.trimStart().startsWith("select"))).toBe(true);
  });

  it.each([
    ["an empty database", { present: false }, "no Grogoni data"],
    ["a new Grogoni without shops", { has_shops: false }, "no shops"],
    ["one that stopped before migration 108", { hand_applied: false }, "applied by hand"]
  ])("refuses %s", async (_name, database, reason) => {
    const { result, seen } = check(database);
    await expect(result).rejects.toThrow(reason);
    expect(seen.closed).toBe(seen.opened);
  });

  it("refuses two different databases without connecting", async () => {
    const other = directUrl.replace("ep-live-shop", "ep-other");
    const { result, seen } = check({}, { pooledUrl, directUrl: other });
    await expect(result).rejects.toThrow("different databases");
    expect(seen.opened).toBe(0);
  });

  it("names a missing or malformed address without printing it", async () => {
    await expect(check({}, { pooledUrl: " ", directUrl }).result).rejects.toThrow(
      "DATABASE_URL is not configured."
    );
    const error = await check({}, { pooledUrl, directUrl: "psql s3cret" }).result.catch(String);
    expect(error).toContain("DIRECT_DATABASE_URL is not a database address.");
    expect(error).not.toContain("s3cret");
  });
});
