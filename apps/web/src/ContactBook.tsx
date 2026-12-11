import { useEffect, useRef, useState } from "react";

import { AgentGlyph } from "./AgentGlyph";
import { filterContacts, type ContactEntry, type ContactFilter } from "./contact-book";
import { KangaAvatar } from "./KangaAvatar";
import type { MerchantCopy, MerchantLanguage } from "./merchant-copy";
import { agentRoles } from "./soko-icons";

const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];
const filters: readonly ContactFilter[] = ["all", "person", "business", "helper"];

function ContactAvatar({ entry }: { entry: ContactEntry }) {
  if (entry.agent !== null)
    return (
      <span className="soko-agent-avatar soko-contact-avatar" aria-hidden="true">
        <AgentGlyph agent={entry.agent} size={22} />
      </span>
    );
  if (entry.shopId !== null)
    return <KangaAvatar className="soko-contact-avatar" shopId={entry.shopId} name={entry.name} />;
  return (
    <span className="soko-contact-avatar person" aria-hidden="true">
      {entry.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function contactNote(entry: ContactEntry, copy: MerchantCopy, language: MerchantLanguage) {
  if (entry.agent !== null) return agentRoles[entry.agent].role[language];
  if (entry.action.type === "phonebook") return copy.contacts.fromPhone;
  return copy.contacts.kind[entry.kind];
}

/**
 * The mockup's Anwani screen: people, businesses and helpers in one A-Z book with a search, a
 * show-only filter and a letter index. Every row opens a chat through the same handlers the chat
 * list uses (contact-book.ts), so it never reaches anyone the list could not.
 */
export function ContactBook({
  entries,
  copy,
  language,
  onOpen,
  onBack,
  onStartRoom
}: {
  entries: readonly ContactEntry[];
  copy: MerchantCopy;
  language: MerchantLanguage;
  onOpen: (entry: ContactEntry) => void;
  onBack: () => void;
  /** Shown for a shop: starts a group chat with staff, suppliers and the helpers. */
  onStartRoom?: (() => void) | undefined;
}) {
  const [filter, setFilter] = useState<ContactFilter>("all");
  const [search, setSearch] = useState("");
  const backRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => backRef.current?.focus(), []);
  const shown = filterContacts(entries, filter, search);
  const present = new Set(shown.map((entry) => entry.letter));
  const groups = letters
    .filter((letter) => present.has(letter))
    .map((letter) => ({ letter, entries: shown.filter((entry) => entry.letter === letter) }));

  return (
    <section className="soko-contact-book" aria-label={copy.contacts.title} lang={language}>
      <button type="button" className="shop-hub-back" ref={backRef} onClick={onBack}>
        <span aria-hidden="true">←</span> {copy.contacts.back}
      </button>
      <h2>{copy.contacts.title}</h2>
      <p className="soko-contact-summary">{copy.contacts.summary(entries.length)}</p>
      {onStartRoom ? (
        <button type="button" className="soko-contacts-open" onClick={onStartRoom}>
          {copy.contacts.room.start}
        </button>
      ) : null}
      <label className="inbox-search-field">
        <span className="visually-hidden">{copy.contacts.searchLabel}</span>
        <span className="inbox-search-icon" aria-hidden="true" />
        <input
          type="search"
          value={search}
          placeholder={copy.contacts.search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <div className="soko-contact-filters" role="group" aria-label={copy.contacts.filterLabel}>
        {filters.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
          >
            {copy.contacts.filter[option]}
          </button>
        ))}
      </div>
      <div className="soko-contact-body">
        <div className="soko-contact-groups">
          {groups.length === 0 ? <p className="merchant-note">{copy.contacts.none}</p> : null}
          {groups.map((group) => (
            <section key={group.letter} aria-labelledby={`contact-letter-${group.letter}`}>
              <h3 id={`contact-letter-${group.letter}`} tabIndex={-1}>
                {group.letter}
              </h3>
              <ul>
                {group.entries.map((entry) => (
                  <li key={entry.key}>
                    <button
                      type="button"
                      className={`soko-contact ${entry.kind}`}
                      onClick={() => onOpen(entry)}
                    >
                      <ContactAvatar entry={entry} />
                      <span className="soko-contact-copy">
                        <strong>{entry.name}</strong>
                        <small>{contactNote(entry, copy, language)}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <nav className="soko-contact-letters" aria-label={copy.contacts.lettersLabel}>
          {groups.map(({ letter }) => (
            <button
              key={letter}
              type="button"
              onClick={() => {
                const heading = document.getElementById(`contact-letter-${letter}`);
                heading?.scrollIntoView({ block: "start" });
                heading?.focus({ preventScroll: true });
              }}
            >
              {letter}
            </button>
          ))}
        </nav>
      </div>
    </section>
  );
}
