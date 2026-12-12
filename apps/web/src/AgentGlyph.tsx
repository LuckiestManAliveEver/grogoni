import {
  agentGlyphs,
  agentRoles,
  sokoIconPaths,
  type SokoAgent,
  type SokoIcon
} from "./soko-icons";

/**
 * An agent's glyph (docs/frontend/soko-design-system.md). Decorative unless `label` is given: the
 * agent's name is normally shown as text beside it.
 */
export function AgentGlyph({
  agent,
  size = 24,
  label
}: {
  agent: SokoAgent;
  size?: number;
  label?: string;
}) {
  const labelled = label !== undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      data-agent={agent}
      {...(labelled ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {agentGlyphs[agent].map((mark) => (
        <path
          key={mark.d}
          d={mark.d}
          fill={mark.filled ? "currentColor" : "none"}
          strokeDasharray={mark.dashed ? "0.1 3.6" : undefined}
        />
      ))}
    </svg>
  );
}

/** One of the local Soko icons (kiosk, boda, mpesa, tool), decorative. */
export function SokoIconGlyph({ icon, size = 24 }: { icon: SokoIcon; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
      data-icon={icon}
    >
      <path d={sokoIconPaths[icon]} />
    </svg>
  );
}

export { agentRoles };
