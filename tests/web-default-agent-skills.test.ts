// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import { defaultWebAgentSkills } from "../apps/web/src/owner-app-bootstrap";

describe("web default agent skills", () => {
  it("include the marketplace tools, with only the import needing confirmation", () => {
    const levels = Object.fromEntries(
      defaultWebAgentSkills().map((binding) => [binding.skillId, binding.requiredConfirmationLevel])
    );
    expect(levels["catalogue.marketplace.search"]).toBe("none");
    expect(levels["catalogue.marketplace.products"]).toBe("none");
    expect(levels["catalogue.marketplace.import"]).toBe("explicit");
  });
});
