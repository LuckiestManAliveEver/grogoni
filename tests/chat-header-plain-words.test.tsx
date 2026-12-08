// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ConversationSummary } from "../packages/shared-types/src";
import { ConversationExecutionControls } from "../apps/web/src/ConversationExecutionControls";

const conversation = {
  id: "c1",
  accountId: "a1",
  kind: "storefront",
  conversationType: "BUSINESS",
  activeShopId: "shop-1",
  runtimeBindingId: null,
  createdAt: "2026-12-07T00:00:00Z",
  updatedAt: "2026-12-07T00:00:00Z"
} as ConversationSummary;

describe("a customer's chat header", () => {
  it("folds the shop assistant's switch into one closed line in plain words", () => {
    const html = renderToStaticMarkup(
      <ConversationExecutionControls conversation={conversation} businessId="shop-1" />
    );
    expect(html).toMatch(
      /^<details class="business-agent-controls"><summary>Assistant: on<\/summary>/
    );
    expect(html).not.toContain(" open");
    expect(html).toContain("Stop the assistant answering here");
    expect(html).not.toMatch(/business agent/i);
  });

  it("says off when the owner stopped the assistant in this chat", () => {
    const html = renderToStaticMarkup(
      <ConversationExecutionControls
        conversation={{ ...conversation, businessAgentEnabled: false }}
        businessId="shop-1"
      />
    );
    expect(html).toContain("Assistant: off");
    expect(html).toContain("Let the assistant answer here");
    expect(html).not.toContain("Ask the assistant");
  });

  it("shows nothing for another shop's chat", () => {
    expect(
      renderToStaticMarkup(
        <ConversationExecutionControls conversation={conversation} businessId="shop-2" />
      )
    ).toBe("");
  });
});
