import { describe, expect, it } from "vitest";
import { detectSpokenYes } from "../apps/web/src/messaging/voice-call-commands";
import { plannedActionInWords } from "../services/api/src/cp2/domains/agent-runtime/planned-action-words";

describe("a yes spoken in a call to a change that needs a tap", () => {
  it.each([
    ["Yes.", "en"],
    ["yes please, go ahead", "en"],
    ["Okay, do it!", "en"],
    ["Ndiyo, sawa", "sw"],
    ["thibitisha tafadhali", "sw"]
  ])("hears %s", (text, language) => expect(detectSpokenYes(text)).toBe(language));

  it.each(["", "please", "yes but make it ten", "add ok sugar", "no", "hapana"])(
    "leaves %s for the agent",
    (text) => expect(detectSpokenYes(text)).toBeNull()
  );
});

describe("a prepared change in words", () => {
  it("never says a tool's internal name", () => {
    expect(
      plannedActionInWords({
        toolName: "product.create",
        input: { product: { name: "Kabras Sugar", quantity: 12, sellingPrice: 1340 } }
      } as never)
    ).toBe("create product: Kabras Sugar, quantity 12, price 1,340");
    expect(plannedActionInWords({ toolName: "payment.record", input: {} } as never)).toBe(
      "record payment"
    );
  });
});
