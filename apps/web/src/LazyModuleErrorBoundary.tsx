import { Component, type ErrorInfo, type ReactNode } from "react";

import {
  currentDeploymentBuildId,
  isLazyModuleLoadError,
  logDeploymentRecoveryEvent,
  retryLazyModuleLoad
} from "./lazy-module-recovery";
import {
  hasQueuedReload,
  isReloadHeld,
  onQueuedReloadSettled,
  onReloadHoldChange
} from "./reload-guard";

export interface LazyModuleErrorBoundaryProps {
  children: ReactNode;
  label: string;
  moduleKey: string;
}

interface LazyModuleErrorBoundaryState {
  failed: boolean;
  staleBuild: boolean;
  /** A reload (automatic or asked for) is queued behind a voice call: it happens when it ends. */
  reloadAfterCall: boolean;
}

/** As the update notice's Refresh (WebUpdateNotice.tsx): still here by then, it did not reload. */
const stillHereAfterReloadMs = 15_000;

/** True while a voice call holds reloads and one is queued to run when it ends. */
function reloadWaitsForCall(): boolean {
  return isReloadHeld() && hasQueuedReload();
}

/**
 * The one error boundary every lazy-loaded surface (Account and Agent Settings included) renders
 * inside. It never reloads on its own - `loadLazyModuleWithRecovery` already attempted the single
 * guarded automatic reload before a rejected `lazy()` promise ever reaches here (see
 * apps/web/src/lazy-module-recovery.ts). This boundary only has to classify what it catches:
 *
 * - A stale-build chunk error that still reached render (recovery already attempted and either
 *   is offline or already used its one automatic attempt) gets the "app may have been updated"
 *   copy, with a manual reload button. During a voice call with a reload already queued it says
 *   the page will reload when the call ends instead. If the call ends and the page is still here
 *   (the queued reload declined, say offline), the button comes back.
 * - Anything else is a genuine rendering exception in the surface itself, not a deployment issue,
 *   and must say so - reloading would not fix it and would misleadingly blame "an update".
 */
export class LazyModuleErrorBoundary extends Component<
  LazyModuleErrorBoundaryProps,
  LazyModuleErrorBoundaryState
> {
  override state: LazyModuleErrorBoundaryState = {
    failed: false,
    staleBuild: false,
    reloadAfterCall: false
  };

  private unsubscribeGuard: (() => void) | null = null;
  private stillHereTimer: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError(error: unknown): Partial<LazyModuleErrorBoundaryState> {
    const staleBuild = isLazyModuleLoadError(error);
    return { failed: true, staleBuild, reloadAfterCall: staleBuild && reloadWaitsForCall() };
  }

  override componentDidMount(): void {
    const refresh = () => {
      if (this.state.failed) this.setState({ reloadAfterCall: reloadWaitsForCall() });
    };
    const unsubscribeHold = onReloadHoldChange((held) => {
      // The call just ended with a reload queued: it runs next, so keep saying so until the
      // queue settles, instead of offering the button for the instant before the page goes.
      if (!held && hasQueuedReload()) return;
      refresh();
    });
    // Every queued reload declined (say the device is offline): the page stays, the button returns.
    const unsubscribeSettled = onQueuedReloadSettled((reloaded) => {
      clearTimeout(this.stillHereTimer);
      if (!reloaded) {
        refresh();
        return;
      }
      // A reload went ahead, but the person can still cancel it (Stop, Back). If the page is
      // still here after a while, the reload did not happen: offer the button again.
      this.stillHereTimer = setTimeout(refresh, stillHereAfterReloadMs);
    });
    this.unsubscribeGuard = () => {
      unsubscribeHold();
      unsubscribeSettled();
    };
  }

  override componentWillUnmount(): void {
    clearTimeout(this.stillHereTimer);
    this.unsubscribeGuard?.();
    this.unsubscribeGuard = null;
  }

  override componentDidCatch(error: unknown, errorInfo: ErrorInfo): void {
    console.error(`[Grogoni] Unable to render ${this.props.moduleKey}.`, error, errorInfo);
    logDeploymentRecoveryEvent("frontend.chunk_load_failed", {
      component: this.props.moduleKey,
      route: typeof window === "undefined" ? "unknown" : window.location.pathname,
      buildId: currentDeploymentBuildId(),
      category: this.state.staleBuild ? "stale_build_confirmed" : "component_exception"
    });
  }

  private tryAgain = (): void => {
    this.setState({ failed: false, staleBuild: false, reloadAfterCall: false });
  };

  private reload = (): void => {
    if (retryLazyModuleLoad(this.props.moduleKey) === "after_call") {
      this.setState({ reloadAfterCall: true });
    }
  };

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;

    if (this.state.staleBuild) {
      return (
        <section className="lazy-module-error" role="alert">
          <strong>{this.props.label} could not open.</strong>
          <p>The app may have been updated while this page was open.</p>
          {this.state.reloadAfterCall ? (
            <p>The page will reload when your call ends.</p>
          ) : (
            <button type="button" onClick={this.reload}>
              Reload and try again
            </button>
          )}
        </section>
      );
    }

    return (
      <section className="lazy-module-error" role="alert">
        <strong>{this.props.label} hit an unexpected problem.</strong>
        <p>This looks like an application error, not an update - reloading may not fix it.</p>
        <button type="button" onClick={this.tryAgain}>
          Try again
        </button>
      </section>
    );
  }
}
