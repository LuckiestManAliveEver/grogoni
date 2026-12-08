import { loadLazyModuleWithRecovery, ownerModuleKeys } from "./lazy-module-recovery";

/** Loads phone parsing (phone-tools.ts) the first time something needs it; later calls reuse it. */
export function loadPhoneTools() {
  return loadLazyModuleWithRecovery(ownerModuleKeys.phoneTools, () => import("./phone-tools"));
}
