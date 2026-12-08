export interface WebBundleMeasurements {
  initialJavaScriptGzip: number;
  initialCssGzip: number;
  ownerRouteGzip: number;
}

export function measureWebBundles(
  manifest: Record<string, unknown>,
  gzipBytes: (file: string) => number
): WebBundleMeasurements;

export function ownerRouteJavaScriptFiles(manifest: Record<string, unknown>): string[];

/** Libraries kept out of the initial page and the owner route. */
export const deferredWebLibraries: ReadonlyArray<{
  name: string;
  marker: string;
  loadVia: string;
}>;

export function findEagerlyLoadedDeferredLibraries(
  manifest: Record<string, unknown>,
  readText: (file: string) => string
): string[];
