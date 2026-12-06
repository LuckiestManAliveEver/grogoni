import { useEffect, useRef } from "react";

/**
 * Keeps `--mobile-composer-height` on the chat surface equal to the composer's rendered height,
 * so phone layouts can reserve room for it. Returns the ref for the chat surface element.
 */
export function useComposerHeightVariable() {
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
  }, []);
  return surfaceRef;
}
