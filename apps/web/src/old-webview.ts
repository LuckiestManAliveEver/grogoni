/**
 * Android 11 ships a WebView (Chrome 83) without functions that this app, its packages and its
 * libraries call. Imported first by main.tsx; each part does nothing where the browser has its own.
 */
function add(owner: object, name: string, value: (this: never, ...args: never[]) => unknown) {
  if (typeof (owner as Record<string, unknown>)[name] !== "function")
    Object.defineProperty(owner, name, { configurable: true, writable: true, value });
}

// Chrome 85
add(
  String.prototype,
  "replaceAll",
  function (this: string, search: string | RegExp, replacement: string) {
    const pattern =
      search instanceof RegExp
        ? search
        : new RegExp(String(search).replace(/[$()*+.?[\\\]^{|}]/g, "\\$&"), "g");
    if (!pattern.global) throw new TypeError("replaceAll must be called with a global RegExp");
    return this.replace(pattern, replacement);
  }
);

// Chrome 92. A page that is not a secure context has none in any version, and gets it here too.
if (typeof crypto !== "undefined")
  add(Object.getPrototypeOf(crypto) as object, "randomUUID", () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  });

// Chrome 92
for (const owner of [Array.prototype, String.prototype])
  add(owner, "at", function (this: ArrayLike<unknown>, index: number) {
    const from = Math.trunc(index) || 0;
    return this[from < 0 ? this.length + from : from];
  });

// Chrome 93
add(Object, "hasOwn", (value: object, key: PropertyKey) =>
  Object.prototype.hasOwnProperty.call(value, key)
);

// Chrome 98. The app copies plain data; anything else is refused rather than copied wrongly.
function clone(value: unknown): unknown {
  if (typeof value === "function" || typeof value === "symbol")
    throw new TypeError("This value cannot be copied.");
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(clone);
  if (value instanceof Date) return new Date(value);
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError("This value cannot be copied.");
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
}
add(globalThis, "structuredClone", clone);
