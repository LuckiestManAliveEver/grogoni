// Local stroke icons for the Soko redesign (docs/frontend/soko-design-system.md, "Icons").
// 24 x 24 viewBox, drawn in currentColor with round caps, like ShopHubIcon's paths. Each value is
// the `d` of one <path>; filled marks (an agent's dots, an eye's pupil) are in agentGlyphs below.

export const sokoIconPaths = {
  /** A duka: kiosk with a scalloped awning and a door. */
  kiosk:
    "M3 10l2-6h14l2 6M3 10c0 1.4 1.3 2.4 3 2.4S9 11.4 9 10c0 1.4 1.3 2.4 3 2.4s3-1 3-2.4c0 1.4 1.3 2.4 3 2.4s3-1 3-2.4M5 12.4V20h14v-7.6M10 20v-4h4v4",
  /** A boda boda (motorbike taxi): deliveries. */
  boda: "M2.5 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M15.5 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5.5 17l3.5-6h5.5l4 6M9 11l-1.5-3H5M14.5 11l1.5-4h2.5M11 11V9.5h3",
  /** A phone with a coin on its screen: M-Pesa and money. */
  mpesa:
    "M8.5 2h7A2.5 2.5 0 0 1 18 4.5v15a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 19.5v-15A2.5 2.5 0 0 1 8.5 2zM9 11.5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 10v3M10.5 18.5h3",
  /** A banknote: selling (Uza). */
  cash: "M3 6h18v12H3zM9.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M6 9.5v.01M18 14.5v.01",
  /** Two people: customers and suppliers. */
  people:
    "M5.5 8a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M18 20a6 6 0 0 0-2.5-5",
  /** A spanner: tools an agent uses. */
  tool: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"
} as const;

export type SokoIcon = keyof typeof sokoIconPaths;

/**
 * The three Soko agents (docs/frontend/soko-design-system.md, "Agents and their personalities"),
 * shown as Daftari, Msemaji and Stoo. The ids are their first names and are kept: shop pages store
 * them, and they are never shown.
 */
export type SokoAgent = "dots" | "duets" | "instinct";

interface GlyphMark {
  d: string;
  filled?: boolean;
  dashed?: boolean;
}

/**
 * Each agent's glyph: Daftari joins the dots (the book), Msemaji is two speech bubbles (talking with
 * customers), Stoo is a watchful eye (stock).
 */
export const agentGlyphs: Record<SokoAgent, readonly GlyphMark[]> = {
  dots: [
    { d: "M6 17.5L18 6.5", dashed: true },
    { d: "M3.7 17.5a2.3 2.3 0 1 0 4.6 0 2.3 2.3 0 1 0-4.6 0", filled: true },
    { d: "M9.7 12a2.3 2.3 0 1 0 4.6 0 2.3 2.3 0 1 0-4.6 0", filled: true },
    { d: "M15.7 6.5a2.3 2.3 0 1 0 4.6 0 2.3 2.3 0 1 0-4.6 0", filled: true }
  ],
  duets: [
    { d: "M3 4.5h10.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8l-3 3v-3H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" },
    { d: "M14.5 9H21a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-1v3l-3-3h-6a1 1 0 0 1-1-1v-3.5" }
  ],
  instinct: [
    { d: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" },
    { d: "M9.2 12a2.8 2.8 0 1 0 5.6 0 2.8 2.8 0 1 0-5.6 0", filled: true },
    { d: "M12 2v1.5M5 4.5l1 1M19 4.5l-1 1" }
  ]
};

/** Plain names and Swahili roles, for labels next to a glyph. */
export const agentRoles: Record<SokoAgent, { name: string; role: { en: string; sw: string } }> = {
  dots: { name: "Daftari", role: { en: "Book-keeper", sw: "Anatunza hesabu" } },
  duets: { name: "Msemaji", role: { en: "Talks to customers", sw: "Anaongea na wateja" } },
  instinct: { name: "Stoo", role: { en: "Watches the stock", sw: "Anaangalia bidhaa" } }
};
