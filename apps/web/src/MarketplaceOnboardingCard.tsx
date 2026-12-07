import { onboardingRoleGuidance } from "./onboarding-guidance";
import { useEffect, useRef, useState } from "react";
import type { MarketplaceOnboardingView, MarketplaceParticipantRole } from "@grogoni/shared-types";
import { getJson, postJson, putJson } from "./api-helpers";
import { isRetryableApiRequestError } from "./lib/api";
import { getUserFacingErrorMessage } from "./user-facing-error";
import { MarketplaceAdsStrip } from "./MarketplaceAdsStrip";
import { useScreenWakeLock } from "./wake-lock/screen-wake-lock";
import { merchantCopy } from "./merchant-copy";
import "./merchant-shell.css";

/**
 * The one first-run question (docs/marketplace/onboarding.md): three picture answers that each set
 * one participant role. The other roles stay one tap away under "Other ways to use Grogoni".
 */
const firstRunAnswers: {
  role: MarketplaceParticipantRole;
  title: "buy" | "sell" | "work";
  icon: string;
}[] = [
  { role: "customer", title: "buy", icon: "M3 4h2l2.5 11h11L21 7H6.5M9 19h.01M17 19h.01" },
  { role: "small_business", title: "sell", icon: "M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18M9 20v-6h6v6" },
  {
    role: "sales_representative",
    title: "work",
    icon: "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M17 8v6M14 11h6"
  }
];
const firstRunRoles = new Set(firstRunAnswers.map((answer) => answer.role));

/** Plain words for each way of taking part (docs/marketplace/onboarding.md). */
export const participantRoleLabels: Record<MarketplaceParticipantRole, string> = {
  customer: "I want to buy",
  photo_seller: "I sell from photos",
  sales_representative: "I'm a sales rep",
  small_business: "I run a shop or wholesale business",
  reseller: "I resell",
  online_business: "I already sell online",
  external_agent: "I'm connecting an agent"
};
const shopRoles = new Set<MarketplaceParticipantRole>([
  "photo_seller",
  "small_business",
  "reseller",
  "online_business"
]);

export interface OnboardingApi {
  load: () => Promise<MarketplaceOnboardingView>;
  update: (body: Record<string, unknown>) => Promise<MarketplaceOnboardingView>;
  provision: () => Promise<MarketplaceOnboardingView>;
  handover: () => Promise<MarketplaceOnboardingView>;
}

const defaultApi: OnboardingApi = {
  load: () => getJson<MarketplaceOnboardingView>("/v1/onboarding"),
  update: (body) => putJson<MarketplaceOnboardingView>("/v1/onboarding", body),
  provision: () => postJson<MarketplaceOnboardingView>("/v1/onboarding/provision", {}),
  handover: () => postJson<MarketplaceOnboardingView>("/v1/onboarding/handover", {})
};

/** Waits before each automatic retry of a step the server was too busy to answer. */
export const onboardingRetryDelaysMs = [2_000, 5_000, 10_000];

/**
 * Initial marketplace onboarding, from Grogoni Shop, on the home screen of a signed-in account.
 * Every step is saved on the server, so it resumes on any device; it disappears once complete, and
 * shows nothing when the server cannot be reached. Shop creation is the app's usual setup (with the
 * owner's phone and PIN); the card only points to it.
 */
export function MarketplaceOnboardingCard({
  hasBusiness,
  onCreateShop,
  api = defaultApi,
  retryDelaysMs = onboardingRetryDelaysMs
}: {
  hasBusiness: boolean;
  onCreateShop: () => void;
  api?: OnboardingApi;
  retryDelaysMs?: readonly number[];
}) {
  // Screen stays awake while open: first-run marketplace guidance (docs/frontend/screen-wake-lock.md).
  useScreenWakeLock("onboarding");
  const [view, setView] = useState<MarketplaceOnboardingView | null>(null);
  const [roles, setRoles] = useState<MarketplaceParticipantRole[]>([]);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // Role pointers are shown once, right after this person finishes; never on later visits.
  const [justCompleted, setJustCompleted] = useState(false);
  const firstRun = merchantCopy().firstRun;

  useEffect(() => {
    let live = true;
    api
      .load()
      .then((next) => {
        if (!live) return;
        setView(next);
        setRoles(next.participantRoles);
        setDescription(next.businessDescription ?? "");
      })
      .catch(() => live && setView(null));
    return () => {
      live = false;
    };
    // A new shop moves onboarding on; reload then.
  }, [api, hasBusiness]);

  // A busy or unreachable server is retried quietly ("Retrying…") before anything is shown as
  // failed; other errors, and the last failed retry, show plain words and a Try again button.
  async function run(step: () => Promise<MarketplaceOnboardingView>, retry = false) {
    setBusy(true);
    setError(null);
    try {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const next = await step();
          setView(next);
          if (next.status === "completed") setJustCompleted(true);
          return next;
        } catch (caught) {
          const delay = retry ? retryDelaysMs[attempt] : undefined;
          if (delay === undefined || !isRetryableApiRequestError(caught)) {
            setError(getUserFacingErrorMessage(caught, "That did not work. Try again."));
            return null;
          }
          setRetrying(true);
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    } finally {
      setRetrying(false);
      setBusy(false);
    }
  }

  // Once the shop exists, its assistant is set up and takes over without two more taps. Each step
  // runs once per visit; if one fails, its button is shown so the owner can try again.
  const autoRan = useRef(new Set<string>());
  const autoStep = view?.status === "completed" ? null : (view?.nextStep ?? null);
  useEffect(() => {
    if (busy || error !== null) return;
    if (autoStep !== "provision_agent" && autoStep !== "handover") return;
    if (autoRan.current.has(autoStep)) return;
    autoRan.current.add(autoStep);
    void run(autoStep === "provision_agent" ? api.provision : api.handover, true);
    // run is recreated each render; the step is what matters.
  }, [autoStep, busy, error, api]);

  if (view === null || dismissed) return null;
  if (view.status === "completed" && view.introduction === null && !justCompleted) return null;
  const guidance = justCompleted ? (
    <ul className="marketplace-onboarding-guidance">
      {onboardingRoleGuidance(view.participantRoles).map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  ) : null;

  return (
    <section className="marketplace-onboarding" aria-label="Getting started on Grogoni">
      <p className="marketplace-onboarding-from">From Grogoni Shop</p>
      {view.introduction ? (
        <>
          <p>{view.introduction.message}</p>
          {guidance}
          <button type="button" onClick={() => setDismissed(true)}>
            Meet {view.introduction.agentName}
          </button>
        </>
      ) : view.status === "completed" ? (
        <>
          <p>You're all set.</p>
          {guidance}
          <button type="button" onClick={() => setDismissed(true)}>
            Done
          </button>
        </>
      ) : view.nextStep === "choose_roles" || view.nextStep === "accept_terms" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(() =>
              api.update({
                participantRoles: roles,
                acceptTerms: true,
                ...(roles.some((role) => shopRoles.has(role))
                  ? { businessDescription: description.trim() || null }
                  : {})
              })
            ).then((next) => {
              // Someone who chose Sell goes straight on to open their shop.
              if (next?.nextStep === "create_shop" && !hasBusiness) onCreateShop();
            });
          }}
        >
          <p className="marketplace-onboarding-question">{firstRun.question}</p>
          <p className="marketplace-onboarding-hint">{firstRun.changeAnytime}</p>
          <div
            className="marketplace-onboarding-answers"
            role="group"
            aria-label={firstRun.question}
          >
            {firstRunAnswers.map((answer) => (
              <button
                key={answer.role}
                type="button"
                className="marketplace-onboarding-answer"
                aria-pressed={roles.includes(answer.role)}
                onClick={() =>
                  setRoles((current) =>
                    current.includes(answer.role)
                      ? current.filter((item) => item !== answer.role)
                      : [...current, answer.role]
                  )
                }
              >
                <svg
                  viewBox="0 0 24 24"
                  width="28"
                  height="28"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d={answer.icon} />
                </svg>
                <span>
                  <strong>{firstRun[answer.title]}</strong>
                  <small>{firstRun[`${answer.title}Hint`]}</small>
                </span>
              </button>
            ))}
          </div>
          <details className="marketplace-onboarding-more">
            <summary>{firstRun.otherWays}</summary>
            <div className="marketplace-onboarding-roles">
              {(Object.keys(participantRoleLabels) as MarketplaceParticipantRole[])
                .filter((role) => !firstRunRoles.has(role))
                .map((role) => (
                  <button
                    key={role}
                    type="button"
                    aria-pressed={roles.includes(role)}
                    onClick={() =>
                      setRoles((current) =>
                        current.includes(role)
                          ? current.filter((item) => item !== role)
                          : [...current, role]
                      )
                    }
                  >
                    {participantRoleLabels[role]}
                  </button>
                ))}
            </div>
          </details>
          {roles.some((role) => shopRoles.has(role)) ? (
            <label>
              What do you sell? (optional)
              <textarea
                maxLength={500}
                rows={2}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          ) : null}
          <div className="marketplace-onboarding-submit">
            <button type="submit" disabled={busy || roles.length === 0}>
              Continue
            </button>
            <p className="marketplace-onboarding-consent">
              By continuing, you agree that shops are listed for buyers to find, your shop&apos;s
              assistant works only for you, and Grogoni Shop cannot see or run your shop.
            </p>
          </div>
        </form>
      ) : view.nextStep === "create_shop" ? (
        <>
          <p>Next, set up your shop. It takes your shop name and your phone number.</p>
          <button type="button" onClick={onCreateShop}>
            Set up my shop
          </button>
        </>
      ) : view.nextStep === "provision_agent" || view.nextStep === "handover" ? (
        <>
          <p>
            Your shop is ready. Its own assistant is taking over: it works only for your shop, and
            Grogoni Shop keeps no access to it.
          </p>
          {retrying ? <p role="status">Retrying…</p> : null}
          {error ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(view.nextStep === "provision_agent" ? api.provision : api.handover, true)
              }
            >
              Try again
            </button>
          ) : null}
        </>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}

/** The home screen's marketplace row: onboarding for a signed-in account, then the ads. */
export function HomeMarketplace(props: {
  signedIn: boolean;
  hasBusiness: boolean;
  onCreateShop: () => void;
}) {
  return (
    <>
      {props.signedIn ? (
        <MarketplaceOnboardingCard
          hasBusiness={props.hasBusiness}
          onCreateShop={props.onCreateShop}
        />
      ) : null}
      <MarketplaceAdsStrip />
    </>
  );
}
