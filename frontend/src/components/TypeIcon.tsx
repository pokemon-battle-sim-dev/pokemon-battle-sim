import type { CSSProperties } from "react";
import { typeColor, typeName } from "../utils/format";

/**
 * Circular type badge with an inline-SVG glyph, coloured by the type. Glyphs are
 * hand-authored geometric symbols (no external image assets) so the offline
 * single-image build keeps working. Rendered white on the type colour.
 */
const GLYPHS: Record<string, JSX.Element> = {
  normal: <circle cx="12" cy="12" r="7" fill="currentColor" />,
  fire: (
    <path
      d="M12 3c.6 2.5 1.8 4 3 5.5 1 1.3 1.5 2.4 1.5 3.5a4.5 4.5 0 0 1-9 0c0-2.5 1.5-4.5 4.5-9z"
      fill="currentColor"
    />
  ),
  water: (
    <path d="M12 3.5C15 8 17 10 17 12.5a5 5 0 0 1-10 0C7 10 9 8 12 3.5z" fill="currentColor" />
  ),
  electric: (
    <path d="M13.2 2 6.5 12.5h4.3L10.8 22l7.7-11.5h-4.3L13.2 2z" fill="currentColor" />
  ),
  grass: (
    <path
      d="M12 21C7.5 19.5 5.5 16 6 11c2.8.8 4.5 2 5.5 4 .9-2 2.7-3.2 5.5-4 .5 5-1.5 8.5-5 10z"
      fill="currentColor"
    />
  ),
  ice: (
    <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M12 2.5v19" />
      <path d="M3.8 7.3l16.4 9.4" />
      <path d="M20.2 7.3 3.8 16.7" />
    </g>
  ),
  fighting: (
    <path
      d="M6.5 11c0-2.5 2-4.5 4.5-4.5 1 0 1.9.3 2.6.9.4-.2.9-.4 1.4-.4 1.9 0 3.5 1.6 3.5 3.5V12c0 .6-.1 1.1-.4 1.6l-.9 3.9h-2.7l-.6-2.6c-.4.1-.9.2-1.4.2h-.4v2.4H9.5v-2.2c-.9-.1-1.5-.8-1.5-1.7V11z"
      fill="currentColor"
    />
  ),
  poison: (
    <g fill="currentColor">
      <circle cx="8.5" cy="7.5" r="2.8" />
      <circle cx="15" cy="10" r="2.8" />
      <circle cx="11.5" cy="16.5" r="2.8" />
    </g>
  ),
  ground: <path d="M2.5 19.5 9.5 7.5l3.2 5.2 2.2-3 6.6 9.8H2.5z" fill="currentColor" />,
  flying: (
    <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none">
      <path d="M3.5 8.5c3.5 0 5 2 8.5 2s5-2 8.5-2" />
      <path d="M3.5 12.5h17" />
      <path d="M3.5 16.5c3.5 0 5-2 8.5-2s5 2 8.5 2" />
    </g>
  ),
  psychic: (
    <g>
      <path
        d="M2.5 12C5.5 7 8.5 5 12 5s6.5 2 9.5 7c-3 5-6 7-9.5 7S5.5 17 2.5 12z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <circle cx="12" cy="12" r="2.8" fill="currentColor" />
    </g>
  ),
  bug: (
    <g fill="currentColor">
      <ellipse cx="12" cy="14" rx="4" ry="6" />
      <circle cx="12" cy="6.5" r="2.4" />
      <path
        d="M9.5 4.5C9 2.8 9.2 1 11 .5M14.5 4.5c.5-1.7.3-3.5-1.5-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </g>
  ),
  rock: <path d="M4.5 18.5 7.5 9.5l3.8 2.8 3.2-6 5 12.2H4.5z" fill="currentColor" />,
  ghost: (
    <path
      d="M12 3.5c-3.9 0-6.5 2.6-6.5 6.5v10.5l2.8-1.9 2.7 2.4 1.5-1.2L14 21l2.7-2.4 2.8 1.9V10c0-3.9-2.6-6.5-6.5-6.5z"
      fill="currentColor"
    />
  ),
  dragon: (
    <path
      d="M3.5 11.5C4 7.5 6.5 4 12 2.5c5.5 1.5 8 5 8.5 9l-2 1.5-2-1.5c-1.2.5-2.6 1-4 .7-.4.9-1.1 1.6-2 1.6s-1.6-.7-2-1.6c-1.4.3-2.8-.2-4-.7l-2 1.5-1-2.5z"
      fill="currentColor"
    />
  ),
  dark: <path d="M12 3.5a8.5 8.5 0 1 0 0 17 6.5 6.5 0 0 1 0-17z" fill="currentColor" />,
  steel: (
    <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M12 2.5 20 7v10l-8 4.5L4 17V7l8-4.5z" />
      <circle cx="12" cy="11.5" r="3.2" />
    </g>
  ),
  fairy: (
    <g fill="currentColor">
      <path d="M12 2.5c.8 4 2.2 6.3 4 8-1.8 1.7-3.2 4-4 8-.8-4-2.2-6.3-4-8 1.8-1.7 3.2-4 4-8z" />
      <path d="M18.5 15c.4 2 1 3 2 4-1 1-1.6 2-2 4-.4-2-1-3-2-4 1-1 1.6-2 2-4z" opacity="0.7" />
    </g>
  ),
};

export function TypeIcon({
  type,
  size = 20,
  className,
  title,
  style,
}: {
  type: string;
  size?: number;
  className?: string;
  title?: string;
  style?: CSSProperties;
}) {
  const label = title ?? typeName(type);
  const glyphSize = Math.round(size * 0.6);
  return (
    <span
      className={`type-icon${className ? ` ${className}` : ""}`}
      style={{ background: typeColor(type), width: size, height: size, ...style }}
      title={label}
      aria-label={label}
      role="img"
    >
      <svg
        viewBox="0 0 24 24"
        width={glyphSize}
        height={glyphSize}
        aria-hidden
        style={{ color: "#fff", display: "block" }}
      >
        {GLYPHS[type] ?? GLYPHS.normal}
      </svg>
    </span>
  );
}

/** Icon + localized label, used in place of the old text-only `.type-chip`. */
export function TypeBadge({
  type,
  size = 18,
  className,
}: {
  type: string;
  size?: number;
  className?: string;
}) {
  return (
    <span className={`type-badge${className ? ` ${className}` : ""}`}>
      <TypeIcon type={type} size={size} />
      <span className="type-badge-label">{typeName(type)}</span>
    </span>
  );
}
