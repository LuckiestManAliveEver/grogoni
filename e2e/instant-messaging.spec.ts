import { expect, test, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { buildShopCapabilities } from "../services/api/src/cp2/domains/shop-hub/capabilities";
import { createVoiceServices } from "../services/api/src/cp2/voice/voice-speech";
import { voiceCallRecordText } from "../services/api/src/cp2/domains/messaging/voice-call-record";

// Controlled transport gates. These numbers describe the browser under injected latency and
// failures, never production API or carrier latency. The API is a fixture served on 127.0.0.1:4000.

interface FixtureOptions {
  /** Delay before POST /v1/messages answers. */
  ackDelayMs?: number;
  /** The first N message POSTs fail at the network level (no response). */
  failFirstPosts?: number;
  /** When set, an agent turn completes this long after its message is accepted. */
  replyAfterMs?: number;
  /** What the microphone is heard saying, utterance by utterance (then the default sentence). */
  transcripts?: string[];
  /** The mode the account's session context resumes in (default: seller). */
  sessionMode?: "seller" | "marketplace";
}

const business = {
  id: "instant-shop",
  name: "Fixture shop",
  language: "en",
  role: "owner",
  grogoniId: "instant-shop"
};
const session = {
  account: { id: "instant-account" },
  user: { id: "instant-user", displayName: "Owner", language: "en" },
  session: { id: "instant-session", expiresAt: "2099-01-01T00:00:00Z" }
};
const conversationFixture = (id: string, title: string) => ({
  id,
  accountId: "instant-account",
  kind: "personal",
  conversationType: "DAEMON",
  activeShopId: business.id,
  title,
  hasHumanRecipient: false,
  isPermanentDaemon: false,
  createdAt: "2026-11-18T00:00:00Z",
  updatedAt: "2026-11-18T00:00:00Z",
  lastMessage: null,
  unreadCount: 0,
  participant: { id: `${id}-participant`, role: "account", accountId: "instant-account" }
});

/** 0.1 s of silence, 8 kHz mono 8-bit: what the fixture's text-to-speech "says". */
const silentWavBase64 = (() => {
  const samples = 800;
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  return wav.toString("base64");
})();

async function mountFixture(page: Page, options: FixtureOptions = {}) {
  page.on("pageerror", (error) => console.error(error.message));
  await page.setViewportSize({ width: 360, height: 800 });
  const conversations = [
    conversationFixture("instant-chat", "Fixture session"),
    conversationFixture("instant-chat-b", "Second session")
  ];
  const messages = new Map<string, Record<string, unknown>[]>(
    conversations.map((item) => [item.id, []])
  );
  const submitted: string[] = [];
  const created: unknown[] = [];
  const voiceCalls: Array<Record<string, unknown>> = [];
  const spokenTexts: string[] = [];
  const turns = new Map<string, { conversationId: string; readyAt: number; reply: string }>();
  let failuresLeft = options.failFirstPosts ?? 0;
  // page.route still intercepts while the context is offline, so the fixture refuses requests
  // itself, as a real dropped network would.
  // threadReadDelayMs: a thread read answers this late, with the messages it had when it arrived.
  const network = { offline: false, threadReadDelayMs: 0 };
  const threadsServed = new Set<string>();
  const runtimeSessions: string[] = [];
  let sequence = 0;
  const nextSequence = () => (sequence += 1);
  await page.route("http://127.0.0.1:4000/**", async (route) => {
    if (network.offline) return route.abort("internetdisconnected");
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (["/health", "/health/ready"].includes(path)) return json({ ok: true });
    if (["/session", "/auth/bootstrap"].includes(path)) return json(session);
    if (path === "/v1/session/context")
      return json({
        accountId: "instant-account",
        mode: options.sessionMode ?? "seller",
        activeShopId: business.id,
        activeSurface: "messenger",
        conversationId: conversations[0]!.id,
        shops: [
          {
            business,
            membership: { role: "owner", businessId: business.id, userId: "instant-user" }
          }
        ],
        sessionVersion: 1
      });
    if (path === "/businesses")
      return json({
        businesses: [
          {
            business,
            membership: { role: "owner", businessId: business.id, userId: "instant-user" }
          }
        ]
      });
    if (path === "/v1/conversations" && request.method() === "POST") {
      const body = request.postDataJSON();
      created.push(body);
      const direct = {
        ...conversationFixture("instant-direct", String(body.recipient)),
        conversationType: "DIRECT",
        hasHumanRecipient: true
      };
      if (!conversations.some((item) => item.id === direct.id)) {
        conversations.push(direct);
        messages.set(direct.id, []);
      }
      return json({ conversation: direct, participants: [], messages: [], typing: [] });
    }
    if (path === "/v1/conversations") return json({ conversations });
    const thread = conversations.find((item) => path === `/v1/conversations/${item.id}`);
    if (thread) {
      threadsServed.add(thread.id);
      // Delta reads as the API serves them: a cursor, and ?since= returns only newer messages.
      const since = new URL(request.url()).searchParams.get("since");
      const all = messages.get(thread.id)!;
      const delta = since !== null && Number(since) <= sequence;
      const answer = {
        conversation: thread,
        participants: [],
        messages: delta ? all.filter((item) => Number(item.serverSequence) > Number(since)) : all,
        messageCursor: String(sequence),
        isDelta: delta,
        typing: [],
        channels: []
      };
      if (network.threadReadDelayMs > 0)
        await new Promise((resolve) => setTimeout(resolve, network.threadReadDelayMs));
      return json(answer);
    }
    if (path.endsWith("/runtime/sessions")) {
      if (request.method() !== "POST") return json([]);
      // One runtime session per conversation, bound to the conversation the client names.
      const conversationId = String(request.postDataJSON()?.conversationId ?? conversations[0]!.id);
      runtimeSessions.push(conversationId);
      return json({
        id: `runtime-${conversationId}`,
        businessId: business.id,
        conversationId,
        status: "active",
        turnCount: 0
      });
    }
    if (path === "/v1/messages") {
      const payload = request.postDataJSON();
      submitted.push(payload.clientMessageId);
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        return route.abort("internetdisconnected");
      }
      await new Promise((resolve) => setTimeout(resolve, options.ackDelayMs ?? 50));
      const list = messages.get(payload.conversationId) ?? [];
      // The server deduplicates on clientMessageId: a retry returns the stored message.
      const existing = list.find((item) => item.clientMessageId === payload.clientMessageId);
      const message = existing ?? {
        id: `server-${payload.clientMessageId}`,
        conversationId: payload.conversationId,
        clientMessageId: payload.clientMessageId,
        author: "user",
        authorId: "instant-user",
        content: payload.content,
        status: "sent",
        createdAt: payload.clientTimestamp ?? new Date().toISOString(),
        deletedAt: null,
        replyToMessageId: null,
        reactions: []
      };
      if (!existing) list.push({ ...message, serverSequence: nextSequence() });
      if (options.replyAfterMs !== undefined && !turns.has(String(message.id)))
        turns.set(String(message.id), {
          conversationId: payload.conversationId,
          readyAt: Date.now() + options.replyAfterMs,
          reply: `Reply to ${(payload.content as { text?: string }).text ?? "message"}`
        });
      return json({
        ...message,
        processing: {
          correlationId: message.id,
          turnId: message.id,
          status: "pending",
          errorCode: null,
          retryable: false
        }
      });
    }
    if (path.startsWith("/v1/agent-turns/")) {
      const id = decodeURIComponent(path.split("/").at(-1)!);
      const turn = turns.get(id);
      const pending = {
        processing: {
          correlationId: id,
          turnId: id,
          status: "pending",
          errorCode: null,
          retryable: false
        }
      };
      if (!turn) return json(pending);
      const wait = Math.max(0, Math.min(turn.readyAt - Date.now(), 2_000));
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (Date.now() < turn.readyAt) return json(pending);
      const reply = {
        id: `reply-${id}`,
        conversationId: turn.conversationId,
        clientMessageId: `reply-${id}`,
        author: "agent",
        authorId: "instant-account-agent",
        content: { type: "text", text: turn.reply },
        status: "sent",
        createdAt: new Date().toISOString(),
        deletedAt: null,
        replyToMessageId: id,
        reactions: []
      };
      const list = messages.get(turn.conversationId)!;
      if (!list.some((item) => item.id === reply.id))
        list.push({ ...reply, serverSequence: nextSequence() });
      return json({
        agentMessage: reply,
        processing: { ...pending.processing, status: "completed" }
      });
    }
    if (path.endsWith("/capabilities"))
      return json(
        buildShopCapabilities({
          businessId: business.id,
          role: "owner",
          setupStates: {},
          now: new Date("2026-11-18")
        })
      );
    if (path === "/v1/voice/transcribe")
      return json({ text: options.transcripts?.shift() ?? "Add two crates of soda" });
    if (path === "/v1/voice/speak") {
      spokenTexts.push(String((request.postDataJSON() as { text?: unknown }).text));
      return json({ audioBase64: silentWavBase64, contentType: "audio/wav" });
    }
    const voiceCall = /^\/v1\/conversations\/([^/]+)\/voice-calls$/u.exec(path);
    if (voiceCall && request.method() === "POST") {
      const body = request.postDataJSON() as Record<string, unknown>;
      voiceCalls.push({ conversationId: voiceCall[1], ...body });
      const list = messages.get(voiceCall[1]!)!;
      const note = {
        id: `call-${String(body.callId)}`,
        conversationId: voiceCall[1],
        clientMessageId: `call-${String(body.callId)}`,
        author: "system",
        authorId: "instant-user",
        content: {
          type: "text",
          text: voiceCallRecordText(
            Date.parse(String(body.endedAt)) - Date.parse(String(body.startedAt)),
            (body.messageIds as unknown[]).length
          )
        },
        status: "delivered",
        createdAt: new Date().toISOString(),
        deletedAt: null,
        replyToMessageId: null,
        reactions: []
      };
      if (!list.some((item) => item.id === note.id))
        list.push({ ...note, serverSequence: nextSequence() });
      return json({ message: note });
    }
    if (path === "/roles/check") return json({ allowed: true });
    if (path === "/v1/e2ee/devices")
      return json({ id: "instant-device", accountId: "instant-account" });
    if (path === "/auth/oauth/providers") return json({ providers: [] });
    if (path === "/v1/marketplace-intro") return json({ completedAt: "2026-11-18T00:00:00Z" });
    return json({ code: "fixture_unavailable", message: "Unavailable in fixture." }, 404);
  });
  await page.addInitScript((business) => {
    localStorage.setItem("grogoni.marketplace-intro.completed.v1", "true");
    localStorage.setItem("grogoni.chatFirst.activeBusiness", JSON.stringify(business));
    localStorage.setItem("grogoni.chatFirst.mode", "seller");
  }, business);
  const open = async (
    conversationId = conversations[0]!.id,
    area: "workspace" | "marketplace" = "workspace"
  ) => {
    await page.goto(`/${area}/conversations/${conversationId}`);
    const composer = page.getByRole("textbox", { name: "Message", exact: true });
    await expect(composer).toBeVisible({ timeout: 25_000 });
    return composer;
  };
  const setOffline = async (offline: boolean) => {
    network.offline = offline;
    await page.context().setOffline(offline);
  };
  /** Resolves once the app has loaded this thread from the API (the composer is ready to send). */
  const threadLoaded = (conversationId = conversations[0]!.id) =>
    expect.poll(() => threadsServed.has(conversationId), { timeout: 25_000 }).toBe(true);
  /** A message from someone else arrives on the server (no request from this browser). */
  const receive = (conversationId: string, text: string) => {
    const id = `inbound-${sequence + 1}`;
    messages.get(conversationId)!.push({
      id,
      conversationId,
      clientMessageId: id,
      author: "agent",
      authorId: "instant-account-agent",
      content: { type: "text", text },
      status: "sent",
      createdAt: new Date().toISOString(),
      deletedAt: null,
      replyToMessageId: null,
      reactions: [],
      serverSequence: nextSequence()
    });
  };
  return {
    messages,
    submitted,
    created,
    voiceCalls,
    spokenTexts,
    runtimeSessions,
    open,
    setOffline,
    network,
    threadLoaded,
    receive
  };
}

for (const [profile, ackDelayMs] of [
  ["normal", 50],
  ["mobile-300ms", 300],
  ["slow-server", 1500]
] as const) {
  test(`composer accepts two messages before replies on ${profile}`, async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    const fixture = await mountFixture(page, { ackDelayMs });
    const composer = await fixture.open();
    // Agent chats use the home shell (no thread header): the session is identified by its URL.
    await expect(page.locator(".messenger-thread-header")).toHaveCount(0);
    await composer.fill("First fixture question");
    await composer.press("Enter");
    await expect(page.locator(".message-list")).toContainText("First fixture question");
    await expect(composer).toBeEnabled();
    await composer.fill("Second fixture question");
    await composer.press("Enter");
    await expect(page.locator(".message-list")).toContainText("Second fixture question");
    await expect.poll(() => fixture.submitted.length).toBe(2);
    expect(new Set(fixture.submitted).size).toBe(2);
    const measurements = await page.evaluate(() =>
      performance.getEntriesByName("message.send.accepted_ms").map((entry) => entry.duration)
    );
    expect(measurements).toHaveLength(2);
    expect(Math.max(...measurements)).toBeLessThan(100);
    await testInfo.attach("controlled-acceptance-metrics.json", {
      body: JSON.stringify({ profile, ackDelayMs, acceptedMs: measurements }),
      contentType: "application/json"
    });
  });
}

test("a slow model never blocks the composer, and the reply lands under its message", async ({
  page
}) => {
  test.setTimeout(60_000);
  const fixture = await mountFixture(page, { replyAfterMs: 4_000 });
  const composer = await fixture.open();
  await composer.fill("Slow model question");
  await composer.press("Enter");
  await expect(page.locator(".message-list")).toContainText("Slow model question");
  // While the model is still thinking the user keeps typing and sending.
  await composer.fill("Follow-up while waiting");
  await composer.press("Enter");
  await expect(page.locator(".message-list")).toContainText("Follow-up while waiting");
  await expect.poll(() => fixture.submitted.length).toBe(2);
  await expect(page.locator(".message-list")).toContainText("Reply to Slow model question", {
    timeout: 20_000
  });
  const text = await page.locator(".message-list").innerText();
  expect(text.indexOf("Slow model question")).toBeLessThan(
    text.indexOf("Reply to Slow model question")
  );
});

test("a failed send is retried with the same message id and ends sent, without a duplicate", async ({
  page
}) => {
  test.setTimeout(60_000);
  const fixture = await mountFixture(page, { failFirstPosts: 1 });
  const composer = await fixture.open();
  await composer.fill("Sent through a dropped connection");
  await composer.press("Enter");
  await expect(page.locator(".message-list")).toContainText("Sent through a dropped connection");
  await expect(page.locator(".message-list")).toContainText(/Not sent/u);
  const retry = page.getByRole("button", { name: "Retry message" });
  // The automatic quick resend may win the race against the tap; both must end the same way.
  if (await retry.isVisible().catch(() => false)) await retry.click().catch(() => undefined);
  await expect
    .poll(() => fixture.messages.get("instant-chat")!.length, { timeout: 20_000 })
    .toBe(1);
  await expect(page.locator(".message-list")).not.toContainText(/Not sent/u, { timeout: 20_000 });
  expect(fixture.submitted.length).toBeGreaterThanOrEqual(2);
  expect(new Set(fixture.submitted).size).toBe(1);
});

test("messages typed offline wait, then send in typed order on reconnect and survive a reload", async ({
  page
}) => {
  test.setTimeout(90_000);
  const fixture = await mountFixture(page);
  const composer = await fixture.open();
  await fixture.threadLoaded();
  await page.waitForLoadState("networkidle");
  await fixture.setOffline(true);
  await composer.fill("Offline first");
  await composer.press("Enter");
  await composer.fill("Offline second");
  await composer.press("Enter");
  await expect(page.locator(".message-list")).toContainText("Offline first");
  await expect(page.locator(".message-list")).toContainText("Offline second");
  expect(fixture.messages.get("instant-chat")).toHaveLength(0);
  await fixture.setOffline(false);
  await expect
    .poll(() => fixture.messages.get("instant-chat")!.length, { timeout: 30_000 })
    .toBe(2);
  const texts = fixture.messages
    .get("instant-chat")!
    .map((message) => (message.content as { text: string }).text);
  expect(texts).toEqual(["Offline first", "Offline second"]);
  // After a reload the thread shows each message exactly once.
  await fixture.open();
  const list = page.locator(".message-list");
  // The phone's copy shows first and the server's answer replaces it (#86): wait for both.
  await expect(list).toContainText("Offline first");
  await expect(list).toContainText("Offline second");
  // The phone's copy is replaced by the server's: wait until each shows, and never twice.
  let mostShown = 0;
  await expect
    .poll(async () => {
      const shown = await list.innerText();
      const counts = [
        shown.split("Offline first").length - 1,
        shown.split("Offline second").length - 1
      ];
      mostShown = Math.max(mostShown, ...counts);
      return counts;
    })
    .toEqual([1, 1]);
  expect(mostShown, "a message showed twice during the swap").toBe(1);
});

test("a send accepted while an older thread read is in flight stays, once, at the end", async ({
  page
}) => {
  test.setTimeout(60_000);
  const fixture = await mountFixture(page);
  const composer = await fixture.open();
  await fixture.threadLoaded();
  await page.waitForLoadState("networkidle");
  // From now on a thread read answers 1.5 s late, with what the server had when it was asked.
  fixture.network.threadReadDelayMs = 1_500;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await composer.fill("Sent during a slow read");
  await composer.press("Enter");
  await expect.poll(() => fixture.messages.get("instant-chat")!.length).toBe(1);
  // Through the stale answer landing and the reads after it: always shown, once, and last.
  const list = page.locator(".message-list");
  for (let elapsed = 0; elapsed < 4_000; elapsed += 200) {
    const text = await list.innerText();
    expect(text.split("Sent during a slow read").length - 1).toBe(1);
    expect(text.indexOf("Sent during a slow read")).toBeGreaterThan(text.indexOf("Karibu"));
    await page.waitForTimeout(200);
  }
  fixture.network.threadReadDelayMs = 0;
});

test("New Message opens the picker and starts a Grogoni chat with a typed Kenyan number", async ({
  page
}) => {
  test.setTimeout(60_000);
  const fixture = await mountFixture(page);
  // Wide enough for the conversation list to sit beside the thread (on a phone it is swiped in).
  await page.setViewportSize({ width: 1280, height: 800 });
  await fixture.open();
  const start = page.getByRole("button", { name: "Message a phone number or email" });
  await expect(start).toBeVisible({ timeout: 25_000 });
  await start.click();
  const picker = page.getByRole("region", { name: "New message recipient" });
  await expect(picker).toBeVisible();
  await picker.getByLabel("Name, phone number or email").fill("0712 345678");
  await expect(picker).toContainText("+254712345678");
  await expect(picker.getByRole("button", { name: "Send as SMS" })).toBeVisible();
  await picker.getByRole("button", { name: "Open Grogoni chat" }).click();
  await expect.poll(() => fixture.created.length).toBe(1);
  expect(fixture.created[0]).toMatchObject({ recipient: "+254712345678" });
  // A chat with a person has its own header and no voice call to the agent.
  await page
    .getByRole("button", { name: /\+254712345678/u })
    .first()
    .click();
  await expect(page.locator(".messenger-thread-header")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".voice-call-title")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /voice call with/u })).toHaveCount(0);
});

test("a message that arrives while the thread is open appears without a reload", async ({
  page
}) => {
  test.setTimeout(60_000);
  const fixture = await mountFixture(page);
  await fixture.open();
  await fixture.threadLoaded();
  // Let the thread settle so its last read and its cursor are recent (the regression served the
  // same ?since= URL from a 30 s cache, so new messages stayed invisible).
  await page.waitForTimeout(3_000);
  fixture.receive("instant-chat", "Arrived while you were looking");
  await expect(page.locator(".message-list")).toContainText("Arrived while you were looking", {
    timeout: 12_000
  });
});

test.describe("voice call", () => {
  // The microphone starts inside the click, so the page may run audio without autoplay flags.
  test.use({ permissions: ["microphone"] });

  test("the call icon beside the agent's name turns the chat into a voice call, saved as text", async ({
    page
  }) => {
    test.setTimeout(90_000);
    // A scripted microphone: a tone the page switches on and off, heard by the real detector.
    // Silero (rightly) does not take a tone for speech, so this call runs on data saver, which
    // keeps the loudness detector; "Silero speech detection in a call" below covers Silero.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "connection", {
        value: { saveData: true },
        configurable: true
      });
      const voice = { gain: null as GainNode | null };
      Object.assign(window, {
        __speak: (on: boolean) => voice.gain?.gain.setValueAtTime(on ? 0.4 : 0, 0)
      });
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext();
        await context.resume();
        const tone = context.createOscillator();
        voice.gain = context.createGain();
        voice.gain.gain.value = 0;
        const out = context.createMediaStreamDestination();
        tone.connect(voice.gain).connect(out);
        tone.start();
        return out.stream;
      };
    });
    const fixture = await mountFixture(page, { replyAfterMs: 200 });
    fixture.receive("instant-chat", "Karibu. How can I help?");
    const composer = await fixture.open();
    const speak = (on: boolean) =>
      page.evaluate(
        (value) => (window as unknown as { __speak(on: boolean): void }).__speak(value),
        on
      );

    // The chat's title row: the agent's name and the call icon, pinned at the top.
    const titleRow = page.locator(".voice-call-title");
    const call = titleRow.getByRole("button", { name: /^Start voice call with / });
    await expect(call).toBeVisible({ timeout: 20_000 });
    // Beside the name, not in the composer, and not repeated on older agent messages.
    await expect(page.getByRole("button", { name: /^Start voice call with / })).toHaveCount(1);
    await call.click();

    const panel = page.getByRole("region", { name: /^Voice call with / });
    await expect(panel).toBeVisible();
    await expect(composer).toHaveCount(0);
    await expect(panel.getByRole("status")).toHaveText("Listening", { timeout: 15_000 });
    await page.screenshot({ path: "/tmp/voicecall/critique/e2e-call-listening.png" });

    // Speak, then pause. The detector starts listening a moment after "Listening" shows (its audio
    // context resumes asynchronously), so the utterance is repeated until it is heard.
    await expect(async () => {
      await speak(true);
      await page.waitForTimeout(600);
      await speak(false);
      await expect(page.locator(".message-list")).toContainText("Add two crates of soda", {
        timeout: 4_000
      });
    }).toPass({ timeout: 30_000 });
    await expect(panel).toContainText("You said: “Add two crates of soda”");
    await expect(page.locator(".message-list")).toContainText("Reply to Add two crates of soda", {
      timeout: 20_000
    });
    // The call keeps going: after the reply is spoken, it listens again.
    await expect(panel.getByRole("status")).toHaveText("Listening", { timeout: 20_000 });
    await page.screenshot({ path: "/tmp/voicecall/critique/e2e-call-after-reply.png" });

    await panel.getByRole("button", { name: "End call" }).click();
    await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
    await expect.poll(() => fixture.voiceCalls.length).toBe(1);
    // The record names the message the call sent, by the id the server stored it under.
    expect(fixture.voiceCalls[0]).toMatchObject({ conversationId: "instant-chat" });
    const callMessageIds = fixture.voiceCalls[0]!.messageIds as string[];
    expect(callMessageIds).toHaveLength(1);
    expect(fixture.submitted).toContain(callMessageIds[0]);
    // What was spoken: the agent's real reply, never the "Working on a reply…" stand-in.
    expect(
      fixture.spokenTexts.join(" ").split("Reply to Add two crates of soda").length - 1,
      "the reply is spoken exactly once"
    ).toBe(1);
    expect(fixture.spokenTexts.join(" ")).not.toContain("Working on a reply");
    // The chat's earlier message (loaded around when the call started) is never read out.
    expect(fixture.spokenTexts.join(" ")).not.toContain("Karibu");
    expect(Date.parse(String(fixture.voiceCalls[0]!.endedAt))).toBeGreaterThanOrEqual(
      Date.parse(String(fixture.voiceCalls[0]!.startedAt))
    );
    await expect(page.locator(".message-system")).toHaveText(
      /^Voice call · \d+ s · 1 spoken message$/u,
      { timeout: 20_000 }
    );
    await page.screenshot({ path: "/tmp/voicecall/critique/e2e-call-ended.png" });
  });

  for (const { who, area, steps } of [
    {
      who: "a shop owner",
      area: "workspace",
      steps: [
        ["open products", "Products"],
        ["go back", null],
        ["go to my shop", "Your shop"],
        ["go back", null]
      ]
    },
    {
      who: "a buyer who owns a shop",
      area: "marketplace",
      steps: [
        ["open the marketplace", "Marketplace"],
        ["open my messages", "Contacts"],
        ["go back", null],
        ["go to my shop", "Your shop"],
        ["go back", null]
      ]
    }
  ] as const)
    test(`${who} moves around the app by voice and the call goes on`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "connection", {
          value: { saveData: true },
          configurable: true
        });
        const voice = { gain: null as GainNode | null };
        Object.assign(window, {
          __speak: (on: boolean) => voice.gain?.gain.setValueAtTime(on ? 0.4 : 0, 0)
        });
        navigator.mediaDevices.getUserMedia = async () => {
          const context = new AudioContext();
          await context.resume();
          const tone = context.createOscillator();
          voice.gain = context.createGain();
          voice.gain.gain.value = 0;
          const out = context.createMediaStreamDestination();
          tone.connect(voice.gain).connect(out);
          tone.start();
          return out.stream;
        };
      });
      const transcripts = [...steps.map(([command]) => command), "Add two crates of soda"];
      const fixture = await mountFixture(page, {
        replyAfterMs: 200,
        transcripts,
        sessionMode: area === "marketplace" ? "marketplace" : "seller"
      });
      await fixture.open(undefined, area);
      await expect(page).toHaveURL(new RegExp(`/${area}/conversations/instant-chat$`, "u"));
      await page
        .locator(".voice-call-title")
        .getByRole("button", { name: /^Start voice call with / })
        .click({ timeout: 20_000 });
      // A screen over the chat makes the call panel inert, so it is found by its class, not its role.
      const call = page.locator(".voice-call-panel");
      await expect(call).toHaveClass(/voice-call-listening/u, { timeout: 15_000 });
      const say = async () => {
        const left = transcripts.length - 1;
        await expect(async () => {
          await page.evaluate(() =>
            (window as unknown as { __speak(on: boolean): void }).__speak(true)
          );
          await page.waitForTimeout(600);
          await page.evaluate(() =>
            (window as unknown as { __speak(on: boolean): void }).__speak(false)
          );
          await expect.poll(() => transcripts.length, { timeout: 4_000 }).toBe(left);
        }).toPass({ timeout: 30_000 });
      };
      const screens = page.locator(".mobile-chat-panel, .stacked-module");
      for (const [command, screen] of steps) {
        await say();
        if (screen === null) await expect(screens).toHaveCount(0);
        else
          await expect(
            screens.filter({ has: page.locator("h2", { hasText: screen }) })
          ).toBeVisible();
        // The call is still on, and listens again once its confirmation is said.
        await expect(call, command).toHaveClass(/voice-call-listening/u, { timeout: 15_000 });
      }
      // Nothing a command said went to the agent; the next sentence does, in the same chat.
      expect(fixture.submitted).toHaveLength(0);
      await say();
      await expect(page.locator(".message-list")).toContainText("Reply to Add two crates of soda", {
        timeout: 20_000
      });
      expect(
        fixture.messages.get("instant-chat")!.map((message) => message.content)
      ).toContainEqual(expect.objectContaining({ text: "Add two crates of soda" }));
      await expect(call).toHaveClass(/voice-call-listening/u, { timeout: 20_000 });
    });

  test("a chat the agent has not spoken in yet has a title row with the agent's name and the call icon", async ({
    page
  }) => {
    test.setTimeout(60_000);
    const fixture = await mountFixture(page);
    await fixture.open();
    const title = page.locator(".voice-call-title");
    await expect(title).toBeVisible({ timeout: 20_000 });
    await expect(title.getByRole("button", { name: /^Start voice call with / })).toBeEnabled();
    await expect(page.getByRole("button", { name: /^Start voice call with / })).toHaveCount(1);
    await page.screenshot({ path: "/tmp/voicecall/critique/e2e-empty-chat-title.png" });
  });

  test("the title row with the call icon stays in view however far a long chat is scrolled", async ({
    page
  }) => {
    test.setTimeout(60_000);
    const fixture = await mountFixture(page);
    for (let index = 1; index <= 40; index += 1)
      fixture.receive("instant-chat", `Older answer number ${index}. `.repeat(4));
    await fixture.open();
    const list = page.locator(".message-list");
    await expect(list).toContainText("Older answer number 40", { timeout: 20_000 });
    const call = page.locator(".voice-call-title").getByRole("button", {
      name: /^Start voice call with /
    });
    for (const position of ["top", "middle", "bottom"] as const) {
      await list.evaluate((element, where) => {
        element.scrollTop =
          where === "top"
            ? 0
            : where === "middle"
              ? element.scrollHeight / 2
              : element.scrollHeight;
      }, position);
      await expect(call).toBeInViewport();
    }
    await page.screenshot({ path: "/tmp/voicecall/critique/e2e-long-chat-title.png" });
  });
});

const productionLikeCsp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'wasm-unsafe-eval' 'sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "media-src 'self' https: blob:",
  "connect-src 'self' http://127.0.0.1:4000 ws://127.0.0.1:5173 ws://localhost:5173"
].join("; ");

/** A microphone made of a tone the page switches on and off, plus a log of what the page did. */
async function scriptedMicrophone(page: Page) {
  const log: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("TL ") || /Content Security Policy|Refused to/u.test(text)) log.push(text);
  });
  page.on("pageerror", (error) => log.push(`pageerror ${error.message}`));
  await page.route("http://127.0.0.1:5173/workspace/**", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "content-security-policy": productionLikeCsp }
    });
  });
  await page.addInitScript(() => {
    const Original = AudioWorkletNode;
    (window as unknown as { AudioWorkletNode: unknown }).AudioWorkletNode = class extends Original {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options);
        console.log(`TL worklet ${name}`);
      }
    };
    const mic = { gain: null as GainNode | null };
    Object.assign(window, {
      __tone: (on: boolean) => mic.gain?.gain.setValueAtTime(on ? 0.4 : 0, 0)
    });
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const tone = context.createOscillator();
      mic.gain = context.createGain();
      mic.gain.gain.value = 0;
      const out = context.createMediaStreamDestination();
      tone.connect(mic.gain).connect(out);
      tone.start();
      return out.stream;
    };
  });
  return {
    log,
    tone: (on: boolean) =>
      page.evaluate(
        (value) => (window as unknown as { __tone(on: boolean): void }).__tone(value),
        on
      )
  };
}

test.describe("Silero speech detection in a call", () => {
  test.use({ permissions: ["microphone"] });

  test("loads from our origin under the CSP, takes over the next turn, and ignores a tone", async ({
    page
  }) => {
    test.setTimeout(120_000);
    const mic = await scriptedMicrophone(page);
    const transcriptions: number[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/v1/voice/transcribe")
        transcriptions.push(Date.now());
    });
    const model = page.waitForResponse((response) =>
      response.url().endsWith("/voice-vad/silero_vad_v5.onnx")
    );
    const fixture = await mountFixture(page, { replyAfterMs: 200 });
    fixture.receive("instant-chat", "Karibu. How can I help?");
    await fixture.open();
    await page
      .locator(".voice-call-title")
      .getByRole("button", { name: /^Start voice call with / })
      .click();
    const panel = page.getByRole("region", { name: /^Voice call with / });
    await expect(panel.getByRole("status")).toHaveText("Listening", { timeout: 15_000 });
    expect((await model).status()).toBe(200);
    // Turn 1 opened before Silero was here: the loudness detector takes the tone for speech.
    await expect(async () => {
      await mic.tone(true);
      await page.waitForTimeout(600);
      await mic.tone(false);
      await expect.poll(() => transcriptions.length, { timeout: 4_000 }).toBe(1);
    }).toPass({ timeout: 30_000 });
    // The reply plays, the next turn opens, and Silero runs it.
    await expect(panel.getByRole("status")).toHaveText("Listening", { timeout: 30_000 });
    await expect
      .poll(() => page.evaluate(() => performance.getEntriesByName("voice.vad.silero").length), {
        timeout: 20_000
      })
      .toBeGreaterThan(0);
    // A loud tone is not speech to Silero.
    await mic.tone(true);
    await page.waitForTimeout(2_500);
    await mic.tone(false);
    await page.waitForTimeout(2_000);
    expect(transcriptions).toHaveLength(1);
    expect(mic.log).toContain("TL worklet vad-helper-worklet");
    expect(
      await page.evaluate(() => performance.getEntriesByName("voice.vad.fallback").length)
    ).toBe(0);
    expect(
      mic.log.filter((line) => /Content Security Policy|Refused to|pageerror/u.test(line))
    ).toEqual([]);
  });
});

// Live (billed, opt-in: LIVE_VOICE=1 and .env.openrouter): the Silero detector, loaded under the
// production-equivalent CSP, ignores a loud tone and hears real synthesized speech.
test.describe("live: Silero speech detection in a call", () => {
  test.use({ permissions: ["microphone"] });
  test.skip(!process.env.LIVE_VOICE, "billed; run with LIVE_VOICE=1");
  test("Silero hears real speech and ignores a tone, under the CSP", async ({ page }) => {
    test.setTimeout(180_000);
    const liveEnv = Object.fromEntries(
      readFileSync(".env.openrouter", "utf8")
        .split("\n")
        .filter((line) => /^[A-Z_]+=/u.test(line))
        .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim()])
    );
    const speaker = createVoiceServices(liveEnv as NodeJS.ProcessEnv).speaker!;
    const speech = (await speaker({ text: "Add two crates of soda, please." })).audio.toString(
      "base64"
    );
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "script-src 'self' 'wasm-unsafe-eval' 'sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "manifest-src 'self'",
      "worker-src 'self' blob:",
      "child-src 'self' blob:",
      "media-src 'self' https: blob:",
      "connect-src 'self' http://127.0.0.1:4000 ws://127.0.0.1:5173 ws://localhost:5173"
    ].join("; ");
    const t0 = Date.now();
    const timeline: string[] = [];
    const mark = (event: string) =>
      timeline.push(`${((Date.now() - t0) / 1000).toFixed(2)}s ${event}`);
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/v1/voice/transcribe") mark("transcribe request");
    });
    page.on("console", (m) => {
      const t = m.text();
      if (t.startsWith("TL ") || /Content Security Policy|Refused|VAD \|/u.test(t))
        mark(t.slice(0, 160));
    });
    page.on("pageerror", (e) => mark(`pageerror ${e.message.slice(0, 160)}`));
    page.on("response", (r) => {
      if (r.url().includes("/voice-vad/"))
        mark(`asset ${r.status()} ${r.url().split("/voice-vad/")[1]}`);
    });
    await page.route("http://127.0.0.1:5173/workspace/**", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), "content-security-policy": csp }
      });
    });
    await page.addInitScript(() => {
      const Original = AudioWorkletNode;
      (window as unknown as { AudioWorkletNode: unknown }).AudioWorkletNode = class extends (
        Original
      ) {
        constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
          super(context, name, options);
          console.log(`TL worklet ${name}`);
        }
      };
      new MutationObserver(() => {
        const s = document.querySelector('.voice-call-panel [role="status"]')?.textContent;
        if (s && s !== (window as unknown as { __s?: string }).__s) {
          (window as unknown as { __s?: string }).__s = s;
          console.log(`TL status ${s}`);
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
      const mic: {
        context: AudioContext | null;
        out: MediaStreamAudioDestinationNode | null;
        tone: GainNode | null;
      } = { context: null, out: null, tone: null };
      Object.assign(window, {
        __speech: async (base64: string) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const buffer = await mic.context!.decodeAudioData(bytes.buffer);
          const source = mic.context!.createBufferSource();
          source.buffer = buffer;
          source.connect(mic.out!);
          source.start();
          return buffer.duration;
        },
        __tone: (on: boolean) => mic.tone?.gain.setValueAtTime(on ? 0.5 : 0, 0)
      });
      navigator.mediaDevices.getUserMedia = async () => {
        mic.context ??= new AudioContext();
        await mic.context.resume();
        mic.out = mic.context.createMediaStreamDestination();
        const osc = mic.context.createOscillator();
        mic.tone = mic.context.createGain();
        mic.tone.gain.value = 0;
        osc.connect(mic.tone).connect(mic.out);
        osc.start();
        return mic.out.stream;
      };
    });
    const fixture = await mountFixture(page, { replyAfterMs: 200 });
    fixture.receive("instant-chat", "Karibu. How can I help?");
    await fixture.open();
    const call = page
      .locator(".voice-call-title")
      .getByRole("button", { name: /^Start voice call with / });
    await call.click();
    const panel = page.getByRole("region", { name: /^Voice call with / });
    await expect(panel.getByRole("status")).toHaveText("Listening", { timeout: 15_000 });
    // Turn 1 (Silero still downloading: the loudness detector) - real speech.
    await page.evaluate(
      (b) => (window as unknown as { __speech(b: string): Promise<number> }).__speech(b),
      speech
    );
    await expect(panel.getByRole("status")).toHaveText("Listening", { timeout: 40_000 });
    await expect
      .poll(() => timeline.filter((l) => l.includes("transcribe request")).length, {
        timeout: 30_000
      })
      .toBe(1);
    await expect
      .poll(() => timeline.some((l) => l.includes("asset 200 silero_vad_v5.onnx")), {
        timeout: 60_000
      })
      .toBe(true);
    // The reply plays and the next turn opens: by now Silero is ready.
    await expect(panel.getByRole("status")).toHaveText("Listening", { timeout: 40_000 });
    await page.waitForTimeout(1_500);
    // A loud tone is not speech for Silero.
    await page.evaluate(() => (window as unknown as { __tone(on: boolean): void }).__tone(true));
    await page.waitForTimeout(2_500);
    await page.evaluate(() => (window as unknown as { __tone(on: boolean): void }).__tone(false));
    await page.waitForTimeout(2_000);
    const afterTone = timeline.filter((l) => l.includes("transcribe request")).length;
    mark(`transcriptions after tone: ${afterTone}`);
    // Real speech is.
    await page.evaluate(
      (b) => (window as unknown as { __speech(b: string): Promise<number> }).__speech(b),
      speech
    );
    await expect
      .poll(() => timeline.filter((l) => l.includes("transcribe request")).length, {
        timeout: 30_000
      })
      .toBe(afterTone + 1);
    writeFileSync(test.info().outputPath("timeline.txt"), timeline.join("\n"));
    expect(timeline.some((line) => /Content Security Policy|Refused/u.test(line))).toBe(false);
    expect(afterTone).toBe(1);
    expect(timeline.some((l) => l.includes("worklet vad-helper-worklet"))).toBe(true);
  });
});
