import type { ReactNode } from "react";

/**
 * Where a shop owner's empty home opens on today's summary (`SellerToday`): on the one-canvas home
 * (docs/frontend/frontend.md, "Seller canvas") it is the assistant's opening block in the
 * conversation, with nothing around it, until the day's summary turn is posted.
 */
export function SellerHomeOpening({ children }: { children: ReactNode }) {
  return (
    <section className="seller-canvas-opening" aria-label="Today">
      {children}
    </section>
  );
}
