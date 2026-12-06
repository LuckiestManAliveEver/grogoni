import { onboardingRoleGuidance } from "./onboarding-guidance";
import { useEffect, useState } from "react";
import type { MarketplaceOnboardingView, MarketplaceParticipantRole } from "@grogoni/shared-types";
import { getJson, postJson, putJson } from "./api-helpers";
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

/**
 * Initial marketplace onboarding, from Grogoni Shop, on the home screen of a signed-in account.
 * Every step is saved on the server, so it resumes on any device; it disappears once complete, and
 * shows nothing when the server cannot be reached. Shop creation is the app's usual setup (with the
 * owner's phone and PIN); the card only points to it.
 */
export function MarketplaceOnboardingCard({
  hasBusiness,
  onCreateShop,
  api = defaultApi
}: {
  hasBusiness: boolean;
  onCreateShop: () => void;
  api?: OnboardingApi;
}) {
  // Screen stays awake while open: first-run marketplace guidance (docs/frontend/screen-wake-lock.md).
  useScreenWakeLock("onboarding");
  const [view, setView] = useState<MarketplaceOnboardingView | null>(null);
  const [roles, setRoles] = useState<MarketplaceParticipantRole[]>([]);
  const [description, setDescription] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  async function run(step: () => Promise<MarketplaceOnboardingView>) {
    setBusy(true);
    setError(null);
    try {
      const next = await step();
      setView(next);
      if (next.status === "completed") setJustCompleted(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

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
            );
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
          <label className="marketplace-onboarding-consent">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            I understand that shops are listed for buyers to find, that my shop's assistant works
            only for me with the permissions I give it, and that Grogoni Shop cannot see or run my
            shop.
          </label>
          <button type="submit" disabled={busy || roles.length === 0 || !accepted}>
            Continue
          </button>
        </form>
      ) : view.nextStep === "create_shop" ? (
        <>
          <p>Next, set up your shop. It takes your shop name and your phone number.</p>
          <button type="button" onClick={onCreateShop}>
            Set up my shop
          </button>
        </>
      ) : view.nextStep === "provision_agent" ? (
        <>
          <p>Your shop is ready. Now it gets its own assistant, which works only for your shop.</p>
          <button type="button" disabled={busy} onClick={() => void run(api.provision)}>
            Set up my shop's assistant
          </button>
        </>
      ) : view.nextStep === "handover" ? (
        <>
          <p>
            Your shop's assistant takes over from here: it will learn your products, prices and
            customers. Grogoni Shop steps back and keeps no access to your shop.
          </p>
          <button type="button" disabled={busy} onClick={() => void run(api.handover)}>
            Hand over to my shop's assistant
          </button>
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
