import { lazy, Suspense, type ComponentProps, type ComponentType } from "react";
import type { AssistantDetailsPanel as AssistantDetails } from "./AssistantDetailsPanel";
import type { ChatParticipantsPanel as Participants } from "./ChatParticipantsPanel";
import type { ChatRecycleBinPanel as RecycleBin } from "./ChatRecycleBinPanel";
import type { MarketplaceModeCard as Marketplace } from "./MarketplaceModeCard";
import type { MerchantWorkspaceDashboard as Dashboard } from "./MerchantWorkspaceDashboard";
import type { NetworkSyncNestedCard as Network } from "./NetworkSyncNestedCard";
import type { StorefrontPreviewCard as Storefront } from "./StorefrontPreviewCard";
import type { VoiceCallEnded as CallEnded, VoiceCallPanel as VoiceCall } from "./VoiceCallPanel";
import { LazyModuleErrorBoundary } from "./LazyModuleErrorBoundary";
import { loadLazyModuleWithRecovery } from "./lazy-module-recovery";

// Each panel's lazy() names its loadLazyModuleWithRecovery call inline, so the recovery gate
// (tests/lazy-module-recovery-coverage.test.tsx) can see every dynamic import.
function deferred<P extends object>(key: string, label: string, Panel: ComponentType<P>) {
  return function DeferredPanel(props: P) {
    return (
      <LazyModuleErrorBoundary moduleKey={key} label={label}>
        <Suspense fallback={<p role="status">Opening {label}…</p>}>
          <Panel {...props} />
        </Suspense>
      </LazyModuleErrorBoundary>
    );
  };
}

export const AssistantDetailsPanel = deferred<ComponentProps<typeof AssistantDetails>>(
  "assistant-details",
  "assistant details",
  lazy(() =>
    loadLazyModuleWithRecovery("assistant-details", () =>
      import("./AssistantDetailsPanel").then((module) => ({
        default: module.AssistantDetailsPanel
      }))
    )
  )
);
export const ChatParticipantsPanel = deferred<ComponentProps<typeof Participants>>(
  "chat-participants",
  "participants",
  lazy(() =>
    loadLazyModuleWithRecovery("chat-participants", () =>
      import("./ChatParticipantsPanel").then((module) => ({
        default: module.ChatParticipantsPanel
      }))
    )
  )
);
export const ChatRecycleBinPanel = deferred<ComponentProps<typeof RecycleBin>>(
  "chat-recycle-bin",
  "recycle bin",
  lazy(() =>
    loadLazyModuleWithRecovery("chat-recycle-bin", () =>
      import("./ChatRecycleBinPanel").then((module) => ({ default: module.ChatRecycleBinPanel }))
    )
  )
);
export const MarketplaceModeCard = deferred<ComponentProps<typeof Marketplace>>(
  "marketplace-card",
  "marketplace",
  lazy(() =>
    loadLazyModuleWithRecovery("marketplace-card", () =>
      import("./MarketplaceModeCard").then((module) => ({ default: module.MarketplaceModeCard }))
    )
  )
);
export const MerchantWorkspaceDashboard = deferred<ComponentProps<typeof Dashboard>>(
  "merchant-dashboard",
  "dashboard",
  lazy(() =>
    loadLazyModuleWithRecovery("merchant-dashboard", () =>
      import("./MerchantWorkspaceDashboard").then((module) => ({
        default: module.MerchantWorkspaceDashboard
      }))
    )
  )
);
export const NetworkSyncNestedCard = deferred<ComponentProps<typeof Network>>(
  "network-sync-card",
  "network",
  lazy(() =>
    loadLazyModuleWithRecovery("network-sync-card", () =>
      import("./NetworkSyncNestedCard").then((module) => ({
        default: module.NetworkSyncNestedCard
      }))
    )
  )
);
export const StorefrontPreviewCard = deferred<ComponentProps<typeof Storefront>>(
  "storefront-preview-card",
  "storefront",
  lazy(() =>
    loadLazyModuleWithRecovery("storefront-preview-card", () =>
      import("./StorefrontPreviewCard").then((module) => ({
        default: module.StorefrontPreviewCard
      }))
    )
  )
);
export const VoiceCallPanel = deferred<ComponentProps<typeof VoiceCall>>(
  "voice-call",
  "voice call",
  lazy(() =>
    loadLazyModuleWithRecovery("voice-call", () =>
      import("./VoiceCallPanel").then((module) => ({ default: module.VoiceCallPanel }))
    )
  )
);
export const VoiceCallEnded = deferred<ComponentProps<typeof CallEnded>>(
  "voice-call-ended",
  "call notice",
  lazy(() =>
    loadLazyModuleWithRecovery("voice-call-ended", () =>
      import("./VoiceCallPanel").then((module) => ({ default: module.VoiceCallEnded }))
    )
  )
);
