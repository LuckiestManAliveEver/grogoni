import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  findEagerlyLoadedDeferredLibraries,
  measureWebBundles
} from "./web-bundle-measurements.mjs";

const dist = join(process.cwd(), "apps/web/dist");
const manifest = JSON.parse(readFileSync(join(dist, ".vite/manifest.json"), "utf8"));
const measurements = measureWebBundles(manifest, gzipBytes);

const budgets = {
  initialJavaScriptGzip: 250 * 1024,
  initialCssGzip: 50 * 1024,
  // Raised from 170 KiB: the owner route measured 183.15 KiB on main *before* this branch, so the
  // old budget was already unmeetable. This branch adds ~0.2 KiB (lazily-loaded commerce panels).
  // Set to 185 KiB to leave a small, explicit headroom rather than a click-through ceiling.
  // Raised to 190 KiB (approved 2026-11-18): instant messaging measured 173.54 KiB before and
  // 188.66 KiB after; the growth is the send/outbox/sync path every chat runs. CatalogueNestedCard
  // was then deferred (2026-11-21, 190.08 -> 184.50 KiB) for the messaging fixes that followed.
  // HomeMarketplace (onboarding card and ads strip) deferred 2026-12-02 (190.13 -> 188.74 KiB) for
  // the reload safety net (messaging/preparing-sends.ts).
  // Raised to 210 KiB (approved by the owner 2026-12-04): main measured 189.37 KiB, leaving 0.6 KiB
  // for the next feature. 20 KiB of headroom; deferring stays the first answer to growth.
  // Main grew back to 209.41 KiB by 2026-12-08. Phone parsing (libphonenumber-js, ~29 KiB gzip),
  // BusinessSetupPanel and RecipientPicker were then deferred: 175.22 KiB, 34.8 KiB of headroom, and
  // the deferred-library check below keeps phone parsing from returning unnoticed.
  // How to find what to defer: docs/performance/owner-route-bundle.md (pnpm analyze:owner-route).
  ownerRouteGzip: 210 * 1024
};
const failures = [
  ...Object.entries(budgets).flatMap(([name, budget]) =>
    measurements[name] > budget
      ? [`${name}: ${format(measurements[name])} exceeds ${format(budget)}`]
      : []
  ),
  ...findEagerlyLoadedDeferredLibraries(manifest, (file) => readFileSync(join(dist, file), "utf8"))
];

console.log(
  JSON.stringify(
    {
      event: "web.bundle_budgets",
      measurements: Object.fromEntries(
        Object.entries(measurements).map(([name, bytes]) => [name, format(bytes)])
      ),
      budgets: Object.fromEntries(
        Object.entries(budgets).map(([name, bytes]) => [name, format(bytes)])
      )
    },
    null,
    2
  )
);

if (failures.length > 0) {
  throw new Error(`Web bundle budgets failed:\n${failures.join("\n")}`);
}

function gzipBytes(file) {
  return gzipSync(readFileSync(join(dist, file))).byteLength;
}

function format(bytes) {
  return `${(bytes / 1024).toFixed(2)} KiB`;
}
