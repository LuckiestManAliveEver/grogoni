import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ownerRouteModules,
  ownerRoutePackages,
  shortModuleId,
  isPackageModule,
  staticImportChains
} from "../scripts/owner-route-analysis.mjs";

const root = "/repo/";
const app = (path: string) => `${root}apps/web/src/${path}`;
const pkg = (name: string, path: string) =>
  `${root}node_modules/.pnpm/${name.replace("/", "+")}@1.0.0/node_modules/${name}/${path}`;

const manifest = {
  "src/main.tsx": { file: "assets/entry.js", isEntry: true, imports: ["_shared"] },
  _shared: { file: "assets/shared.js" },
  "src/GrogoniApplication.tsx": {
    file: "assets/owner.js",
    name: "GrogoniApplication",
    imports: ["_shared", "_sibling"],
    dynamicImports: ["_lazy"]
  },
  _sibling: { file: "assets/sibling.js" },
  _lazy: { file: "assets/lazy.js" }
};

const modulesByChunk = {
  "assets/entry.js": { [app("main.tsx")]: { gzip: 500 } },
  "assets/shared.js": { [app("shared.ts")]: { gzip: 400 } },
  "assets/owner.js": {
    [app("GrogoniApplication.tsx")]: { gzip: 300 },
    [pkg("@simplewebauthn/browser", "esm/index.js")]: { gzip: 120 }
  },
  "assets/sibling.js": {
    [pkg("@simplewebauthn/browser", "esm/methods/start.js")]: { gzip: 80 },
    [app("PhoneField.tsx")]: { gzip: 50 }
  },
  "assets/lazy.js": { [pkg("libphonenumber-js", "metadata.min.json.js")]: { gzip: 999 } }
};

describe("owner route analysis", () => {
  it("lists the owner route's own modules, largest first, without the initial page or lazy chunks", () => {
    expect(ownerRouteModules(manifest, modulesByChunk)).toEqual([
      { file: "assets/owner.js", id: "apps/web/src/GrogoniApplication.tsx", gzip: 300 },
      {
        file: "assets/owner.js",
        id: "node_modules/.pnpm/@simplewebauthn+browser@1.0.0/node_modules/@simplewebauthn/browser/esm/index.js",
        gzip: 120
      },
      {
        file: "assets/sibling.js",
        id: "node_modules/.pnpm/@simplewebauthn+browser@1.0.0/node_modules/@simplewebauthn/browser/esm/methods/start.js",
        gzip: 80
      },
      { file: "assets/sibling.js", id: "apps/web/src/PhoneField.tsx", gzip: 50 }
    ]);
  });

  // A rebuild renames hashed chunks: records from an older build would match none of them and
  // report a near-empty route, or a package as absent when it ships.
  it("refuses records from another build instead of dropping the chunks it cannot match", () => {
    const olderBuild: Record<string, Record<string, { gzip: number }>> = { ...modulesByChunk };
    delete olderBuild["assets/sibling.js"];
    expect(() => ownerRouteModules(manifest, olderBuild)).toThrow(
      /another build \(no record of assets\/sibling\.js\)/u
    );
  });

  it("reads the manifest saved with the records, not whatever dist holds now", () => {
    const script = readFileSync("scripts/analyze-owner-route.mjs", "utf8");
    expect(script).toContain(
      'copyFileSync(join(dist, ".vite/manifest.json"), join(analysis, "manifest.json"))'
    );
    expect(script).toContain('const manifest = read(analysis, "manifest.json");');
  });

  it("adds up npm packages, scoped names included", () => {
    expect(ownerRoutePackages(ownerRouteModules(manifest, modulesByChunk))).toEqual([
      { name: "@simplewebauthn/browser", gzip: 200 }
    ]);
  });

  it("names the import chains that pull a package in, shortest first, one per importer", () => {
    const graph = {
      [app("GrogoniApplication.tsx")]: [app("hooks/useInbox.ts"), app("Setup.tsx")],
      [app("hooks/useInbox.ts")]: [app("recipient.ts"), app("Setup.tsx")],
      [app("Setup.tsx")]: [pkg("libphonenumber-js", "index.js")],
      [app("recipient.ts")]: [pkg("libphonenumber-js", "index.js")],
      [pkg("libphonenumber-js", "index.js")]: [pkg("libphonenumber-js", "metadata.js")]
    };
    expect(staticImportChains(graph, "libphonenumber-js")).toEqual([
      ["apps/web/src/GrogoniApplication.tsx", "apps/web/src/Setup.tsx"],
      [
        "apps/web/src/GrogoniApplication.tsx",
        "apps/web/src/hooks/useInbox.ts",
        "apps/web/src/recipient.ts"
      ]
    ]);
  });

  it("traces the named package only, not every package whose name contains it", () => {
    const graph = {
      [app("GrogoniApplication.tsx")]: [app("main.tsx"), app("render.tsx")],
      [app("main.tsx")]: [pkg("react", "index.js")],
      [app("render.tsx")]: [pkg("react-dom", "client.js")]
    };
    expect(staticImportChains(graph, "react")).toEqual([
      ["apps/web/src/GrogoniApplication.tsx", "apps/web/src/main.tsx"]
    ]);
    expect(isPackageModule(pkg("@simplewebauthn/browser", "x.js"), "@simplewebauthn/browser")).toBe(
      true
    );
    expect(isPackageModule(pkg("react-dom", "client.js"), "react")).toBe(false);
  });

  it("refuses a graph without the owner app instead of reporting nothing", () => {
    expect(() => staticImportChains({}, "libphonenumber-js")).toThrow(/GrogoniApplication/u);
  });

  it("shortens workspace package ids too", () => {
    expect(shortModuleId(`${root}packages/shared-types/dist/phone-number.js`)).toBe(
      "packages/shared-types/dist/phone-number.js"
    );
  });
});
