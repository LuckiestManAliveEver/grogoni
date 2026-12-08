import { subscribeToApiMutations } from "./api-request-cache";

/** Refresh job views after this tab changes a runtime in the selected shop. */
export function subscribeToJobMutations(businessId: string, refresh: () => void): () => void {
  const prefix = `/businesses/${encodeURIComponent(businessId)}/runtime/`;
  return subscribeToApiMutations((path) => {
    if (path.startsWith(prefix)) refresh();
  });
}
