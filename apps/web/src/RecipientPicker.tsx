import { useState } from "react";
import type { ConversationInboxItem } from "@grogoni/shared-types";
import { deviceContactsAdapter, type ContactsAccessAdapter } from "./contacts-access";
import { conversationTitle, marketplaceAssistantName } from "./conversation-title";
import { normalizedRecipient } from "./recipient-phone";
import type { DevicePhonebookContact } from "./phonebook-device-cache";

/** Contacts stay on this device; choosing a recipient never synchronizes the phonebook. */
export function RecipientPicker({
  contacts,
  recent,
  assistantName = marketplaceAssistantName,
  onChoose,
  onOpen,
  onSms,
  busy = false,
  adapter = deviceContactsAdapter
}: {
  contacts: readonly DevicePhonebookContact[];
  recent: readonly ConversationInboxItem[];
  assistantName?: string;
  onChoose: (recipient: string, name: string) => void;
  onOpen: (id: string) => void;
  onSms: (recipient: string, name: string) => void;
  /** The chosen chat is opening: nothing else can be chosen meanwhile. */
  busy?: boolean;
  adapter?: ContactsAccessAdapter;
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<DevicePhonebookContact[]>([]);
  const [notice, setNotice] = useState("");
  const [choosing, setChoosing] = useState(false);
  const destination = normalizedRecipient(search);
  const query = search.trim().toLowerCase();
  const digits = query.replace(/\D/gu, "");
  const recentMatches = recent
    .filter(
      (item) =>
        !item.helpTopic &&
        (conversationTitle(item, assistantName) ?? "").toLowerCase().includes(query)
    )
    .slice(0, 12);
  const contactMatches = [...contacts, ...picked]
    .filter(
      (contact) =>
        contact.name.toLowerCase().includes(query) ||
        (digits.length > 0 &&
          (contact.phones ?? (contact.phone ? [{ e164: contact.phone }] : [])).some((phone) =>
            phone.e164.replace(/\D/gu, "").includes(digits)
          ))
    )
    .slice(0, 100);
  async function chooseContacts() {
    setChoosing(true);
    try {
      const selection = await adapter.select();
      setPicked(
        selection.map((contact) => ({
          name: contact.name?.[0] ?? "Contact",
          phone: contact.tel?.[0] ?? null,
          email: contact.email?.[0] ?? null,
          nodeId: null,
          phones: (contact.tel ?? []).flatMap((phone) => {
            const e164 = normalizedRecipient(phone);
            return e164 && !e164.includes("@") ? [{ e164, label: "Phone" }] : [];
          })
        }))
      );
      setNotice(
        selection.length
          ? "Choose a number below. Contacts remain on this device."
          : "No contacts selected."
      );
    } catch {
      setNotice(
        "Contacts could not be opened. You can enter a number or email here, or enable contacts access in your browser or device settings."
      );
    } finally {
      setChoosing(false);
    }
  }
  return (
    <section className="recipient-picker" aria-label="New message recipient" inert={busy}>
      <label>
        Name, phone number or email
        <input
          autoFocus
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="secondary"
        disabled={choosing}
        onClick={() => void chooseContacts()}
      >
        Choose from contacts
      </button>
      {notice && <p role="status">{notice}</p>}
      {destination ? (
        <div>
          <p>{destination}</p>
          <small>Grogoni messages use end-to-end encryption. SMS uses your carrier.</small>
          <button type="button" onClick={() => onChoose(destination, "")}>
            Open Grogoni chat
          </button>
          {!destination.includes("@") && (
            <button type="button" className="secondary" onClick={() => onSms(destination, "")}>
              Send as SMS
            </button>
          )}
        </div>
      ) : (
        search.trim() && (
          <p role="status">Choose a contact or enter a valid full phone number or email.</p>
        )
      )}
      {recentMatches.length > 0 ? <h4>Recent conversations</h4> : null}
      {recentMatches.map((item) => (
        <button
          type="button"
          className="recipient-row"
          key={item.id}
          onClick={() => onOpen(item.id)}
        >
          {conversationTitle(item, assistantName) ?? "Conversation"}
        </button>
      ))}
      {contactMatches.length > 0 ? <h4>Contacts</h4> : null}
      {contactMatches.map((contact, index) => (
        <div key={`${contact.name}:${index}`}>
          <strong>{contact.name}</strong>
          {(contact.phones?.length
            ? contact.phones
            : contact.phone
              ? [{ e164: contact.phone, label: "Phone" }]
              : []
          ).map((phone) => (
            <button
              type="button"
              className="recipient-row"
              key={phone.e164}
              onClick={() => {
                const value = normalizedRecipient(phone.e164);
                if (value) onChoose(value, contact.name);
              }}
            >
              {phone.label}: {phone.e164}
            </button>
          ))}
          {contact.nodeId && !contact.phone && !contact.phones?.length && !contact.email && (
            <button
              type="button"
              className="recipient-row"
              onClick={() => onChoose(`network-node:${contact.nodeId}`, contact.name)}
            >
              Message on Grogoni
            </button>
          )}
          {contact.email && (
            <button
              type="button"
              className="recipient-row"
              onClick={() => onChoose(contact.email!.toLowerCase(), contact.name)}
            >
              {contact.email}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
