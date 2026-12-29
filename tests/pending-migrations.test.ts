import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  describePendingMigrations,
  findPendingMigrations,
  requireCurrentSchema
} from "../services/api/scripts/pending-migrations.mjs";

const all = readdirSync("infra/db/migrations")
  .filter((filename) => filename.endsWith(".sql"))
  .sort();
const database = (applied: string[]) => ({
  query: async () => ({ rows: applied.map((filename) => ({ filename })) })
});

describe("a database behind the code", () => {
  it("is current when every repository migration is applied", async () => {
    await expect(findPendingMigrations(database(all))).resolves.toEqual([]);
    await expect(requireCurrentSchema(database(all))).resolves.toBeUndefined();
  });

  it("names the migrations that were never applied, oldest first", async () => {
    const missing = [all[3]!, all.at(-1)!];
    const applied = all.filter((filename) => !missing.includes(filename));
    await expect(findPendingMigrations(database(applied))).resolves.toEqual(missing);
    await expect(requireCurrentSchema(database(applied))).rejects.toThrow(
      describePendingMigrations(missing)
    );
  });

  it("does not object to a database ahead of this checkout", async () => {
    await expect(
      requireCurrentSchema(database([...all, "999_later.sql"]))
    ).resolves.toBeUndefined();
  });
});
