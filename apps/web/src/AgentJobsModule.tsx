import { Suspense, lazy } from "react";

import type { ActiveBusiness, AgentSettings } from "./grogoni-application-shared";
import { LazyModuleErrorBoundary } from "./LazyModuleErrorBoundary";
import { loadLazyModuleWithRecovery, workspaceModuleKeys } from "./lazy-module-recovery";
import { merchantCopy } from "./merchant-copy";
import { StackedModule } from "./StackedModule";

// Opened from the bottom bar's Kazi tab or Leo's "Review": kept out of the first load.
const AgentJobsPanel = lazy(() =>
  loadLazyModuleWithRecovery(workspaceModuleKeys.agentJobs, () => import("./AgentJobsPanel")).then(
    (module) => ({ default: module.AgentJobsPanel })
  )
);

/** Kazi as a module of the chat surface, like the Shop Hub's workspace module. */
export function AgentJobsModule(props: {
  view: "list" | "hire" | null;
  embedded: boolean;
  business: ActiveBusiness;
  agent: AgentSettings;
  onAgentChange: (agent: AgentSettings) => void;
  onClose: () => void;
  onOpenConversation: (conversationId: string) => void;
}) {
  const copy = merchantCopy().kazi;
  return (
    <StackedModule
      embedded={props.embedded}
      moduleId="agent-jobs"
      className="sell-module merchant-jobs-module"
      open={props.view !== null}
      title={copy.title}
      onClose={props.onClose}
    >
      <LazyModuleErrorBoundary moduleKey={workspaceModuleKeys.agentJobs} label={copy.title}>
        <Suspense fallback={<p className="merchant-note">{copy.loading}</p>}>
          <AgentJobsPanel
            key={props.view ?? "closed"}
            business={props.business}
            agent={props.agent}
            onAgentChange={props.onAgentChange}
            initialView={props.view ?? "list"}
            onOpenConversation={(conversationId) => {
              props.onClose();
              props.onOpenConversation(conversationId);
            }}
          />
        </Suspense>
      </LazyModuleErrorBoundary>
    </StackedModule>
  );
}
