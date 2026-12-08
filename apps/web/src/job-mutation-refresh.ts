import { subscribeToApiMutations } from "./api-request-cache";
import { readCachedAuthSession } from "./auth-bootstrap";
import { subscribeAccountHints } from "./messaging/account-hints";

/** Refresh job views after this tab changes a runtime in the selected shop. */
export function subscribeToJobMutations(businessId: string, refresh: () => void): () => void {
  const prefix = `/businesses/${encodeURIComponent(businessId)}/runtime/`;
  const unsubscribeMutations = subscribeToApiMutations((path) => {
    if (path.startsWith(prefix)) refresh();
  });
  const accountId = readCachedAuthSession()?.account.id;
  const unsubscribeHints = accountId
    ? subscribeAccountHints(
        accountId,
        (hint) => {
          if (!hint || hint.runtimeShopIds.includes(businessId)) refresh();
        },
        () => undefined
      )
    : () => undefined;
  return () => {
    unsubscribeMutations();
    unsubscribeHints();
  };
}
