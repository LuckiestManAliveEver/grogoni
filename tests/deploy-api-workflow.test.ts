import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The Edge API deploys after CI passes on main, only when enabled, in the documented release
// order (docs/deployment/supabase-edge-api.md): migrations, candidate, candidate smoke test,
// production.
const workflow = readFileSync(".github/workflows/deploy-api.yml", "utf8");

describe("API deploy workflow", () => {
  it("runs after a successful CI push to main, only when enabled", () => {
    expect(workflow).toContain("workflows: [CI]");
    expect(workflow).toContain("branches: [main]");
    expect(workflow).toContain("vars.API_AUTO_DEPLOY_ENABLED == 'true'");
    expect(workflow).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(workflow).toContain("github.event.workflow_run.event == 'push'");
    expect(workflow).toContain("cancel-in-progress: false");
    expect(workflow).toContain("permissions:\n  contents: read");
  });

  it("deploys the commit CI checked, and never an older one than main", () => {
    expect(workflow).toContain("ref: ${{ env.DEPLOY_SHA }}");
    expect(workflow).toContain("github.event.workflow_run.head_sha");
    expect(workflow).toContain('if [ "$main_sha" != "$DEPLOY_SHA" ]');
  });

  it("migrates, then deploys and tests the candidate, before production", () => {
    const order = [
      "pnpm db:migrate",
      '--slug="$SLUG"',
      "SLUG: api-candidate",
      "test-supabase-business.mjs --live",
      "SLUG: api\n"
    ].map((marker) => workflow.indexOf(marker));
    expect(order.every((index) => index > 0)).toBe(true);
    expect(order.slice(2)).toEqual([...order.slice(2)].sort((a, b) => a - b));
    expect(order[0]).toBeLessThan(order[2]!);
    expect(workflow).toContain("functions/v1/api-candidate");
  });

  it("requires an explicit voice call rollout", () => {
    expect(workflow).toContain("VOICE_CALL_ROLLOUT: ${{ vars.VOICE_CALL_ROLLOUT }}");
    expect(workflow).toContain(
      "for name in SUPABASE_ACCESS_TOKEN DATABASE_URL DIRECT_DATABASE_URL VOICE_CALL_ROLLOUT"
    );
  });

  it("uses the maintenance jobs' database, and checks it before changing anything", () => {
    const secrets = [...workflow.matchAll(/secrets\.(\w*DATABASE_URL)/gu)].map(([, name]) => name);
    expect(new Set(secrets)).toEqual(
      new Set(["PRODUCTION_DATABASE_URL", "PRODUCTION_DIRECT_DATABASE_URL"])
    );
    const check = workflow.indexOf("check-release-database.mjs");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(workflow.indexOf("pnpm db:migrate"));
  });
});
