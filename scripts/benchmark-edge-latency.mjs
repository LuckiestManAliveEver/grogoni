// Reproducible latency benchmark for the API's public, read-only routes (Phase 1 of
// docs/architecture/distributed-edge-architecture.md). It never signs in, never writes and sends
// no personal data, so it is safe to point at production.
//
//   pnpm bench:edge --base https://grogoni.com/api --runs 30
//   pnpm bench:edge --base http://127.0.0.1:8000/functions/v1/api     (pnpm edge:local)
//   pnpm bench:edge --base https://<gateway>.workers.dev/api --label gateway
//
// For each route it reports p50/p95/p99 of:
//   headers_ms  request sent -> response headers (what a phone waits before anything renders)
//   total_ms    request sent -> last body byte
//   server_ms   the API's own `Server-Timing: edge;dur=` (time inside the function)
//   network_ms  headers_ms - server_ms (DNS/TLS on the first request, then round trips and proxies)
// The first request to each route is reported separately as `cold` and left out of percentiles.
//
// Where it runs is where it measures from: a run in a US data centre says nothing about a phone
// in Nairobi. Record the vantage point with --label (for example "nairobi-safaricom-4g").
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";

const args = new Map();
for (let index = 2; index < process.argv.length; index++) {
  const name = process.argv[index];
  if (!name.startsWith("--")) continue;
  const next = process.argv[index + 1];
  args.set(name.slice(2), next === undefined || next.startsWith("--") ? "true" : next);
  if (next !== undefined && !next.startsWith("--")) index++;
}
const base = (args.get("base") ?? "").replace(/\/+$/u, "");
if (!/^https?:\/\//u.test(base)) {
  console.error(
    "Usage: pnpm bench:edge --base <api base URL> [--runs 20] [--label name] [--out file.json]"
  );
  process.exit(2);
}
const runs = Math.max(2, Math.min(500, Number(args.get("runs") ?? 20)));
const pauseMs = Math.max(0, Number(args.get("pause-ms") ?? 100));
const label = args.get("label") ?? "unlabelled";
const out = args.get("out");
const routes = (
  args.get("routes") ??
  "/health/live,/health/db,/public/marketplace-agent,/public/marketplace-ads,/public/storefronts?limit=12"
)
  .split(",")
  .map((route) => route.trim())
  .filter(Boolean);

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[rank] * 10) / 10;
}

function serverDuration(header) {
  const match = /(?:^|,\s*)edge;dur=([\d.]+)/u.exec(header ?? "");
  return match ? Number(match[1]) : null;
}

async function measure(route) {
  const started = performance.now();
  const response = await fetch(`${base}${route}`, {
    headers: { accept: "application/json", "x-request-id": randomUUID() },
    cache: "no-store"
  });
  const headersAt = performance.now();
  await response.arrayBuffer();
  const endedAt = performance.now();
  const server = serverDuration(response.headers.get("server-timing"));
  return {
    status: response.status,
    headers_ms: headersAt - started,
    total_ms: endedAt - started,
    server_ms: server,
    network_ms: server === null ? null : Math.max(0, headersAt - started - server),
    cache:
      response.headers.get("cf-cache-status") ?? response.headers.get("x-vercel-cache") ?? null,
    via: response.headers.get("x-grogoni-edge") ?? null
  };
}

function summarize(samples, key) {
  const values = samples.map((sample) => sample[key]).filter((value) => typeof value === "number");
  const sorted = values.sort((a, b) => a - b);
  return {
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    n: sorted.length
  };
}

const report = { label, base, runs, startedAt: new Date().toISOString(), routes: {} };
for (const route of routes) {
  const samples = [];
  let cold = null;
  for (let run = 0; run <= runs; run++) {
    try {
      const sample = await measure(route);
      if (run === 0) cold = sample;
      else samples.push(sample);
    } catch (error) {
      samples.push({ status: 0, error: error instanceof Error ? error.message : String(error) });
    }
    if (pauseMs > 0) await sleep(pauseMs);
  }
  const statuses = {};
  for (const sample of samples) statuses[sample.status] = (statuses[sample.status] ?? 0) + 1;
  const caches = {};
  for (const sample of samples)
    if (sample.cache) caches[sample.cache] = (caches[sample.cache] ?? 0) + 1;
  const firstError = samples.find((sample) => sample.error)?.error ?? null;
  if (firstError) console.error(`${route}: ${firstError}`);
  report.routes[route] = {
    cold,
    firstError,
    statuses,
    caches,
    headers_ms: summarize(samples, "headers_ms"),
    total_ms: summarize(samples, "total_ms"),
    server_ms: summarize(samples, "server_ms"),
    network_ms: summarize(samples, "network_ms")
  };
}
report.finishedAt = new Date().toISOString();

console.log(`\n${label}  ${base}  (${runs} warm runs per route)\n`);
console.log(
  "route".padEnd(34) + "status      headers p50/p95/p99     server p50/p95     network p50/p95"
);
for (const [route, result] of Object.entries(report.routes)) {
  const fmt = (s) => `${s.p50 ?? "-"}/${s.p95 ?? "-"}`;
  console.log(
    route.padEnd(34) +
      JSON.stringify(result.statuses).padEnd(12) +
      `${fmt(result.headers_ms)}/${result.headers_ms.p99 ?? "-"}`.padEnd(24) +
      fmt(result.server_ms).padEnd(19) +
      fmt(result.network_ms)
  );
}
if (out) {
  await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nwrote ${out}`);
}
