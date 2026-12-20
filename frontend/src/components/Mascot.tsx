import type { ReactNode } from "react";

export type MascotMood = "idle" | "happy" | "think" | "celebrate";

const DITTO_BODY = "#C08BE0";
const DITTO_BODY_DARK = "#A96ACF";
const DITTO_FACE = "#3A2B4A";

/**
 * The app's mascot — a Ditto. It sits in loaders, tips, and verdicts.
 *
 * `mood` changes only the face (a few cheap paths), never the body, so the
 * shape stays recognisable everywhere. All motion lives in `mascot.css`
 * (breathing / blinking / a celebrate bounce) and is disabled under
 * `prefers-reduced-motion`.
 */
export function Mascot({
  size = 48,
  mood = "idle",
  className,
}: {
  size?: number;
  mood?: MascotMood;
  className?: string;
}) {
  return (
    <svg
      className={`mascot${mood === "celebrate" ? " mascot--celebrate" : ""}${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label="Ditto mascot"
    >
      {/* Body — a soft amorphous blob */}
      <path
        d="M50 11 C32 11 19 26 19 46 C19 63 30 79 45 81 C44 86 40 88 34 88 C31 88 30 91 33 92 C42 93 53 92 60 87 C77 81 84 65 84 47 C84 25 69 11 50 11 Z"
        fill={DITTO_BODY}
      />
      {/* Soft inner shading for a hint of volume */}
      <path
        d="M24 46 C24 63 33 77 45 80 C33 73 27 60 27 46 C27 32 35 20 48 16 C34 19 24 31 24 46 Z"
        fill={DITTO_BODY_DARK}
        opacity="0.35"
      />
      <g className="mascot-eyes">
        {mood === "happy" || mood === "celebrate" ? (
          <>
            <path d="M31 46 q5 -7 11 -1" stroke={DITTO_FACE} strokeWidth="3.4" fill="none" strokeLinecap="round" />
            <path d="M58 46 q5 -7 11 -1" stroke={DITTO_FACE} strokeWidth="3.4" fill="none" strokeLinecap="round" />
          </>
        ) : mood === "think" ? (
          <>
            <circle cx="36" cy="45" r="3.2" fill={DITTO_FACE} />
            <circle cx="64" cy="45" r="3.2" fill={DITTO_FACE} />
          </>
        ) : (
          <>
            <ellipse cx="36" cy="46" rx="3.2" ry="4.4" fill={DITTO_FACE} />
            <ellipse cx="64" cy="46" rx="3.2" ry="4.4" fill={DITTO_FACE} />
          </>
        )}
      </g>
      {mood === "celebrate" ? (
        <path d="M36 62 q14 13 28 0" stroke={DITTO_FACE} strokeWidth="3.4" fill="none" strokeLinecap="round" />
      ) : mood === "happy" ? (
        <path d="M39 60 q11 8 22 0" stroke={DITTO_FACE} strokeWidth="3.2" fill="none" strokeLinecap="round" />
      ) : mood === "think" ? (
        <ellipse cx="50" cy="63" rx="3" ry="3.6" fill={DITTO_FACE} />
      ) : (
        <path d="M41 61 q9 5 18 0" stroke={DITTO_FACE} strokeWidth="2.6" fill="none" strokeLinecap="round" />
      )}
    </svg>
  );
}

/** A mascot beside a short spoken line — for tips, verdicts and empty states. */
export function MascotTip({
  children,
  mood = "idle",
  size = 40,
}: {
  children: ReactNode;
  mood?: MascotMood;
  size?: number;
}) {
  return (
    <div className="mascot-tip">
      <Mascot size={size} mood={mood} />
      <span>{children}</span>
    </div>
  );
}
