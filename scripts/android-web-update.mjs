// Publishes a build of apps/web to installed Android apps: docs/android/live-web-updates.md.
//   pack --dist apps/web/dist --out DIR --build-id SHA    (no secrets: zips and an unsigned list)
//   sign --dir DIR --base-url URL                         (key in ANDROID_WEB_SIGNING_KEY)
// sign uses Node built-ins only, so the key is never in a process that ran an installed package.
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  createSign,
  createVerify
} from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
// Tens of megabytes that rarely change: a zip of their own, which phones seldom need.
const heavyDirectories = ["tesseract/", "voice-vad/"];
const safePath = /^[A-Za-z0-9_@-][A-Za-z0-9._@-]*(\/[A-Za-z0-9_@-][A-Za-z0-9._@-]*)*$/u;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function filesUnder(directory, prefix = "") {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = `${prefix}${entry.name}`;
    // Vite's manifest directory is not part of the application.
    if (entry.name.startsWith(".")) return [];
    return entry.isDirectory() ? filesUnder(directory, `${path}/`) : [path];
  });
}

export function pack({ dist, out, buildId }) {
  if (!/^[0-9a-f]{40}$/u.test(buildId)) throw new Error("--build-id must be a commit.");
  const paths = filesUnder(dist).sort();
  const unsafe = paths.find((path) => !safePath.test(path));
  if (unsafe) throw new Error(`The app would refuse this file name: ${unsafe}`);
  if (!paths.includes("index.html")) throw new Error("Build the web app first.");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const heavy = (path) => heavyDirectories.some((directory) => path.startsWith(directory));
  const parts = [
    ["app", paths.filter((path) => !heavy(path))],
    ["static", paths.filter(heavy)]
  ].map(([name, included]) => {
    const files = Object.fromEntries(
      included.map((path) => {
        const bytes = readFileSync(join(dist, path));
        // Zips record times: without this, the same files would make a different zip each build.
        utimesSync(join(dist, path), 1_000_000_000, 1_000_000_000);
        return [path, { sha256: sha256(bytes), bytes: bytes.length }];
      })
    );
    const zip = resolve(out, `${name}.zip`);
    execFileSync("zip", ["-q", "-X", "-9", zip, ...included], {
      cwd: dist,
      env: { ...process.env, TZ: "UTC" }
    });
    // Named by its bytes, so an unchanged part is published once and a name never changes meaning.
    const asset = `${name}-${sha256(readFileSync(zip)).slice(0, 32)}.zip`;
    renameSync(zip, join(out, asset));
    return { asset, files };
  });
  writeFileSync(join(out, "unsigned.json"), JSON.stringify({ buildId, parts }));
}

export function sign({ dir, baseUrl, privateKey, config, now = Date.now() }) {
  const { buildId, parts } = JSON.parse(readFileSync(join(dir, "unsigned.json"), "utf8"));
  if (!/^[0-9a-f]{40}$/u.test(buildId)) throw new Error("Invalid build.");
  const payload = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      sequence: Math.floor(now / 1000),
      buildId,
      minHostVersionCode: config.minHostVersionCode,
      parts: parts.map(({ asset, files }) => {
        if (!/^(app|static)-[0-9a-f]{32}\.zip$/u.test(asset)) throw new Error("Invalid part.");
        const zip = readFileSync(join(dir, asset));
        return { url: `${baseUrl}/${asset}`, sha256: sha256(zip), bytes: zip.length, files };
      })
    })
  );
  const signature = createSign("SHA256").update(payload).sign(createPrivateKey(privateKey));
  const publicKey = createPublicKey({
    key: Buffer.from(config.publicKey, "base64"),
    format: "der",
    type: "spki"
  });
  // Every installed app would refuse it.
  if (!createVerify("SHA256").update(payload).verify(publicKey, signature))
    throw new Error("The signing key does not match config/android-web-update.json.");
  const envelope = Buffer.concat([Buffer.from(`${signature.toString("hex")}\n`), payload]);
  if (envelope.length > 1_000_000)
    throw new Error("The update list is larger than the app accepts.");
  writeFileSync(join(dir, "web-update"), envelope);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      dist: { type: "string", default: "apps/web/dist" },
      out: { type: "string" },
      "build-id": { type: "string" },
      dir: { type: "string" },
      "base-url": { type: "string" }
    }
  });
  if (positionals[0] === "pack")
    pack({ dist: values.dist, out: values.out, buildId: values["build-id"] ?? "" });
  else if (positionals[0] === "sign") {
    if (!process.env.ANDROID_WEB_SIGNING_KEY)
      throw new Error("ANDROID_WEB_SIGNING_KEY is required.");
    sign({
      dir: values.dir,
      baseUrl: values["base-url"],
      privateKey: process.env.ANDROID_WEB_SIGNING_KEY,
      config: JSON.parse(readFileSync(join(root, "config/android-web-update.json"), "utf8"))
    });
    console.log(`Signed ${statSync(join(values.dir, "web-update")).size} bytes.`);
  } else throw new Error("Use pack or sign.");
}
