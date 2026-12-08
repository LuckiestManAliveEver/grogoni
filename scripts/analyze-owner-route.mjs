/**
 * Explains the owner-route bundle budget (scripts/check-web-bundle-budgets.mjs): which modules and
 * packages fill it, and which imports pull a given package in, so the fix is a deferral, not a
 * guess. See docs/performance/owner-route-bundle.md.
 *
 *   pnpm analyze:owner-route                      # build, then the 30 largest modules and packages
 *   pnpm analyze:owner-route --top 60             # more modules
 *   pnpm analyze:owner-route --trace libphonenumber-js   # import chains that pull it in
 *   pnpm analyze:owner-route --no-build           # reuse the last analysis build
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  isPackageModule,
  ownerRouteModules,
  ownerRoutePackages,
  staticImportChains
} from "./owner-route-analysis.mjs";

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) {
    console.error(`${name} needs a value.`);
    process.exit(2);
  }
  return value;
};
const dist = join(process.cwd(), "apps/web/dist");
// Outside dist on purpose: a publish uploads everything in dist (vite.analyze.config.ts).
const analysis = join(process.cwd(), "node_modules/.cache/owner-route-analysis");

if (!args.includes("--no-build")) {
  execFileSync(
    "pnpm",
    [
      "--filter",
      "@grogoni/web",
      "exec",
      "vite",
      "build",
      "--config",
      "vite.analyze.config.ts",
      "--logLevel",
      "error"
    ],
    {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        OWNER_ROUTE_ANALYSIS_DIR: analysis,
        VITE_API_BASE_URL: process.env.VITE_API_BASE_URL ?? "/api"
      }
    }
  );
  // Keep the manifest of the analysed build with its records: a later build into dist renames
  // chunks, and pairing its manifest with these records would silently drop modules.
  copyFileSync(join(dist, ".vite/manifest.json"), join(analysis, "manifest.json"));
}

const read = (directory, path) => JSON.parse(readFileSync(join(directory, path), "utf8"));
const manifest = read(analysis, "manifest.json");
const modules = ownerRouteModules(manifest, read(analysis, "modules.json"));
const kib = (bytes) => `${(bytes / 1024).toFixed(2).padStart(7)} KiB`;

const trace = option("--trace");
if (trace) {
  const chains = staticImportChains(read(analysis, "imports.json"), trace);
  // What actually shipped: a chain to a package Rollup tree-shook away costs nothing.
  const shipped = modules
    .filter((module) => isPackageModule(module.id, trace))
    .reduce((total, module) => total + module.gzip, 0);
  console.log(
    shipped > 0
      ? `${trace} is in the owner route: ${kib(shipped).trim()} gzip.`
      : `${trace} is not in the owner route: Rollup dropped every chain below.`
  );
  console.log(`Static import chains from the owner app to ${trace} (${chains.length}):`);
  for (const chain of chains) console.log(`  ${chain.join(" -> ")}`);
} else {
  const top = Number(option("--top") ?? 30);
  console.log(`Largest owner-route modules (gzip each, of ${modules.length}):`);
  for (const module of modules.slice(0, top)) console.log(`${kib(module.gzip)}  ${module.id}`);
  console.log("\nnpm packages in the owner route:");
  for (const item of ownerRoutePackages(modules)) console.log(`${kib(item.gzip)}  ${item.name}`);
}
