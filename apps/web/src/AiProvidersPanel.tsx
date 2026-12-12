import { useEffect, useState } from "react";
import type { InferenceProviderSummary } from "@grogoni/shared-types";

import { fetchFreshJson } from "./api-helpers";
import { getErrorMessage } from "./chat-message-plumbing";
import { InferencePolicyCard } from "./InferencePolicyCard";
import { OnDeviceModelsCard } from "./OnDeviceModelsCard";
import { OwnModelKeyCard } from "./OwnModelKeyCard";
import { isDeviceLocalInferenceAvailable, providerCardState } from "./ai-providers-view";
import { readClientInferenceFeatureFlags } from "./inference/feature-flags";
import {
  readClientInferencePreferences,
  saveClientInferencePreferences
} from "./inference/preferences";

export interface AiProvidersPanelProps {
  accountId: string;
  businessId: string;
}

/**
 * Settings → AI providers. Lists the providers the backend has configured (GET /v1/ai/providers).
 * Models run on the platform's hosted model, through Ollama, or on a member's own device. The one
 * key here is the owner's own model key (OwnModelKeyCard, docs/agents/own-model-key.md): off unless
 * the owner adds it and turns it on, and shown to the owner only.
 */
export function AiProvidersPanel({ accountId, businessId }: AiProvidersPanelProps) {
  const [providers, setProviders] = useState<InferenceProviderSummary[]>([]);
  const [ownerNodeAllowed, setOwnerNodeAllowed] = useState(
    () => readClientInferencePreferences(accountId, businessId).ownerNodeAllowed
  );
  useEffect(() => {
    setOwnerNodeAllowed(readClientInferencePreferences(accountId, businessId).ownerNodeAllowed);
  }, [accountId, businessId]);

  function changeOwnerNodeAllowed(allowed: boolean) {
    const saved = saveClientInferencePreferences(accountId, businessId, {
      ownerNodeAllowed: allowed
    });
    setOwnerNodeAllowed(saved.ownerNodeAllowed);
    setMessage(
      saved.ownerNodeAllowed
        ? "Chats may now run on another signed-in device of this shop."
        : "Chats will no longer run on another shop device."
    );
  }
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const deviceLocalAvailable = isDeviceLocalInferenceAvailable();
  // The owner-node route only exists where the deployment turns it on.
  const ownerNodeOffered = readClientInferenceFeatureFlags().ownerNode;

  useEffect(() => {
    let active = true;
    fetchFreshJson<{ providers: InferenceProviderSummary[] }>("/v1/ai/providers")
      .then((response) => {
        if (active) setProviders(response.providers);
      })
      .catch((error: unknown) => {
        if (active) setMessage(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [businessId]);

  return (
    <div className="record-form ai-providers-panel">
      <div className="section-heading">
        <p className="eyebrow">AI providers</p>
        <h3>Where your agent's models run</h3>
        <p>
          Your agent stays the same whichever runtime runs its model: the shop's hosted model,
          Ollama on the machine that runs Grogoni, or a member's own device. The owner may run the
          hosted model on their own key instead.
        </p>
      </div>
      {message.length > 0 ? (
        <p className="shell-note" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
      {loading ? (
        <p className="shell-note" role="status">
          Loading providers…
        </p>
      ) : (
        <div className="connected-social-list" role="list" aria-label="AI providers">
          {providers.map((provider) => {
            const card = providerCardState({ provider, deviceLocalAvailable });
            return (
              <article
                className="connected-social-card ai-provider-card"
                role="listitem"
                key={provider.id}
              >
                <div>
                  <span>{provider.displayName}</span>
                  <strong>{card.status}</strong>
                  <p>{card.detail}</p>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {ownerNodeOffered ? (
        <section className="ai-provider-owner-node" aria-label="Shop devices">
          <label className="toggle-field">
            <input
              type="checkbox"
              checked={ownerNodeAllowed}
              onChange={(event) => changeOwnerNodeAllowed(event.target.checked)}
            />
            Allow another signed-in shop device
          </label>
          <p className="shell-note">
            A chat may then run its model on another device signed in to this shop and registered
            for this model, such as your own laptop. Prompts go only to that device.
          </p>
        </section>
      ) : null}
      <OwnModelKeyCard businessId={businessId} />
      <OnDeviceModelsCard />
      {loading ? null : <InferencePolicyCard businessId={businessId} providers={providers} />}
    </div>
  );
}
