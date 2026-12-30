import { describe, expect, it } from "vitest";
import { createCounterAssistant } from "../apps/web/src/market/counter-assistant";
import type { RuntimeModelProvider } from "../packages/shared-types/src";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";

/** The counter's assistant against the real API: one chat holds what is said in both places. */
describe("the counter and the chat share one conversation", () => {
  it("saves the question, the approval, the tap and the outcome in the permanent chat", async () => {
    const requests: string[] = [];
    let acts = true;
    const provider: RuntimeModelProvider = {
      name: "fixture",
      complete: async (request) => {
        requests.push(JSON.stringify(request));
        return {
          provider: "fixture",
          status: "available",
          outputText: JSON.stringify(
            !acts
              ? { type: "response", message: "You asked about sugar." }
              : {
                  type: "tool",
                  toolName: "customer.create",
                  input: { name: "Akinyi", phone: "+254700811811" },
                  reason: "Add a customer"
                }
          ),
          durationMs: 1,
          errorCode: null,
          metadata: {}
        };
      }
    };
    const store = createCp2Store({ runtimeModelProvider: provider });
    const owner = store.continueWithChannelPin({
      channel: "email",
      destination: "counter-chat@example.invalid",
      pin: "3927"
    });
    const sessionId = owner.session.id;
    const business = store.createBusiness({
      sessionId,
      name: "Counter fixture",
      language: "en",
      phoneNumber: "+254711456782",
      phoneCountry: "KE"
    }).business;
    const app = buildApi({ cp2: { store }, webRoot: false });
    const call = async (method: "GET" | "POST", url: string, payload?: Record<string, unknown>) => {
      // As over a network, two requests never share a millisecond: messages sort by that time.
      await new Promise((resolve) => setTimeout(resolve, 5));
      const response = await app.inject({
        method,
        url,
        headers: { cookie: `grogoni_session=${sessionId}` },
        ...(payload === undefined ? {} : { payload })
      });
      if (response.statusCode >= 400) throw new Error(`${url}: ${response.body}`);
      return response.json();
    };
    try {
      const counter = createCounterAssistant({
        businessId: business.id,
        language: () => "en",
        api: { get: (path) => call("GET", path), post: (path, body) => call("POST", path, body) }
      });
      const asked = await counter.ask("add customer Akinyi 0700811811");
      expect(asked.asks).toBe(true);
      const settled = await counter.settle(true);
      expect(settled.asks).toBe(false);
      acts = false;
      const permanent = store
        .listConversations({ sessionId })
        .filter((conversation) => conversation.isPermanentDaemon);
      expect(permanent).toHaveLength(1);
      await counter.ask("what did I ask you about today");
      const thread = store.getConversation({
        sessionId,
        conversationId: permanent[0]!.id
      }).messages;
      expect(
        thread.map(({ author, content }) => [
          author,
          content.type,
          content.type === "text" ? content.text : ""
        ])
      ).toEqual([
        ["user", "text", "add customer Akinyi 0700811811"],
        ["agent", "confirmation", ""],
        ["user", "text", "Confirm"],
        ["agent", "text", settled.text],
        ["user", "text", "what did I ask you about today"],
        ["agent", "text", "You asked about sugar."]
      ]);
      // The assistant is given what was said before, wherever it was said.
      expect(requests.at(-1)).toContain("add customer Akinyi");
    } finally {
      await app.close();
    }
  });
});
