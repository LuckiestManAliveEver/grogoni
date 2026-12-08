/**
 * What is in the owner route, and why (scripts/analyze-owner-route.mjs). Pure functions over the
 * build's manifest, its per-chunk module sizes and its static import graph, so they can be tested
 * against fixtures. The owner route is measured as in web-bundle-measurements.mjs.
 */
import { ownerRouteJavaScriptFiles } from "./web-bundle-measurements.mjs";

/** Shortens a module id to the part a person reads: the source path or the package path. */
export function shortModuleId(id) {
  return id.replace(
    /^.*?(apps\/web\/src\/|packages\/[^/]+\/|node_modules\/\.pnpm\/[^/]+\/node_modules\/)/u,
    "$1"
  );
}

/**
 * Every module in the owner route with its gzip size, largest first. The manifest and the records
 * must come from the same build: a file the records do not know means they do not, and is refused
 * rather than counted as empty.
 */
export function ownerRouteModules(manifest, modulesByChunk) {
  const files = ownerRouteJavaScriptFiles(manifest);
  const unknown = files.filter((file) => modulesByChunk[file] === undefined);
  if (unknown.length > 0) {
    throw new Error(
      `The module records are from another build (no record of ${unknown.join(", ")}). Run pnpm analyze:owner-route without --no-build.`
    );
  }
  return files
    .flatMap((file) =>
      Object.entries(modulesByChunk[file]).map(([id, size]) => ({
        file,
        id: shortModuleId(id),
        gzip: size.gzip
      }))
    )
    .sort((left, right) => right.gzip - left.gzip);
}

/** Owner-route gzip per npm package, largest first. Per-module gzip overstates the chunk total. */
export function ownerRoutePackages(modules) {
  const totals = new Map();
  for (const module of modules) {
    const name = module.id.match(
      /^node_modules\/\.pnpm\/[^/]+\/node_modules\/((?:@[^/]+\/)?[^/]+)/u
    )?.[1];
    if (name) totals.set(name, (totals.get(name) ?? 0) + module.gzip);
  }
  return [...totals].map(([name, gzip]) => ({ name, gzip })).sort((a, b) => b.gzip - a.gzip);
}

/** Whether a module id belongs to the npm package `name` (exactly: "react" is not "react-dom"). */
export function isPackageModule(id, name) {
  return id.includes(`node_modules/${name}/`);
}

/**
 * The shortest static import chain from the owner app to each first-party module that imports the
 * npm package `target` directly. These are the imports to make lazy.
 */
export function staticImportChains(
  graph,
  target,
  startSuffix = "apps/web/src/GrogoniApplication.tsx"
) {
  const start = Object.keys(graph).find((id) => id.endsWith(startSuffix));
  if (!start) throw new Error(`The import graph has no ${startSuffix}.`);
  const parent = new Map([[start, null]]);
  const queue = [start];
  const importers = [];
  while (queue.length > 0) {
    const id = queue.shift();
    for (const next of graph[id] ?? []) {
      if (isPackageModule(next, target)) {
        if (!id.includes("node_modules") && !importers.includes(id)) importers.push(id);
        continue;
      }
      if (parent.has(next)) continue;
      parent.set(next, id);
      queue.push(next);
    }
  }
  return importers.map((importer) => {
    const chain = [];
    for (let at = importer; at !== null; at = parent.get(at)) chain.unshift(shortModuleId(at));
    return chain;
  });
}
