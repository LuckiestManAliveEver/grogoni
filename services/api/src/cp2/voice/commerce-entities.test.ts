import { describe, expect, it } from "vitest";
import { commerceTokens, extractCommerceEntities, scoreRecording } from "./commerce-entities.js";

describe("Kiswahili numerals", () => {
  it.each([
    ["shilingi elfu moja mia tano", "1500"],
    ["elfu mbili", "2000"],
    ["mia tatu hamsini", "350"],
    ["kumi na tano", "15"],
    ["ishirini na tano", "25"],
    ["elfu kumi", "10000"],
    ["laki mbili", "200000"],
    ["mia moja", "100"]
  ])("%s is %s", (words, value) => {
    expect(commerceTokens(words)).toContain(value);
  });
});

describe("commerce entities", () => {
  it("reads amounts in English, numerals and Kiswahili, and quantities with their units", () => {
    expect(
      extractCommerceEntities("The invoice total is KES 1,250 for two crates of soda")
    ).toEqual({
      amounts: [1250],
      quantities: ["2 crate"]
    });
    expect(extractCommerceEntities("one thousand five hundred shillings")).toEqual({
      amounts: [1500],
      quantities: []
    });
    expect(
      extractCommerceEntities(
        "Nimeuza magunia 3? no, nimeuza 3 magunia kwa shilingi elfu moja mia tano"
      )
    ).toMatchObject({ amounts: [1500] });
    expect(extractCommerceEntities("Add 20 kilos of maize flour").quantities).toEqual(["20 kg"]);
    // Kiswahili counts after the noun, in agreement: "magunia mawili" is two sacks.
    expect(
      extractCommerceEntities("Nimeuza magunia mawili ya sukari kwa shilingi elfu sita")
    ).toEqual({ amounts: [6000], quantities: ["2 bag"] });
  });

  it("code-switched speech compares by value, not by language", () => {
    const score = scoreRecording(
      "Weka bei ya sukari shilingi mia moja themanini",
      "Weka bei ya sukari 180 shillings"
    );
    expect(score.amounts.ok).toBe(true);
  });

  it("KES 1,500 heard as KES 15,000 is a critical error even with a low word error rate", () => {
    const score = scoreRecording(
      "Record a payment of KES 1,500 from Mama Wanjiru for two crates of soda",
      "Record a payment of KES 15,000 from Mama Wanjiru for two crates of soda",
      ["Mama Wanjiru"]
    );
    expect(score.wer).toBeLessThan(0.1);
    expect(score.amounts).toEqual({ expected: [1500], heard: [15000], ok: false });
    expect(score.criticalOk).toBe(false);
  });

  it("a misheard name or quantity is critical too; a misheard filler word is not", () => {
    expect(
      scoreRecording("Send two bags to Otieno", "Send two bags to Odhiambo", ["Otieno"]).names
    ).toEqual({ expected: 1, heard: 0, ok: false });
    expect(scoreRecording("Add 3 trays of eggs", "Add 30 trays of eggs").quantities.ok).toBe(false);
    const filler = scoreRecording("Please add 2 crates of soda", "Uh add 2 crates of soda");
    expect(filler.criticalOk).toBe(true);
    expect(filler.wer).toBeGreaterThan(0);
  });
});
