import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The engine is generated from the prototype (docs/frontend/market.md, "How it is built"). A hand
// edit to the generated files, or a prototype change without regenerating, is lost on the next build.
describe("market engine", () => {
  it("is exactly what the prototype generates", () => {
    const out = mkdtempSync(join(tmpdir(), "market-engine-"));
    try {
      execFileSync("python3", [
        "scripts/build-market-engine.py",
        "design-reference/soko-la-sauti/soko-la-sauti.html",
        out
      ]);
      for (const file of ["market-engine.js", "market.css"])
        expect(
          readFileSync(join(out, file), "utf8") ===
            readFileSync(join("apps/web/src/market/engine", file), "utf8"),
          `${file} differs: run the generator`
        ).toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("downloads no pictures: every surface is computed", () => {
    const engine = readFileSync("apps/web/src/market/engine/market-engine.js", "utf8");
    expect(engine).not.toMatch(
      /TextureLoader|GLTFLoader|RGBELoader|https?:\/\/[^"'\s]+\.(?:png|jpe?g|webp|hdr|glb)/u
    );
  });
});
