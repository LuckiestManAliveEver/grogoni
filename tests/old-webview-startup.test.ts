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

  it("adds a replaceAll that behaves like the browser's own", async () => {
    const cases: Array<[string, string | RegExp, string]> = [
      ["it’s Asha’s", "’", "'"],
      ["a.b.c", ".", "_"],
      ["(1+1)*[2]", "+", "-"],
      ["x^y\\z", "\\", "/"],
      ["ab", "", "-"],
      ["aXbX", /x/giu, "$&!"],
      ["price", "price", "$$5 $&"]
    ];
    const expected = cases.map(([text, search, by]) => text.replaceAll(search, by));
    vi.resetModules();
    delete (String.prototype as { replaceAll?: unknown }).replaceAll;
    await import("../apps/web/src/old-webview");
    expect(cases.map(([text, search, by]) => text.replaceAll(search, by))).toEqual(expected);
    expect(() => "a".replaceAll(/a/u, "b")).toThrow(TypeError);
    expect(Object.keys(String.prototype)).not.toContain("replaceAll");
  });

  it("keeps the browser's own replaceAll where there is one", async () => {
    vi.resetModules();
    await import("../apps/web/src/old-webview");
    expect(String.prototype.replaceAll).toBe(replaceAll);
  });

  it("adds a randomUUID that makes different version 4 ids", async () => {
    const prototype = Object.getPrototypeOf(crypto) as { randomUUID?: unknown };
    const own = Object.getOwnPropertyDescriptor(prototype, "randomUUID")!;
    vi.resetModules();
    delete prototype.randomUUID;
    try {
      await import("../apps/web/src/old-webview");
      const ids = Array.from({ length: 200 }, () => crypto.randomUUID());
      for (const id of ids)
        expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u);
      expect(new Set(ids).size).toBe(200);
    } finally {
      Object.defineProperty(prototype, "randomUUID", own);
    }
  });

  it("adds at, hasOwn and structuredClone that behave like the browser's own", async () => {
    const data = { list: [1, { a: null, b: undefined }], when: new Date(0), text: "x" };
    const inherited = Object.create({ up: 1 }) as object;
    const results = () => [
      [0, 1, -1, -3, 3, -4, 1.9, Number.NaN].map((index) => [[1, 2, 3].at(index), "abc".at(index)]),
      [Object.hasOwn(data, "text"), Object.hasOwn(inherited, "up"), Object.hasOwn([1], 0)],
      structuredClone(data)
    ];
    const expected = results();
    const removed: Array<[object, string]> = [
      [Array.prototype, "at"],
      [String.prototype, "at"],
      [Object, "hasOwn"],
      [globalThis, "structuredClone"]
    ];
    const own = removed.map(([owner, name]) => Object.getOwnPropertyDescriptor(owner, name)!);
    vi.resetModules();
    for (const [owner, name] of removed) Reflect.deleteProperty(owner, name);
    let actual: unknown;
    let copy: typeof data;
    let refused: unknown;
    try {
      await import("../apps/web/src/old-webview");
      actual = results();
      copy = structuredClone(data);
      try {
        structuredClone(new Map());
      } catch (error) {
        refused = error;
      }
    } finally {
      removed.forEach(([owner, name], index) => Object.defineProperty(owner, name, own[index]!));
    }
    expect(actual).toEqual(expected);
    expect(copy.list).not.toBe(data.list);
    expect(refused).toBeInstanceOf(TypeError);
  });
});
