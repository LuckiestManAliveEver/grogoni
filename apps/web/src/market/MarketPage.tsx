import { useEffect, useRef, useState, type FormEvent } from "react";

import { deleteJson, fetchFreshJson, getJson, patchJson, postJson, putJson } from "../api-helpers";
import { navigateToBrowserUrl } from "../browser-navigation";
import { apiFetch } from "../lib/api";
import { routes } from "../routes";
import { readStorefrontVisitorId } from "../storefront-visitor";
import "./market-host.css";
import { MarketHome } from "./MarketHome";
import { createKeeperRuntime } from "./market-keeper";
import { browserDictation, createBrowserMarketRuntime } from "./market-runtime";
import { grogoniSpeech, serverDictation } from "./market-voice";
import {
  createGrogoniMarketRuntime,
  loadMarketShops,
  marketSample,
  type BuyerDetails,
  type GrogoniMarketRuntime
} from "./grogoni-market";

/**
 * /market: the 3D market for anyone with the link, outside the app shell. The app's own home (/)
 * hosts the same market through GrogoniMarket with the signed-in person and Grogoni's panel.
 */
export function MarketPage() {
  return <GrogoniMarket me={null} onSell={() => navigateToBrowserUrl(routes.sell)} />;
}

/**
 * The 3D market on Grogoni's public shops (docs/frontend/market.md). The shops load before the
 * world is built, so the plaza's category stalls and the street are stocked from the start. If
 * they cannot load, the market opens on its built-in stalls. The market model, each shop's own
 * agent and the voice go through Grogoni. The runtime is made once: the engine keeps the world,
 * the basket and any live voice session for the life of the page, so the callbacks are read
 * through refs.
 */
export function GrogoniMarket({
  me,
  onSell,
  onPanel,
  hidden = false,
  useModel = true,
  shop = null
}: {
  /** The signed-in person; orders use their name and phone instead of asking. */
  me: BuyerDetails | null;
  onSell: () => void;
  /** Opens Grogoni's messages, orders and account over the market. */
  onPanel?: () => void;
  hidden?: boolean;
  /** False for a visitor without a session: the market model needs one, so the engine's rules answer. */
  useModel?: boolean;
  /** The signed-in person's own shop: they open the market behind its counter ("Selling"). */
  shop?: MarketShop | null;
}) {
  const [runtime, setRuntime] = useState<GrogoniMarketRuntime | null>(null);
  const [ask, setAsk] = useState<{
    shopName: string;
    resolve: (details: BuyerDetails | null) => void;
  } | null>(null);
  const latest = useRef({ me, onSell, onPanel, useModel, shop });
  latest.current = { me, onSell, onPanel, useModel, shop };

  useEffect(() => {
    let cancelled = false;
    const speech = grogoniSpeech();
    const base = createBrowserMarketRuntime({
      dictation: browserDictation() ?? serverDictation({ speaking: speech.speaking }),
      speech
    });
    const post = <T,>(path: string, body: Record<string, unknown>) => postJson<T>(path, body);
    const hasPanel = latest.current.onPanel !== undefined;
    const start = (shops: Awaited<ReturnType<typeof loadMarketShops>>) => {
      if (cancelled) return;
      setRuntime(
        createGrogoniMarketRuntime({
          base,
          shops,
          me: latest.current.me,
          askDetails: (shopName) => new Promise((resolve) => setAsk({ shopName, resolve })),
          sell: () => latest.current.onSell(),
          ...(hasPanel ? { panel: () => latest.current.onPanel?.() } : {}),
          post,
          getAsGuest: (path, capabilityToken) =>
            apiFetch(path, {
              headers: { "X-Grogoni-Storefront-Capability": capabilityToken },
              priority: true
            }),
          visitorId: readStorefrontVisitorId,
          sample: latest.current.useModel ? marketSample(post) : null,
          keeper: keeperFor(latest.current.shop)
        })
      );
    };
    loadMarketShops((path) => getJson(path)).then(start, () => start([]));
    return () => {
      cancelled = true;
    };
  }, []);

  if (runtime === null) {
    return hidden ? null : (
      <main className="market-loading" aria-busy="true">
        <p>Opening the market…</p>
      </main>
    );
  }
  return (
    <>
      <MarketHome runtime={runtime} hidden={hidden || ask !== null} />
      {ask === null || hidden ? null : (
        <BuyerDetailsDialog
          shopName={ask.shopName}
          onDone={(details) => {
            ask.resolve(details);
            setAsk(null);
          }}
        />
      )}
    </>
  );
}

export interface MarketShop {
  businessId: string;
  /** Its storefront id, as the market's shop list knows it. */
  shopId: string;
  name: string;
}

/** The shopkeeper's side, on Grogoni's own routes with the owner's session. */
function keeperFor(shop: MarketShop | null) {
  if (shop === null) return null;
  return createKeeperRuntime({
    ...shop,
    language: () => {
      try {
        return localStorage.getItem("soko-lang") === "sw" ? "sw" : "en";
      } catch {
        return "en";
      }
    },
    api: {
      get: (path) => fetchFreshJson(path),
      post: (path, body) => postJson(path, body),
      patch: (path, body) => patchJson(path, body),
      put: (path, body) => putJson(path, body),
      del: (path) => deleteJson(path)
    }
  });
}

/** Name and phone for the shop, asked once per visit and only when an order needs them. */
function BuyerDetailsDialog({
  shopName,
  onDone
}: {
  shopName: string;
  onDone: (details: BuyerDetails | null) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && phone.trim()) onDone({ name: name.trim(), phone: phone.trim() });
  };
  return (
    <div
      className="market-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="market-dialog-title"
    >
      <form onSubmit={submit}>
        <h2 id="market-dialog-title">Your name and phone</h2>
        <p>{shopName} needs them to take your order and reach you about it.</p>
        <label>
          Name
          <input
            ref={first}
            value={name}
            autoComplete="name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          Phone
          <input
            value={phone}
            type="tel"
            autoComplete="tel"
            onChange={(event) => setPhone(event.target.value)}
          />
        </label>
        <div className="market-dialog-actions">
          <button type="button" onClick={() => onDone(null)}>
            Not now
          </button>
          <button type="submit" disabled={!name.trim() || !phone.trim()}>
            Send my order
          </button>
        </div>
      </form>
    </div>
  );
}
