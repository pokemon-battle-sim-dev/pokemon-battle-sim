import type { ReactNode } from "react";

export type MascotMood = "idle" | "happy" | "think" | "celebrate";

const DITTO_BODY = "#F291BE";
const DITTO_BODY_DARK = "#DA6B9F";
const DITTO_FACE = "#2B1B2F";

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
      {/* Body — a wide, soft pink blob with an uneven organic silhouette */}
      <path
        d="M50 12 C39 12 27 18 22 30 C19 38 18 45 16 52 C12 65 20 78 33 81 C42 86 60 86 70 80 C83 76 89 66 84 55 C81 49 83 41 80 33 C75 19 62 12 50 12 Z"
        fill={DITTO_BODY}
      />
      {/* Soft inner shading + a small top highlight for a gummy, translucent feel */}
      <path
        d="M25 38 C22 52 28 69 46 78 C35 69 30 55 33 41 C36 29 46 22 58 20 C43 19 28 25 25 38 Z"
        fill={DITTO_BODY_DARK}
        opacity="0.45"
      />
      <path
        d="M35 24 C42 18 53 17 61 20 C52 18 43 21 36 29 Z"
        fill="#FFFFFF"
        opacity="0.28"
      />
      <g className="mascot-eyes">
        {mood === "think" ? (
          <>
            <circle cx="36" cy="45" r="2.9" fill={DITTO_FACE} />
            <circle cx="64" cy="45" r="2.9" fill={DITTO_FACE} />
          </>
        ) : mood === "happy" || mood === "celebrate" ? (
          <>
            <ellipse cx="36" cy="46" rx="2.7" ry="3.1" fill={DITTO_FACE} />
            <ellipse cx="64" cy="46" rx="2.7" ry="3.1" fill={DITTO_FACE} />
          </>
        ) : (
          <>
            <ellipse cx="36" cy="46" rx="2.5" ry="2.9" fill={DITTO_FACE} />
            <ellipse cx="64" cy="46" rx="2.5" ry="2.9" fill={DITTO_FACE} />
          </>
        )}
      </g>
      {mood === "celebrate" ? (
        <path d="M36 62 q14 13 28 0" stroke={DITTO_FACE} strokeWidth="2.8" fill="none" strokeLinecap="round" />
      ) : mood === "happy" ? (
        <path d="M39 60 q11 8 22 0" stroke={DITTO_FACE} strokeWidth="2.4" fill="none" strokeLinecap="round" />
      ) : mood === "think" ? (
        <ellipse cx="50" cy="63" rx="3" ry="3.6" fill={DITTO_FACE} />
      ) : (
        <path d="M41 61 q9 5 18 0" stroke={DITTO_FACE} strokeWidth="2.2" fill="none" strokeLinecap="round" />
      )}
      {/* Tiny morph sparkles: a little "transform" flourish on the idle loop */}
      <g className="mascot-sparkle" aria-hidden="true">
        <path
          className="mascot-sparkle-a"
          d="M85 12 l1.7 4.5 4.5 1.7 -4.5 1.7 -1.7 4.5 -1.7 -4.5 -4.5 -1.7 4.5 -1.7z"
          fill="var(--color-accent)"
        />
        <circle className="mascot-sparkle-b" cx="14" cy="42" r="1.8" fill="var(--color-accent)" />
      </g>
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
