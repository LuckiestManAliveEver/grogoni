import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { URL } from "node:url";
import { readFile } from "node:fs/promises";
import { checkEdgeUploadBudget, measureEdgeUpload } from "./edge-api-upload.mjs";
import { edgeBundleBanner } from "./edge-bundle-banner.mjs";
execFileSync(
  process.execPath,
  [fileURLToPath(new URL("./build-seed-catalogue.mjs", import.meta.url)), "--check"],
  { stdio: "inherit" }
);
// The Edge runtime matches routes against this build-time list instead of registering the whole
// API at every isolate start (services/api/src/edge-route-inventory.ts). Regenerate it so a
// deployment always carries the routes it was built with.
execFileSync(
  process.execPath,
  [
    "--import",
    "tsx",
    fileURLToPath(new URL("./generate-edge-route-inventory.ts", import.meta.url))
  ],
  { stdio: "inherit" }
);
const require = createRequire(import.meta.url);
const viteRequire = createRequire(require.resolve("vite"));
const { build } = viteRequire("esbuild");
const apiRequire = createRequire(
  fileURLToPath(new URL("../services/api/package.json", import.meta.url))
);
const pdfRequire = createRequire(apiRequire.resolve("pdf-parse"));
const pdfBrowserEntry = fileURLToPath(
  new URL("../web/pdf-parse.es.js", pathToFileURL(apiRequire.resolve("pdf-parse")))
);
const pdfjsVersion = JSON.parse(
  await readFile(pdfRequire.resolve("pdfjs-dist/package.json"), "utf8")
).version;
const banner = edgeBundleBanner(pdfjsVersion);
const externalPackages = new Map([
  ["fastify", "npm:fastify@5.9.0"],
  ["@simplewebauthn/server", "npm:@simplewebauthn/server@13.3.2"],
  ["@fastify/websocket", "npm:@fastify/websocket@11.3.0"],
  ["pg", "npm:pg@8.22.0"],
  ["mammoth", "npm:mammoth@1.12.0"],
  ["libphonenumber-js", "npm:libphonenumber-js@1.13.9"],
  ["libphonenumber-js/max", "npm:libphonenumber-js@1.13.9/max"],
  // Pure JS with no dependencies (so no floating transitive ranges), resolved by Supabase like the
  // packages above. Keeping its ~112 KB out of the upload gives the intermittent 413 more room.
  ["yaml", "npm:yaml@2.9.0"],
  // Same reasoning: no dependencies, ~185 KB minified, imported only by the agent runtime
  // packages (pinned to the version in pnpm-lock.yaml). Every subpath they use is listed.
  ["typebox", "npm:typebox@1.3.7"],
  ["typebox/compile", "npm:typebox@1.3.7/compile"],
  ["typebox/guard", "npm:typebox@1.3.7/guard"],
  ["typebox/value", "npm:typebox@1.3.7/value"]
]);
await build({
  entryPoints: [
    fileURLToPath(new URL("../services/api/src/edge-domain-routes.ts", import.meta.url))
  ],
  outfile: fileURLToPath(new URL("../supabase/functions/api/domain-bundle.mjs", import.meta.url)),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "es2022",
  minify: true,
  // Write “…”, — and the like as themselves (2-3 bytes) and not as six-byte \u escapes.
  charset: "utf8",
  banner: { js: banner },
  plugins: [
    {
      name: "deno-npm-dependencies",
      setup(builder) {
        builder.onResolve(
          {
            filter:
              /^(@simplewebauthn\/server|fastify|@fastify\/websocket|pg|mammoth|pdf-parse|libphonenumber-js(?:\/max)?|yaml|typebox(?:\/(?:compile|guard|value))?)$/
          },
          (args) => ({
            // Avoid shipping native canvas binaries to Edge for PDF text extraction.
            path: args.path === "pdf-parse" ? pdfBrowserEntry : externalPackages.get(args.path),
            external: args.path !== "pdf-parse"
          })
        );
      }
    }
  ],
  logLevel: "info"
});
const domainBundle = await readFile(
  new URL("../supabase/functions/api/domain-bundle.mjs", import.meta.url),
  "utf8"
);
if (!domainBundle.startsWith(banner))
  throw new Error("The Edge bundle must start with the Edge runtime banner.");
await build({
  entryPoints: [pdfRequire.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")],
  outfile: fileURLToPath(new URL("../supabase/functions/api/pdf-worker.mjs", import.meta.url)),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "es2022",
  minify: true,
  logLevel: "info"
});
const upload = checkEdgeUploadBudget(
  await measureEdgeUpload(fileURLToPath(new URL("../supabase/functions/api", import.meta.url)))
);
console.log(upload.message);
if (!upload.ok)
  throw new Error(
    `${upload.message} Externalize a dependency or shrink the bundle before deploying.`
  );
