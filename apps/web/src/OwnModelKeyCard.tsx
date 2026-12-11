import { useEffect, useState } from "react";
import type { OwnModelKeySummary } from "@grogoni/shared-types";

import { deleteJson, fetchFreshJson, putJson } from "./api-helpers";
import { getUserFacingErrorMessage } from "./user-facing-error";
import { merchantCopy } from "./merchant-copy";

/**
 * The owner's own model key (docs/agents/own-model-key.md). Shown to the owner only: anyone else
 * gets 403 from the server and sees nothing. Off by default; saving a key does not turn it on.
 */
export function OwnModelKeyCard({ businessId }: { businessId: string }) {
  const copy = merchantCopy().modelKey;
  const [state, setState] = useState<OwnModelKeySummary | null>(null);
  const [draft, setDraft] = useState("");
  const [use, setUse] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetchFreshJson<OwnModelKeySummary>(`/businesses/${businessId}/own-model-key`)
      .then((summary) => {
        if (!active) return;
        setState(summary);
        setUse(summary.enabled);
      })
      .catch(() => {
        // Not the owner (403) or unavailable: the card stays hidden.
        if (active) setState(null);
      });
    return () => {
      active = false;
    };
  }, [businessId]);

  if (state === null) return null;
  const url = `/businesses/${businessId}/own-model-key`;

  async function run(work: () => Promise<OwnModelKeySummary>, done: string) {
    setBusy(true);
    setNote("");
    try {
      const summary = await work();
      setState(summary);
      setUse(summary.enabled);
      setDraft("");
      setNote(done);
    } catch (error) {
      setNote(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const status = !state.configured
    ? copy.off
    : state.enabled
      ? copy.on(state.hint ?? "")
      : copy.saved(state.hint ?? "");

  return (
    <section className="soko-model-key" aria-label={copy.title}>
      <strong>{copy.title}</strong>
      <p className="shell-note">{copy.intro}</p>
      <p className={state.enabled ? "soko-model-key-status is-on" : "soko-model-key-status"}>
        {status}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const apiKey = draft.trim();
          void run(
            () =>
              putJson<OwnModelKeySummary>(url, {
                enabled: use,
                ...(apiKey.length > 0 ? { apiKey } : {})
              }),
            copy.savedNote
          );
        }}
      >
        <label>
          {state.configured ? copy.replaceLabel : copy.label}
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft}
            placeholder={copy.placeholder}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <label className="toggle-field">
          <input
            type="checkbox"
            checked={use}
            disabled={!state.configured && draft.trim().length === 0}
            onChange={(event) => setUse(event.target.checked)}
          />
          {copy.use}
        </label>
        <small>{copy.locked}</small>
        <div className="row-actions">
          <button
            type="submit"
            disabled={
              busy ||
              (!state.configured && draft.trim().length === 0) ||
              (draft.trim().length === 0 && use === state.enabled)
            }
          >
            {copy.save}
          </button>
          {state.configured ? (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void run(() => deleteJson<OwnModelKeySummary>(url), copy.removedNote)}
            >
              {copy.remove}
            </button>
          ) : null}
        </div>
      </form>
      {note.length > 0 ? (
        <p className="shell-note" role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}
