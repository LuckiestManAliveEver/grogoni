import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Android 11 ships a WebView (Chrome 83) without String.prototype.replaceAll. Code that runs as the
 * app loads must not need it, or the app never leaves its launch screen.
 */
describe("starting on an old WebView", () => {
  const { replaceAll } = String.prototype;
  afterEach(() => {
    String.prototype.replaceAll = replaceAll;
  });

  it("loads the tool commands and reads one without replaceAll", async () => {
    vi.resetModules();
    delete (String.prototype as { replaceAll?: unknown }).replaceAll;
    const { parseRuntimeHashtagInvocation } =
      await import("../packages/tool-core/src/parsers/hashtag-runtime");
    expect(parseRuntimeHashtagInvocation("/products_list sugar")).toMatchObject({
      toolName: "products.list"
    });
  });
});
