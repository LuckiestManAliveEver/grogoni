import { sokoIconPaths } from "./soko-icons";
import type { ShopModuleId } from "@grogoni/tool-core";

import type { ShellView } from "./app-shell";
import type { ShopHubSurfaceLabel } from "./shop-hub-copy";

/** Workspace-drawer sub-views a surface can open in place, without leaving the drawer. */
export type ShopHubWorkspaceView = "catalogue" | "networkSync" | "storefrontPreview";

export type ShopHubSurface =
  | { kind: "workspace"; view: ShopHubWorkspaceView; label: ShopHubSurfaceLabel }
  | { kind: "view"; view: ShellView; label: ShopHubSurfaceLabel };

/**
 * Where each registry module opens in the app. This maps module ids (from the API) to existing
 * screens only - which modules exist, what they are called and which tools they hold all come from
 * GET /businesses/:businessId/capabilities. A module missing here still renders; it just has no
 * "Open" button, only its agent actions. The first surface is the module's one-tap fix.
 *
 * Every navigable ShellView must appear here (tests/workspace-hub-coverage.test.ts), since the
 * hub is the only way into most domain screens.
 */
export const shopHubSurfaces: Record<ShopModuleId, readonly ShopHubSurface[]> = {
  catalog: [{ kind: "workspace", view: "catalogue", label: "catalogue" }],
  suppliers: [{ kind: "view", view: "suppliers", label: "suppliers" }],
  receipts: [{ kind: "view", view: "imports", label: "imports" }],
  orders: [
    { kind: "view", view: "invoices", label: "invoices" },
    { kind: "view", view: "pos", label: "pos" }
  ],
  customers: [{ kind: "view", view: "customers", label: "customers" }],
  network: [
    { kind: "workspace", view: "networkSync", label: "networkSync" },
    { kind: "view", view: "sync", label: "sync" }
  ],
  payments: [{ kind: "view", view: "payments", label: "payments" }],
  delivery: [{ kind: "view", view: "logistics", label: "logistics" }],
  channels: [{ kind: "view", view: "agent", label: "agent" }],
  agent: [
    { kind: "view", view: "agent", label: "agent" },
    { kind: "view", view: "runtime", label: "runtime" }
  ],
  insights: [
    { kind: "view", view: "reports", label: "reports" },
    { kind: "view", view: "notifications", label: "notifications" },
    { kind: "view", view: "compliance", label: "compliance" },
    { kind: "view", view: "launch", label: "launch" },
    { kind: "view", view: "beta", label: "beta" }
  ]
};

export function surfacesForModule(moduleId: string): readonly ShopHubSurface[] {
  return Object.prototype.hasOwnProperty.call(shopHubSurfaces, moduleId)
    ? shopHubSurfaces[moduleId as ShopModuleId]
    : [];
}

/**
 * Duka's six quick jobs (docs/frontend/frontend.md, "Merchant bottom bar"): the screens a
 * shopkeeper opens most, as big tiles above the registry-driven modules, which move under "More
 * tools". Every tile opens an existing surface - nothing here is a new page.
 */
export const shopHubQuickJobs: {
  id: "sell" | "products" | "money" | "people" | "deliveries" | "report";
  surface: ShopHubSurface;
  /** Soko icon path (docs/frontend/soko-design-system.md, "Icons"). */
  icon: string;
}[] = [
  { id: "sell", surface: { kind: "view", view: "pos", label: "pos" }, icon: sokoIconPaths.cash },
  {
    id: "products",
    surface: { kind: "workspace", view: "catalogue", label: "catalogue" },
    icon: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"
  },
  {
    id: "money",
    surface: { kind: "view", view: "payments", label: "payments" },
    icon: sokoIconPaths.mpesa
  },
  {
    id: "people",
    surface: { kind: "view", view: "customers", label: "customers" },
    icon: sokoIconPaths.people
  },
  {
    id: "deliveries",
    surface: { kind: "view", view: "logistics", label: "logistics" },
    icon: sokoIconPaths.boda
  },
  {
    id: "report",
    surface: { kind: "view", view: "reports", label: "reports" },
    icon: "M5 20V10M10 20V4M15 20v-7M20 20v-11"
  }
];
