import { describe, expect, it } from "vitest";
import type { RuntimeModelProvider } from "../packages/shared-types/src";
import { createCp2Store } from "../services/api/src/cp2/store";
import { buildApi } from "../services/api/src/app";
import {
  liveVoiceModelNote,
  liveVoiceRequiresConfirmation
} from "../services/api/src/cp2/domains/agent-runtime/voice-evidence-turn";

/**
 * Phase 4: a live voice call's turn uses the same agent, tools and permissions as a typed one,
 * but a transcription can mishear, so nothing consequential runs without a confirmation tap.
 */
function fixture() {
  const requests: string[] = [];
  // The model proposes creating a product with starting stock: auto-accepted when typed.
  const provider: RuntimeModelProvider = {
    name: "fixture",
    complete: async (request) => {
      requests.push(JSON.stringify(request));
      return {
        provider: "fixture",
        status: "available",
        outputText: JSON.stringify({
          type: "tool",
          toolName: "product.create",
          input: { name: "Sugar", unit: "kg", quantity: 15000, sellingPrice: 150 },
          reason: "Add sugar"
        }),
        durationMs: 1,
        errorCode: null,
        metadata: {}
      };
    }
  };
  const store = createCp2Store({ runtimeModelProvider: provider });
  const owner = store.continueWithChannelPin({
    channel: "email",
    destination: "live-voice@example.invalid",
    pin: "3927"
  });
  const business = store.createBusiness({
    sessionId: owner.session.id,
    name: "Live voice fixture",
    language: "en",
    phoneNumber: "+254711456781",
    phoneCountry: "KE"
  }).business;
  const conversation = store.createConversation({
    sessionId: owner.session.id,
    kind: "personal",
    activeShopId: business.id
  }).conversation;
  return { store, owner, business, conversation, requests };
}

const text = "Add sugar, fifteen hundred kilos at 150 shillings";

describe("live voice turns", () => {
  it("a typed request runs at once; the same words spoken in a call wait for a confirmation tap", async () => {
    const typed = fixture();
    const typedResult = await typed.store.createAgentConversationMessage({
      sessionId: typed.owner.session.id,
      businessId: typed.business.id,
      conversationId: typed.conversation.id,
      clientMessageId: "typed-message-1",
      message: text,
      content: { type: "text", text }
    });
    expect(typedResult.runtime?.turn.plan).toMatchObject({
      toolName: "product.create",
      status: "safe_to_execute"
    });
    expect(typed.requests.join("\n")).not.toContain("live voice call");

    const spoken = fixture();
    const spokenResult = await spoken.store.createAgentConversationMessage({
      sessionId: spoken.owner.session.id,
      businessId: spoken.business.id,
      conversationId: spoken.conversation.id,
      clientMessageId: "spoken-message-1",
      message: text,
      content: {
        type: "text",
        text,
        interaction: { modality: "voice_live", voiceSessionId: "call-abc12345" }
      }
    });
    // Same agent, same tool, same input: only the confirmation differs.
    expect(spokenResult.runtime?.turn.plan).toMatchObject({
      toolName: "product.create",
      status: "needs_confirmation"
    });
    expect(spokenResult.runtime?.turn.plan.confirmationToken).toEqual(expect.any(String));
    expect(spokenResult.runtime?.turn.toolResult).toBeNull();
    // The model was told the words were transcribed and will be heard.
    expect(spoken.requests.join("\n")).toContain("spoken in a live voice call");
    // The stored message keeps its modality for every device and for later turns.
    expect(spokenResult.message.content).toMatchObject({
      interaction: { modality: "voice_live", voiceSessionId: "call-abc12345" }
    });
  });

  it("read-only tools are not slowed down by a confirmation", () => {
    expect(liveVoiceRequiresConfirmation(true, { readOnly: true })).toBe(false);
    expect(liveVoiceRequiresConfirmation(true, { readOnly: false })).toBe(true);
    expect(liveVoiceRequiresConfirmation(undefined, { readOnly: false })).toBe(false);
    expect(liveVoiceModelNote).toContain("repeat back");
  });

  it("the API accepts only a well-formed live voice marker", async () => {
    const { store, owner, conversation } = fixture();
    const app = buildApi({ cp2: { store }, webRoot: false });
    const cookie = `grogoni_session=${owner.session.id}`;
    try {
      const post = (interaction: unknown, id: string) =>
        app.inject({
          method: "POST",
          url: "/v1/messages",
          headers: { cookie },
          payload: {
            conversationId: conversation.id,
            clientMessageId: id,
            content: { type: "text", text: "hello", interaction }
          }
        });
      const ok = await post(
        { modality: "voice_live", voiceSessionId: "call-abc12345" },
        "message-ok-1"
      );
      expect(ok.statusCode, ok.body).toBeLessThan(300);
      for (const [index, bad] of [
        { modality: "telepathy", voiceSessionId: "call-abc12345" },
        { modality: "voice_live", voiceSessionId: "x" },
        { modality: "voice_live", voiceSessionId: "call-abc12345", trusted: true },
        "voice_live"
      ].entries()) {
        const refused = await post(bad, `message-bad-${index}`);
        expect(refused.statusCode).toBe(400);
        expect(refused.json().code).toBe("message_interaction_invalid");
      }
    } finally {
      await app.close();
    }
  });
});
