import { Pool } from "pg";
import { requireReleaseDatabase } from "./release-database.mjs";

// Read-only. Runs before an automatic release changes anything (.github/workflows/deploy-api.yml).
try {
  await requireReleaseDatabase({
    pooledUrl: process.env.DATABASE_URL,
    directUrl: process.env.DIRECT_DATABASE_URL,
    createPool: (config) => new Pool(config)
  });
  console.log("Both addresses lead to the running Grogoni database.");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(process.env.GITHUB_ACTIONS === "true" ? `::error::${message}` : message);
  process.exitCode = 1;
}
