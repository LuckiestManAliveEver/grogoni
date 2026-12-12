import type { ConversationInboxItem } from "@grogoni/shared-types";

import { counterpartShopId } from "./kanga-identity";
import type { DevicePhonebookContact } from "./phonebook-device-cache";
import { agentRoles, type SokoAgent } from "./soko-icons";

// One contact book (docs/frontend/soko-design-system.md, "Contacts"): the people, businesses and
// helpers a shop talks to, in one A-Z list built from what the chat list already holds - the
// conversations, the phone's saved contacts and the shop's three helpers. It adds no new data and
// no new way to reach anyone: every row opens a chat the list could already open.

export type ContactKind = "person" | "business" | "helper";

export type ContactAction =
  | { type: "conversation"; conversationId: string }
  | { type: "phonebook"; recipient: string; name: string }
  | { type: "helper"; agent: SokoAgent };

export interface ContactEntry {
  key: string;
  name: string;
  kind: ContactKind;
  /** The letter it files under: A-Z, or "#" for anything else. */
  letter: string;
  /** For a business chat, the shop whose kanga avatar it shows. */
  shopId: string | null;
  agent: SokoAgent | null;
  action: ContactAction;
}

const helpers: readonly SokoAgent[] = ["dots", "duets", "instinct"];

export function contactLetter(name: string): string {
  const first = name.trim().normalize("NFD").replace(/[̀-ͯ]/gu, "").charAt(0).toUpperCase();
  return /^[A-Z]$/u.test(first) ? first : "#";
}

function phonebookRecipient(contact: DevicePhonebookContact): string | null {
  return contact.nodeId
    ? `network-node:${contact.nodeId}`
    : (contact.phone ?? contact.email ?? null);
}

/**
 * The book's entries, A-Z with "#" last. A chat is a person unless the other side is another shop
 * (then a business); agent sessions and help topics are not contacts, since the helpers stand for
 * them. A saved phone contact appears only while no chat already carries their name.
 */
export function buildContactBook(input: {
  conversations: readonly ConversationInboxItem[];
  phonebook: readonly DevicePhonebookContact[];
  ownBusinessId: string | null;
  titleOf: (conversation: ConversationInboxItem) => string;
}): ContactEntry[] {
  const entries: ContactEntry[] = helpers.map((agent) => ({
    key: `helper:${agent}`,
    name: agentRoles[agent].name,
    kind: "helper",
    letter: contactLetter(agentRoles[agent].name),
    shopId: null,
    agent,
    action: { type: "helper", agent }
  }));

  const named = new Set<string>();
  for (const conversation of input.conversations) {
    if (conversation.helpTopic) continue;
    const shopId = counterpartShopId(conversation, input.ownBusinessId);
    if (shopId === null && !conversation.hasHumanRecipient) continue;
    const name = input.titleOf(conversation).trim();
    if (name.length === 0) continue;
    named.add(name.toLowerCase());
    entries.push({
      key: `conversation:${conversation.id}`,
      name,
      kind: shopId === null ? "person" : "business",
      letter: contactLetter(name),
      shopId,
      agent: null,
      action: { type: "conversation", conversationId: conversation.id }
    });
  }

  input.phonebook.forEach((contact, index) => {
    const name = contact.name.trim();
    const recipient = phonebookRecipient(contact);
    if (name.length === 0 || recipient === null || named.has(name.toLowerCase())) return;
    named.add(name.toLowerCase());
    entries.push({
      key: `phonebook:${index}:${recipient}`,
      name,
      kind: "person",
      letter: contactLetter(name),
      shopId: null,
      agent: null,
      action: { type: "phonebook", recipient, name }
    });
  });

  return entries.sort((left, right) => {
    if (left.letter !== right.letter) {
      if (left.letter === "#") return 1;
      if (right.letter === "#") return -1;
    }
    return left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
  });
}

export type ContactFilter = "all" | ContactKind;

export function filterContacts(
  entries: readonly ContactEntry[],
  filter: ContactFilter,
  search: string
): ContactEntry[] {
  const needle = search.trim().toLowerCase();
  return entries.filter(
    (entry) =>
      (filter === "all" || entry.kind === filter) &&
      (needle.length === 0 || entry.name.toLowerCase().includes(needle))
  );
}
