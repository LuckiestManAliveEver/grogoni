import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApi } from "../services/api/src/app";

// Live host (docs/commerce/live-host.md) on the full Node API: the owner sets up a host with a
// photo, the storefront offers it, a guest's capability gets a signed ticket, the photo is served
// for the video model, and the ticket buys a showrunner clip.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// The smallest valid PNG header the server's type check accepts.
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1)
]).toString("base64");

type App = ReturnType<typeof buildApi>;

async function call(
  app: App,
  method: "GET" | "POST" | "PUT",
  url: string,
  payload?: unknown,
  cookie?: string
) {
  return app.inject({
    method,
    url,
    headers: {
      ...(payload === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {})
    },
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) })
  });
}

async function owner(app: App) {
  const signup = await call(app, "POST", "/auth/pin/signup", {
    method: "phone",
    contact: "254700000187",
    pin: "3187"
  });
  const raw = signup.headers["set-cookie"];
  const cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(";")[0] ?? "";
  const created = await call(
    app,
    "POST",
    "/businesses",
    { name: "Mama Mboga", language: "en" },
    cookie
  );
  expect(created.statusCode, created.body).toBe(200);
  const business = created.json().business as { id: string; grogoniId: string };
  const product = await call(
    app,
    "POST",
    `/businesses/${business.id}/products`,
    { name: "Mangoes", unit: "kg", quantity: 10, buyingPrice: 150, sellingPrice: 250 },
    cookie
  );
  expect(product.statusCode, product.body).toBe(200);
  return { cookie, business };
}

describe("live host on the Node API", () => {
  it("lets an owner set up a host that storefront guests can watch", async () => {
    vi.stubEnv("LIVE_HOST_ENABLED", "true");
    vi.stubEnv("FAL_KEY", "fal-test-key");
    vi.stubEnv("OPENROUTER_API_KEY", "sk-or-test");
    const fetch = vi.fn(async () =>
      Response.json({
        model: "openai/gpt-6-luna",
        choices: [
          {
            message: {
              content: JSON.stringify({
                move: "use idea",
                action: "Amina smiles.",
                line: "Two hundred and fifty shillings a kilo, you guys.",
                chips: []
              })
            }
          }
        ]
      })
    );
    vi.stubGlobal("fetch", fetch);
    const app = buildApi({ webRoot: false });
    try {
      const { cookie, business } = await owner(app);
      const path = `/businesses/${business.id}/live-host`;

      const empty = await call(app, "GET", path, undefined, cookie);
      expect(empty.statusCode, empty.body).toBe(200);
      expect(empty.json()).toEqual({ platformEnabled: true, profile: null, photoUrl: null });
      const before = await call(app, "GET", `/public/storefronts/${business.grogoniId}`);
      expect(before.json().liveHost).toBeUndefined();

      const badPhoto = await call(
        app,
        "PUT",
        path,
        {
          profile: {
            name: "Amina",
            pronoun: "she",
            look: "A woman behind a fruit stall.",
            shopNotes: ""
          },
          photo: { contentType: "image/jpeg", contentBase64: png }
        },
        cookie
      );
      expect(badPhoto.statusCode).toBe(400);
      expect(badPhoto.json().code).toBe("live_host_photo_invalid");

      const saved = await call(
        app,
        "PUT",
        path,
        {
          profile: {
            name: "Amina",
            pronoun: "she",
            look: "A woman behind a fruit stall.",
            shopNotes: "Same-day delivery in Westlands."
          },
          photo: { contentType: "image/png", contentBase64: png }
        },
        cookie
      );
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.json().profile.name).toBe("Amina");
      expect(saved.json().photoUrl).toBe(
        `/public/storefronts/${business.grogoniId}/live-host/photo`
      );

      const storefront = await call(app, "GET", `/public/storefronts/${business.grogoniId}`);
      expect(storefront.json().liveHost).toEqual({ hostName: "Amina" });

      const photo = await call(app, "GET", saved.json().photoUrl);
      expect(photo.statusCode).toBe(200);
      expect(photo.headers["content-type"]).toBe("image/png");

      // Anyone but the owner is refused the settings.
      const stranger = await call(app, "GET", path);
      expect(stranger.statusCode).toBeGreaterThanOrEqual(400);

      const guest = await call(app, "POST", `/public/storefronts/${business.grogoniId}/sessions`, {
        visitorId: "live-host-visitor-1"
      });
      expect(guest.statusCode, guest.body).toBe(200);
      const refused = await call(
        app,
        "POST",
        `/public/storefronts/${business.grogoniId}/live-host`,
        {
          capabilityToken: "not-a-real-token"
        }
      );
      expect(refused.statusCode).toBe(401);
      const issued = await call(
        app,
        "POST",
        `/public/storefronts/${business.grogoniId}/live-host`,
        {
          capabilityToken: guest.json().capabilityToken
        }
      );
      expect(issued.statusCode, issued.body).toBe(200);
      const ticket = issued.json();
      expect(ticket.scenario.products).toHaveLength(1);
      expect(ticket.scenario.products[0]).toMatchObject({ name: "Mangoes", sellingPrice: 250 });
      expect(ticket.video).toEqual({ resolution: "768p", maxSeconds: 90 });
      const productId = ticket.scenario.products[0].id as string;
      expect(ticket.openings[productId].prompt).toContain("Mangoes");

      const beat = await call(app, "POST", "/public/live-host/beat", {
        ticket: ticket.ticket,
        productId,
        history: [],
        question: null,
        seconds: 8.5,
        typing: false,
        answeredDraft: null
      });
      expect(beat.statusCode, beat.body).toBe(200);
      expect(beat.json().line).toBe("Two hundred and fifty shillings a kilo, you guys.");
      const sent = JSON.parse(
        String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)
      );
      expect(sent.messages[0].content).toContain("Price: KES 250 per kg");

      // Removing the host takes it off the storefront and deletes the photo.
      const removed = await call(app, "PUT", path, { profile: null }, cookie);
      expect(removed.json()).toEqual({ platformEnabled: true, profile: null, photoUrl: null });
      const after = await call(app, "GET", `/public/storefronts/${business.grogoniId}`);
      expect(after.json().liveHost).toBeUndefined();
      expect((await call(app, "GET", saved.json().photoUrl)).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("offers no live host when the platform has them off", async () => {
    const app = buildApi({ webRoot: false });
    try {
      const { cookie, business } = await owner(app);
      const settings = await call(
        app,
        "GET",
        `/businesses/${business.id}/live-host`,
        undefined,
        cookie
      );
      expect(settings.json().platformEnabled).toBe(false);
      const guest = await call(app, "POST", `/public/storefronts/${business.grogoniId}/sessions`, {
        visitorId: "live-host-visitor-2"
      });
      const issued = await call(
        app,
        "POST",
        `/public/storefronts/${business.grogoniId}/live-host`,
        {
          capabilityToken: guest.json().capabilityToken
        }
      );
      expect(issued.statusCode).toBe(503);
    } finally {
      await app.close();
    }
  });
});
