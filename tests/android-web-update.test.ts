import { createHash, createPublicKey, createVerify, generateKeyPairSync } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain script without types
import { pack, sign } from "../scripts/android-web-update.mjs";

const buildId = "a".repeat(40);
const fixture = "apps/android/app/src/test/resources/web-update";
const read = (path: string) => readFileSync(path, "utf8");
let work: string;
let dist: string;
let out: string;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "web-update-"));
  dist = join(work, "dist");
  out = join(work, "out");
  for (const directory of ["assets", "tesseract", ".vite"])
    mkdirSync(join(dist, directory), { recursive: true });
  writeFileSync(join(dist, "index.html"), "<head></head>");
  writeFileSync(join(dist, "assets/app.js"), "app()");
  writeFileSync(join(dist, "tesseract/core.wasm.gz"), "heavy");
  writeFileSync(join(dist, ".vite/manifest.json"), "{}");
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

function keys() {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return {
    privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    publicKey: pair.publicKey.export({ type: "spki", format: "der" }).toString("base64")
  };
}

function publish({ privateKey, publicKey }: ReturnType<typeof keys>) {
  pack({ dist, out, buildId });
  sign({
    dir: out,
    baseUrl: "https://example.test/r",
    privateKey,
    config: { publicKey, minHostVersionCode: 6 },
    now: 1_800_000_000_500
  });
  const envelope = readFileSync(join(out, "web-update"));
  const newline = envelope.indexOf(10);
  return {
    signature: Buffer.from(envelope.subarray(0, newline).toString(), "hex"),
    payload: envelope.subarray(newline + 1)
  };
}

describe("android web update publishing", () => {
  it("signs a list that matches the zips it points at", () => {
    const pair = keys();
    const { signature, payload } = publish(pair);
    const key = createPublicKey({
      key: Buffer.from(pair.publicKey, "base64"),
      format: "der",
      type: "spki"
    });
    expect(createVerify("SHA256").update(payload).verify(key, signature)).toBe(true);
    const list = JSON.parse(payload.toString());
    expect(list).toMatchObject({ schemaVersion: 1, sequence: 1_800_000_000, buildId });
    expect(list.parts.map((part: { files: object }) => Object.keys(part.files))).toEqual([
      ["assets/app.js", "index.html"],
      ["tesseract/core.wasm.gz"]
    ]);
    for (const part of list.parts) {
      const zip = readFileSync(join(out, part.url.replace("https://example.test/r/", "")));
      expect(createHash("sha256").update(zip).digest("hex")).toBe(part.sha256);
      expect(zip.length).toBe(part.bytes);
    }
  });

  it("gives identical files an identical zip, and changed files a new name", () => {
    const zips = () => {
      pack({ dist, out, buildId });
      return readdirSync(out)
        .filter((name) => name.endsWith(".zip"))
        .sort();
    };
    const first = zips();
    utimesSync(join(dist, "assets/app.js"), new Date(), new Date());
    expect(zips()).toEqual(first);
    writeFileSync(join(dist, "assets/app.js"), "changed()");
    const second = zips();
    expect(second[0]).not.toBe(first[0]);
    expect(second[1]).toBe(first[1]);
  });

  it("refuses a key that installed apps do not trust", () => {
    expect(() => publish({ privateKey: keys().privateKey, publicKey: keys().publicKey })).toThrow(
      "does not match"
    );
  });

  it("refuses an incomplete build or a file name the app would reject", () => {
    writeFileSync(join(dist, "bad name.js"), "");
    expect(() => pack({ dist, out, buildId })).toThrow("bad name.js");
    rmSync(join(dist, "bad name.js"));
    rmSync(join(dist, "index.html"));
    expect(() => pack({ dist, out, buildId })).toThrow("Build the web app");
    expect(() => pack({ dist, out, buildId: "main" })).toThrow("--build-id");
  });

  it("keeps the Kotlin fixture readable in the current format", () => {
    // Regenerate with UPDATE_FIXTURE=1 when the format changes.
    if (process.env.UPDATE_FIXTURE) {
      const pair = keys();
      publish(pair);
      mkdirSync(fixture, { recursive: true });
      writeFileSync(`${fixture}/web-update`, readFileSync(join(out, "web-update")));
      writeFileSync(`${fixture}/public-key.txt`, `${pair.publicKey}\n`);
    }
    const { payload } = publish(keys());
    const saved = readFileSync(`${fixture}/web-update`);
    const strip = (text: string) =>
      text.replace(/"url":"[^"]*","sha256":"[^"]*","bytes":\d+/gu, '"part"');
    expect(strip(saved.subarray(saved.indexOf(10) + 1).toString())).toBe(strip(payload.toString()));
  });
});

describe("android web update wiring", () => {
  const workflow = read(".github/workflows/android-web.yml");
  const [build, publishJob] = workflow.split("\n  publish:\n") as [string, string];

  it("keeps the signing key away from the job that runs dependencies", () => {
    expect(build).not.toContain("secrets.");
    expect(publishJob).toContain("secrets.ANDROID_WEB_SIGNING_KEY");
    expect(publishJob).not.toMatch(/pnpm|npm |npx/u);
    expect(publishJob).toContain("environment: android-web");
    const imports = read("scripts/android-web-update.mjs").matchAll(/from "([^"]+)"/gu);
    for (const [, name] of imports) expect(name).toMatch(/^node:/u);
  });

  it("publishes tested commits of main only, files before the list", () => {
    expect(build).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(build).toContain("github.event.workflow_run.event == 'push'");
    expect(build).toContain("merge-base --is-ancestor");
    expect(build).toContain("--workflow ci.yml --branch main --event push");
    expect(build).toContain("git rev-parse origin/main");
    expect(publishJob).toContain("needs.build.outputs.current == 'true'");
    // Rechecked under the lock: a re-run of an old job must not sign old code as the newest.
    const [check, ...signing] = publishJob.split("- name: Sign");
    expect(check).toContain("commits/main");
    expect(check).toContain("github.run_attempt");
    expect(signing.join("").match(/if: steps\.still\.outputs\.current == 'true'/gu)).toHaveLength(
      2
    );
    // Runs with nothing to publish must not cancel a waiting one.
    expect(build).not.toContain("concurrency:");
    expect(publishJob).toContain("group: android-web-update");
    // The dispatch check depends on this call.
    expect(read("apps/web/src/device-messaging.ts")).toContain('"webReady"');
    expect(publishJob.indexOf('upload android-web "$zip"')).toBeGreaterThan(0);
    expect(publishJob.indexOf('upload android-web "$zip"')).toBeLessThan(
      publishJob.indexOf("web/web-update --clobber")
    );
  });

  it("serves the address the app asks for, and commits only the public key", () => {
    const gradle = read("apps/android/app/build.gradle.kts");
    expect(gradle).toContain("https://grogoni.com/android/web-update");
    const redirects = JSON.parse(read("vercel.json")).redirects as { source: string }[];
    expect(redirects.some(({ source }) => source === "/android/web-update")).toBe(true);
    const config = JSON.parse(read("config/android-web-update.json"));
    const key = createPublicKey({
      key: Buffer.from(config.publicKey, "base64"),
      format: "der",
      type: "spki"
    });
    expect(key.asymmetricKeyDetails?.namedCurve).toBe("prime256v1");
    const hostVersion = Number(/versionCode = (\d+)/u.exec(gradle)?.[1]);
    expect(config.minHostVersionCode).toBeLessThanOrEqual(hostVersion);
    expect(JSON.stringify(config)).not.toContain("PRIVATE");
  });
});
