import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  SmsGatewayConnectionSummary,
  SmsGatewayMode,
  SmsGatewayPairingSummary,
  SmsGatewayStatusSummary,
  SmsSimUsage
} from "@grogoni/shared-types";

import { deleteJson, fetchFreshJson, patchJson, postJson, putJson } from "./api-helpers";
import { ApiRequestError, apiFetch } from "./lib/api";
import {
  lastSeenLabel,
  smsGatewayCardView,
  smsGatewayDisclosure
} from "./messaging/sms-gateway-card-model";
import { getUserFacingErrorMessage } from "./user-facing-error";

const pairingPollMs = 3_000;

/**
 * "Native companions" card: connects the optional Android SMS Gateway companion so the owner
 * sends SMS inside Grogoni (docs/messaging/android-sms-gateway/architecture.md). Gateway
 * credentials never reach the browser; the pairing token lives only in this component's memory.
 */
export function AndroidSmsGatewayCard({ businessId }: { businessId: string }) {
  const [status, setStatus] = useState<SmsGatewayStatusSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [mode, setMode] = useState<SmsGatewayMode>("private");
  const [cloudLogin, setCloudLogin] = useState("");
  const [cloudPassword, setCloudPassword] = useState("");
  const [pairing, setPairing] = useState<{
    summary: SmsGatewayPairingSummary;
    token: string;
  } | null>(null);
  const [stepUp, setStepUp] = useState<{ retry: () => Promise<void> } | null>(null);
  const [pin, setPin] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const query = `businessId=${encodeURIComponent(businessId)}`;

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchFreshJson<SmsGatewayStatusSummary>(`/v1/sms-gateway/status?${query}`));
    } catch (error) {
      setMessage(getUserFacingErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Runs an owner action; a high-risk one may first need the PIN again (15-minute window). */
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        (error.code === "recent_authentication_required" || error.code === "pin_required")
      ) {
        setStepUp({ retry: action });
      } else {
        setMessage(getUserFacingErrorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirmStepUp(event: FormEvent) {
    event.preventDefault();
    const pending = stepUp;
    if (pending === null) return;
    await run(async () => {
      await apiFetch("/auth/pin/verify", { method: "POST", body: { pin } });
      setPin("");
      setStepUp(null);
      await pending.retry();
    });
  }

  function updateConnection(connection: SmsGatewayConnectionSummary) {
    setStatus((current) => (current === null ? current : { ...current, connection }));
  }

  const connect = () =>
    run(async () => {
      const result = await postJson<{
        connection: SmsGatewayConnectionSummary;
        pairing: SmsGatewayPairingSummary | null;
        pairingToken: string | null;
      }>("/v1/sms-gateway/connections", {
        businessId,
        mode,
        disclosureAccepted: accepted,
        ...(mode === "cloud"
          ? { cloudCredentials: { login: cloudLogin, password: cloudPassword } }
          : {})
      });
      setCloudPassword("");
      updateConnection(result.connection);
      setPairing(
        result.pairing !== null && result.pairingToken !== null
          ? { summary: result.pairing, token: result.pairingToken }
          : null
      );
    });

  // Pairing: poll until the phone joins, the session expires or the card closes.
  const pairingRef = useRef(pairing);
  pairingRef.current = pairing;
  const pairingId = pairing?.summary.pairingId ?? null;
  useEffect(() => {
    if (pairingId === null) return;
    let stopped = false;
    const timer = window.setInterval(() => {
      const current = pairingRef.current;
      if (current === null || stopped) return;
      postJson<{ completed: boolean; connection: SmsGatewayConnectionSummary }>(
        `/v1/sms-gateway/pairings/${encodeURIComponent(current.summary.pairingId)}/poll`,
        { businessId, pairingToken: current.token }
      )
        .then((result) => {
          if (stopped || !result.completed) return;
          setPairing(null);
          setStatus((current) =>
            current === null ? current : { ...current, connection: result.connection }
          );
          setMessage("Phone paired. SMS you send in Grogoni now go out from it.");
        })
        .catch((error: unknown) => {
          if (error instanceof ApiRequestError && (error.status === 410 || error.status === 404)) {
            setPairing(null);
            setMessage("Pairing expired. Start again.");
            void refresh();
          }
        });
    }, pairingPollMs);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [pairingId, businessId, refresh]);

  const newCode = () =>
    run(async () => {
      if (pairing === null) return;
      const summary = await postJson<SmsGatewayPairingSummary>(
        `/v1/sms-gateway/pairings/${encodeURIComponent(pairing.summary.pairingId)}/code`,
        { businessId, pairingToken: pairing.token }
      );
      setPairing({ summary, token: pairing.token });
    });

  const setPreference = (patch: Record<string, unknown>) =>
    run(async () => {
      updateConnection(
        await patchJson<SmsGatewayConnectionSummary>("/v1/sms-gateway/connection/preferences", {
          businessId,
          ...patch
        })
      );
    });

  const setSimUsage = (deviceId: string, simNumber: number, usage: SmsSimUsage | null) =>
    run(async () => {
      updateConnection(
        await putJson<SmsGatewayConnectionSummary>(
          `/v1/sms-gateway/connection/devices/${encodeURIComponent(deviceId)}/sims/${simNumber}`,
          { businessId, usage }
        )
      );
    });

  const setPreferred = (deviceId: string) =>
    run(async () => {
      updateConnection(
        await putJson<SmsGatewayConnectionSummary>(
          `/v1/sms-gateway/connection/devices/${encodeURIComponent(deviceId)}/preferred`,
          { businessId }
        )
      );
    });

  const setAgentsStopped = (stopped: boolean) =>
    run(async () => {
      updateConnection(
        await postJson<SmsGatewayConnectionSummary>("/v1/sms-gateway/connection/agent-stop", {
          businessId,
          stopped
        })
      );
    });

  const rotate = () =>
    run(async () => {
      updateConnection(
        await postJson<SmsGatewayConnectionSummary>("/v1/sms-gateway/connection/rotate", {
          businessId
        })
      );
      setMessage("New webhook keys are in use. The old ones stopped working.");
    });

  const disconnect = () =>
    run(async () => {
      await deleteJson(`/v1/sms-gateway/connection?${query}`);
      setConfirmDisconnect(false);
      setPairing(null);
      await refresh();
      setMessage("Disconnected. Queued SMS were cancelled and agent SMS permissions revoked.");
    });

  if (loading) return <div className="inline-loading-card">Checking your SMS phone…</div>;

  const view = smsGatewayCardView(status);
  const connection = status?.connection ?? null;
  const connected = connection !== null && connection.state !== "pairing";

  return (
    <section
      className={`sms-gateway-card sms-gateway-${view.tone}`}
      aria-labelledby="sms-gateway-title"
    >
      <h3 id="sms-gateway-title">{view.title}</h3>
      <p className="shell-note">{view.detail}</p>

      {stepUp !== null ? (
        <form className="auth-fields" onSubmit={(event) => void confirmStepUp(event)}>
          <label>
            Enter your PIN to continue
            <input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || pin.length === 0}>
            {busy ? "Checking…" : "Continue"}
          </button>
          <button type="button" className="secondary" onClick={() => setStepUp(null)}>
            Cancel
          </button>
        </form>
      ) : null}

      {view.state !== "unavailable" &&
      (connection === null || connection.state === "disconnected") &&
      pairing === null ? (
        <div className="sms-gateway-connect">
          {status !== null && status.modes.length > 1 ? (
            <fieldset>
              <legend>Gateway</legend>
              <label>
                <input
                  type="radio"
                  checked={mode === "private"}
                  onChange={() => setMode("private")}
                />
                Grogoni&apos;s private gateway (recommended)
              </label>
              <label>
                <input type="radio" checked={mode === "cloud"} onChange={() => setMode("cloud")} />
                Android SMS Gateway public cloud (run by a third party)
              </label>
            </fieldset>
          ) : null}
          {mode === "cloud" ? (
            <div className="auth-fields">
              <p className="shell-note">
                Message text and phone numbers pass through a server run by the Android SMS Gateway
                project, not by Grogoni, and its webhooks are not signed.
              </p>
              <label>
                Username shown in the app
                <input
                  value={cloudLogin}
                  autoComplete="off"
                  onChange={(event) => setCloudLogin(event.target.value)}
                />
              </label>
              <label>
                Password shown in the app
                <input
                  type="password"
                  autoComplete="off"
                  value={cloudPassword}
                  onChange={(event) => setCloudPassword(event.target.value)}
                />
              </label>
            </div>
          ) : null}
          <ul className="sms-gateway-disclosure">
            {smsGatewayDisclosure.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            I understand
          </label>
          <button type="button" disabled={busy || !accepted} onClick={() => void connect()}>
            {busy ? "Connecting…" : "Connect a phone"}
          </button>
        </div>
      ) : null}

      {pairing !== null ? (
        <div className="sms-gateway-pairing" aria-live="polite">
          <ol>
            <li>
              Install Android SMS Gateway {status?.upstream.app} on the phone (
              <a href={status?.upstream.releaseUrl} target="_blank" rel="noreferrer noopener">
                official release
              </a>
              ).
            </li>
            <li>Open it, allow SMS, then choose Settings → Cloud server → Private server.</li>
            <li>
              Server: <code>{pairing.summary.serverUrl}</code>
            </li>
            <li>
              Sign in with code <strong className="sms-gateway-code">{pairing.summary.code}</strong>
            </li>
          </ol>
          <p className="shell-note">Waiting for the phone… This page updates by itself.</p>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void newCode()}
          >
            Show a new code
          </button>
        </div>
      ) : null}

      {connected && connection !== null ? (
        <div className="sms-gateway-connected">
          {connection.devices.map((device) => (
            <div key={device.id} className="sms-gateway-device">
              <strong>{device.name}</strong> · {lastSeenLabel(device.lastSeenAt)}
              {device.preferred ? " · used for sending" : null}
              {!device.preferred && connection.devices.length > 1 ? (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => void setPreferred(device.id)}
                >
                  Send from this phone
                </button>
              ) : null}
              <ul>
                {device.sims.map((sim) => (
                  <li key={sim.simNumber}>
                    SIM {sim.simNumber}
                    {sim.carrierName ? ` · ${sim.carrierName}` : ""}
                    {sim.phoneNumberHint ? ` · …${sim.phoneNumberHint}` : ""}
                    {sim.available ? "" : " · not in the phone"}
                    <select
                      aria-label={`Use of SIM ${sim.simNumber}`}
                      value={sim.usage ?? ""}
                      disabled={busy || !sim.available}
                      onChange={(event) =>
                        void setSimUsage(
                          device.id,
                          sim.simNumber,
                          (event.target.value || null) as SmsSimUsage | null
                        )
                      }
                    >
                      <option value="">Not chosen</option>
                      <option value="business">Shop messages</option>
                      <option value="personal">Personal — never used by Grogoni</option>
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={connection.preferences.outgoingEnabled}
              disabled={busy}
              onChange={(event) => void setPreference({ outgoingEnabled: event.target.checked })}
            />
            Send SMS from Grogoni through this phone
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={connection.preferences.incomingEnabled}
              disabled={busy}
              onChange={(event) => void setPreference({ incomingEnabled: event.target.checked })}
            />
            Bring customer replies into Grogoni
          </label>
          <p className="shell-note">
            Only replies from numbers your shop texted in the last 30 days or that you allow are
            kept. One-time codes, bank and M-PESA messages are dropped before storage.
          </p>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={connection.agentDispatchStopped}
              disabled={busy}
              onChange={(event) => void setAgentsStopped(event.target.checked)}
            />
            Stop all agent SMS now
          </label>

          <div className="sms-gateway-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void refresh()}
            >
              Check again
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void rotate()}
            >
              Renew webhook keys
            </button>
            {confirmDisconnect ? (
              <>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => void disconnect()}
                >
                  Disconnect and cancel queued SMS
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setConfirmDisconnect(false)}
                >
                  Keep connected
                </button>
              </>
            ) : (
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmDisconnect(true)}
              >
                Disconnect phone
              </button>
            )}
          </div>
        </div>
      ) : null}

      {connection !== null && connection.state === "pairing" && pairing === null ? (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void disconnect()}
        >
          Cancel pairing and start again
        </button>
      ) : null}

      {message !== "" ? (
        <p className="shell-note" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}
