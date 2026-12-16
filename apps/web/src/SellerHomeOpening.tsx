import type { ComponentProps, ReactNode } from "react";

import { TodayInbox } from "./TodayInbox";

/**
 * Where a shop owner's empty home opens on today's summary (`SellerToday`). On the one-canvas home
 * (docs/frontend/frontend.md, "Seller canvas") it is the assistant's opening block in the
 * conversation with nothing around it; otherwise it sits inside the Today inbox (PR 16).
 */
export function SellerHomeOpening({
  canvas,
  inbox,
  children
}: {
  canvas: boolean;
  inbox: Omit<ComponentProps<typeof TodayInbox>, "role" | "children">;
  children: ReactNode;
}) {
  if (canvas) {
    return (
      <section className="seller-canvas-opening" aria-label="Today">
        {children}
      </section>
    );
  }
  return (
    <TodayInbox {...inbox} role="seller">
      {children}
    </TodayInbox>
  );
}
