/**
 * The production build plus a record of what each chunk holds, for pnpm analyze:owner-route
 * (scripts/analyze-owner-route.mjs). Writes modules.json (per chunk: each module's gzip size) and
 * imports.json (each module's static imports) to OWNER_ROUTE_ANALYSIS_DIR, by default
 * node_modules/.cache/owner-route-analysis. Never into dist: the records hold local file paths,
 * and a publish uploads everything dist holds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { defineConfig, mergeConfig, type ConfigEnv, type Plugin } from "vite";

import base from "./vite.config";

const recordModules: Plugin = {
  name: "grogoni-record-modules",
  apply: "build",
  generateBundle(_options, bundle) {
    const modules: Record<string, Record<string, { gzip: number }>> = {};
    for (const [file, item] of Object.entries(bundle)) {
      if (item.type !== "chunk") continue;
      modules[file] = Object.fromEntries(
        Object.entries(item.modules).map(([id, info]) => [
          id,
          { gzip: info.code ? gzipSync(info.code).byteLength : 0 }
        ])
      );
    }
    const imports: Record<string, string[]> = {};
    for (const id of this.getModuleIds())
      imports[id] = [...(this.getModuleInfo(id)?.importedIds ?? [])];
    const directory =
      process.env.OWNER_ROUTE_ANALYSIS_DIR ??
      join(process.cwd(), "node_modules/.cache/owner-route-analysis");
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "modules.json"), JSON.stringify(modules));
    writeFileSync(join(directory, "imports.json"), JSON.stringify(imports));
  }
};

export default defineConfig(async (env: ConfigEnv) => {
  const resolved = typeof base === "function" ? await base(env) : base;
  return mergeConfig(resolved, { plugins: [recordModules] });
});
