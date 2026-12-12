import { useEffect, useState } from "react";
import type {
  AgentModelActivationResult,
  AiModelSummary,
  EffectiveRuntimeSummary
} from "@grogoni/shared-types";

import { fetchFreshJson, postJson } from "./api-helpers";
import { getUserFacingErrorMessage } from "./user-facing-error";
import { brainExecutionMode, brainOptions, type BrainOption } from "./helper-brain";
import { merchantCopy } from "./merchant-copy";

/**
 * Akili (mockup 6): pick the brain the shop's helper runs on, in plain words. Uses the existing
 * activation route, which checks the model answers before switching. Shown to those who may
 * manage the shop (the server refuses everyone else, and the card then stays hidden).
 */
export function HelperBrainCard({
  businessId,
  agentId,
  helperName
}: {
  businessId: string;
  agentId: string;
  helperName: string;
}) {
  const copy = merchantCopy().brain;
  const [options, setOptions] = useState<BrainOption[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchFreshJson<{ models: AiModelSummary[] }>("/v1/ai-models"),
      fetchFreshJson<EffectiveRuntimeSummary>(`/businesses/${businessId}/runtime/effective`)
    ])
      .then(([catalogue, effective]) => {
        if (!active) return;
        setOptions(brainOptions(catalogue.models, merchantCopy().brain));
        setCurrent(effective.model.id);
        setPicked(effective.model.id);
      })
      .catch(() => {
        if (active) setOptions(null);
      });
    return () => {
      active = false;
    };
  }, [businessId]);

  if (options === null) return null;
  const choice = options.find((option) => option.id === picked) ?? null;

  async function save() {
    if (choice === null) return;
    setBusy(true);
    setNote(copy.saving);
    try {
      const result = await postJson<AgentModelActivationResult>(
        `/api/agents/${encodeURIComponent(agentId)}/models/${encodeURIComponent(choice.id)}/activate`,
        {
          shopId: businessId,
          executionTarget: choice.executionTarget,
          executionMode: brainExecutionMode(choice.executionTarget),
          permissions: { allowRemoteShopDevice: false },
          ...(choice.merchantPays ? { costResponsibility: "merchant" } : {})
        }
      );
      setCurrent(result.binding.modelId);
      setNote(copy.saved(choice.name));
    } catch (error) {
      setNote(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="soko-brain" aria-label={copy.title(helperName)}>
      <p className="eyebrow">{copy.title(helperName)}</p>
      <small>{copy.hint}</small>
      {options.length === 0 ? <p className="shell-note">{copy.none}</p> : null}
      <div className="soko-brain-list" role="radiogroup" aria-label={copy.title(helperName)}>
        {options.map((option) => (
          <label
            key={option.id}
            className={option.id === picked ? "soko-brain-option is-picked" : "soko-brain-option"}
          >
            <input
              type="radio"
              name={`brain-${agentId}`}
              value={option.id}
              checked={option.id === picked}
              onChange={() => setPicked(option.id)}
            />
            <span>
              <strong>
                {option.name}
                {option.id === current ? <em>{copy.chosen}</em> : null}
              </strong>
              <small>{option.line}</small>
              <small>
                {option.cost} · {option.where}
              </small>
            </span>
          </label>
        ))}
      </div>
      {choice?.merchantPays && choice.id !== current ? (
        <p className="shell-note">{copy.payNote}</p>
      ) : null}
      <div className="row-actions">
        <button
          type="button"
          disabled={busy || choice === null || choice.id === current}
          onClick={() => void save()}
        >
          {copy.save}
        </button>
      </div>
      {note.length > 0 ? (
        <p className="shell-note" role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}
