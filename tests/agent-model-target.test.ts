// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import { isAgentModel } from "../apps/web/src/owner-app-bootstrap";

describe("agent model ids", () => {
  it("accepts the local platform default as a saved agent model", () => {
    // Regression: the local default smollm2-360m was missing from the list.
    expect(isAgentModel("smollm2-360m")).toBe(true);
    expect(isAgentModel("openai-fast")).toBe(true);
    expect(isAgentModel("not a model")).toBe(false);
  });
});
