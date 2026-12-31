import type { ConversationView } from "@grogoni/shared-types";

import { postJson } from "./api-helpers";
import { getErrorMessage } from "./chat-message-plumbing";

// The shop room (docs/frontend/soko-design-system.md, "Shop room"): one group chat where the owner,
// staff, a supplier and the helpers talk together. It is an ordinary personal discussion built
// with the same two routes ChatParticipantsPanel uses - create a chat, then add each member - so
// the server's rules on who may be added (a Grogoni account the owner may contact; the shop's own
// agent) are the only rules.

export interface ShopRoomMember {
  name: string;
  /** A phone number, an email or "network-node:<id>" from the phonebook. */
  recipient: string;
}

export interface ShopRoomResult {
  conversationId: string;
  added: string[];
  /** Who the server refused, with its error code (for words in the shop's language). */
  notAdded: { name: string; code: string | null; reason: string }[];
  helpersAdded: boolean;
}

function errorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.length > 0 ? code : null;
}

type Post = <T>(path: string, body: Record<string, unknown>) => Promise<T>;

export async function createShopRoom(
  input: { title: string; members: readonly ShopRoomMember[]; withHelpers: boolean },
  post: Post = postJson
): Promise<ShopRoomResult> {
  const room = await post<ConversationView>("/v1/conversations", {
    kind: "personal",
    activeShopId: null,
    title: input.title
  });
  const conversationId = room.conversation.id;
  const path = `/v1/conversations/${encodeURIComponent(conversationId)}/participants`;
  const result: ShopRoomResult = { conversationId, added: [], notAdded: [], helpersAdded: false };
  // One at a time: each add writes a membership message, and their order is the room's history.
  for (const member of input.members) {
    try {
      await post<ConversationView>(path, { recipient: member.recipient });
      result.added.push(member.name);
    } catch (error) {
      result.notAdded.push({
        name: member.name,
        code: errorCode(error),
        reason: getErrorMessage(error)
      });
    }
  }
  if (input.withHelpers) {
    try {
      await post<ConversationView>(path, { agent: true });
      result.helpersAdded = true;
    } catch (error) {
      result.notAdded.push({
        name: "Daftari, Msemaji, Stoo",
        code: errorCode(error),
        reason: getErrorMessage(error)
      });
    }
  }
  return result;
}
