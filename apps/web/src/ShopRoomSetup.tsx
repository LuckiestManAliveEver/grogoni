import { useEffect, useRef, useState } from "react";

import { AgentGlyph } from "./AgentGlyph";
import type { MerchantCopy, MerchantLanguage } from "./merchant-copy";
import { createShopRoom, type ShopRoomMember, type ShopRoomResult } from "./shop-room";

const helpers = ["dots", "duets", "instinct"] as const;

/**
 * Sets up a shop room from the contact book: a name, people from the phone's contacts or a typed
 * number, and the helpers. Creating it uses the existing chat and participant routes
 * (shop-room.ts); the result says who joined and who could not, then opens the room.
 */
export function ShopRoomSetup({
  candidates,
  copy,
  language,
  onBack,
  onOpenRoom,
  create = createShopRoom
}: {
  candidates: readonly ShopRoomMember[];
  copy: MerchantCopy;
  language: MerchantLanguage;
  onBack: () => void;
  onOpenRoom: (conversationId: string) => void;
  create?: typeof createShopRoom;
}) {
  const room = copy.contacts.room;
  const [name, setName] = useState(room.defaultName);
  const [chosen, setChosen] = useState<ShopRoomMember[]>([]);
  const [typed, setTyped] = useState("");
  const [withHelpers, setWithHelpers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<ShopRoomResult | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => backRef.current?.focus(), []);

  const options = [
    ...candidates,
    ...chosen.filter(
      (member) => !candidates.some((candidate) => candidate.recipient === member.recipient)
    )
  ];
  const isChosen = (member: ShopRoomMember) =>
    chosen.some((item) => item.recipient === member.recipient);
  const toggle = (member: ShopRoomMember) =>
    setChosen((current) =>
      isChosen(member)
        ? current.filter((item) => item.recipient !== member.recipient)
        : [...current, member]
    );

  async function submit() {
    if (chosen.length === 0 && !withHelpers) {
      setMessage(room.needsMember);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      setResult(
        await create({ title: name.trim() || room.defaultName, members: chosen, withHelpers })
      );
    } catch {
      setMessage(room.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="soko-shop-room-setup" aria-label={room.title} lang={language}>
      <button type="button" className="shop-hub-back" ref={backRef} onClick={onBack}>
        <span aria-hidden="true">←</span> {copy.receipt.back}
      </button>
      <h2>{room.title}</h2>
      <p className="soko-contact-summary">{room.intro}</p>

      {result === null ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="soko-room-field">
            {room.name}
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>

          <fieldset className="soko-room-members">
            <legend>{room.pick}</legend>
            {options.length === 0 ? <p className="merchant-note">{room.pickNone}</p> : null}
            {options.map((member) => (
              <label key={member.recipient} className="soko-room-member">
                <input type="checkbox" checked={isChosen(member)} onChange={() => toggle(member)} />
                <span className="soko-contact-avatar person" aria-hidden="true">
                  {member.name.trim().charAt(0).toUpperCase()}
                </span>
                <span>{member.name}</span>
              </label>
            ))}
          </fieldset>

          <div className="soko-room-typed">
            <label className="soko-room-field">
              {room.number}
              <input
                value={typed}
                inputMode="email"
                autoComplete="off"
                onChange={(event) => setTyped(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="secondary"
              disabled={typed.trim().length === 0}
              onClick={() => {
                const recipient = typed.trim();
                if (!chosen.some((item) => item.recipient === recipient))
                  setChosen((current) => [...current, { name: recipient, recipient }]);
                setTyped("");
              }}
            >
              {room.addNumber}
            </button>
          </div>

          <label className="soko-room-helpers">
            <input
              type="checkbox"
              checked={withHelpers}
              onChange={(event) => setWithHelpers(event.target.checked)}
            />
            <span className="soko-room-helper-glyphs" aria-hidden="true">
              {helpers.map((agent) => (
                <span key={agent} className="soko-agent-avatar">
                  <AgentGlyph agent={agent} size={18} />
                </span>
              ))}
            </span>
            <span>
              <strong>{room.helpers}</strong>
              <small>{room.helpersNote}</small>
            </span>
          </label>

          <button type="submit" className="merchant-allow" disabled={busy} aria-busy={busy}>
            {busy ? room.creating : room.create}
          </button>
        </form>
      ) : (
        <div className="soko-room-result" role="status">
          {result.added.length > 0 ? <p>{room.added(result.added.join(", "))}</p> : null}
          {result.helpersAdded ? <p>{room.helpersIn}</p> : null}
          {result.notAdded.length > 0 ? (
            <ul>
              {result.notAdded.map((item) => (
                <li key={item.name}>
                  {room.notAdded(item.name)}: {room.reason(item.code)}
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            className="merchant-allow"
            onClick={() => onOpenRoom(result.conversationId)}
          >
            {room.open}
          </button>
        </div>
      )}
      <p className="merchant-note" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}
