import { useEffect, useRef } from "react";

/**
 * Keeps `--mobile-composer-height` on the chat surface equal to the composer's rendered height,
 * so phone layouts can reserve room for it. `composerShown` is false while something stands in the
 * composer's place; when it returns, it is a new element to measure. Returns the ref for the chat surface element.
 */
export function useComposerHeightVariable(composerShown = true) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const surface = surfaceRef.current;
    const composerElement = surface?.querySelector<HTMLElement>(".composer");
    if (!surface || !composerElement || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      surface.style.setProperty(
        "--mobile-composer-height",
        `${composerElement.getBoundingClientRect().height}px`
      );
    });
    observer.observe(composerElement);
    return () => observer.disconnect();
  }, [composerShown]);
  return surfaceRef;
}
