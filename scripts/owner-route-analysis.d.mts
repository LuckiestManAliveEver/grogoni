export interface OwnerRouteModule {
  file: string;
  id: string;
  gzip: number;
}

export function shortModuleId(id: string): string;

export function ownerRouteModules(
  manifest: Record<string, unknown>,
  modulesByChunk: Record<string, Record<string, { gzip: number }>>
): OwnerRouteModule[];

export function ownerRoutePackages(
  modules: readonly OwnerRouteModule[]
): Array<{ name: string; gzip: number }>;

export function staticImportChains(
  graph: Record<string, string[]>,
  target: string,
  startSuffix?: string
): string[][];

export function isPackageModule(id: string, name: string): boolean;
