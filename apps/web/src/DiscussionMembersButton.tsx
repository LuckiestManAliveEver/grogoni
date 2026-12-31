import type { ConversationParticipantSummary } from "@grogoni/shared-types";

import { AgentGlyph } from "./AgentGlyph";

const helpers = ["dots", "duets", "instinct"] as const;

/**
 * Who is in a discussion, under its title (the shop room's "You, Otieno, Kariuki W., Daftari, Msemaji,
 * Stoo"). People keep their names; the shop's agent shows as the three helpers who speak for
 * it, with their glyphs. Only a real discussion (two or more people) shows it.
 */
export function DiscussionMembersButton({
  participants,
  onOpen
}: {
  participants: ConversationParticipantSummary[];
  onOpen: () => void;
}) {
  if (participants.filter((participant) => participant.role === "account").length < 2) return null;
  const people = participants
    .filter((participant) => participant.role === "account" || participant.role === "external")
    .map((participant) => participant.displayName ?? participant.role);
  const hasHelpers = participants.some((participant) => participant.role === "agent");
  const names = hasHelpers ? [...people, "Daftari", "Msemaji", "Stoo"] : people;
  return (
    <button className="discussion-members" type="button" onClick={onOpen}>
      {hasHelpers ? (
        <span className="discussion-members-helpers" aria-hidden="true">
          {helpers.map((agent) => (
            <AgentGlyph key={agent} agent={agent} size={14} />
          ))}
        </span>
      ) : null}
      {names.join(", ")}
    </button>
  );
}
