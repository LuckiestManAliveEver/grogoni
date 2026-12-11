# Soko canvas mockups

The 35 phone screens (390 × 844) the Soko redesign is built against, exported from the "Soko
shared commerce workspace" design canvas on 2026-12-11.

- `canvas.json` is the canvas index: each screen's position, title and order.
- Each `*.dc.html` file is one screen in the canvas's Design Component format. They render inside
  the design canvas (they load its `support.js` runtime), not as standalone pages; read them as
  the reference for layout, colours, sizes and wording.
- Screens link to each other (`<a href="Other.dc.html">`) the way the prototype taps through.

What each screen maps to in the app, and what is missing, is in
[docs/frontend/soko-mockup-review.md](../../docs/frontend/soko-mockup-review.md). The rules behind
them are in [docs/frontend/soko-design-system.md](../../docs/frontend/soko-design-system.md).

Prices, totals, phone numbers and plates in the mockups are placeholders (`[PRICE]`, `[TOTAL]`);
names and counts are sample data.
