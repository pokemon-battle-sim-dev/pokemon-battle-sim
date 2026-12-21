import type { ReactNode } from "react";

export type RollingToken =
  | { kind: "digit"; digit: number; key: string }
  | { kind: "text"; text: string; key: string };

/**
 * Split formatted text into animated digits and settled punctuation. Keys are
 * positional from the right, so a figure growing from 9 to 10 keeps the ones
 * column (and its rolling strip) in the same React slot.
 */
export function splitRollingDigits(text: string): RollingToken[] {
  const chars = Array.from(text);
  const tokens: RollingToken[] = [];
  for (let index = chars.length - 1; index >= 0; index -= 1) {
    const char = chars[index];
    const fromRight = chars.length - 1 - index;
    if (char >= "0" && char <= "9") {
      tokens.unshift({ kind: "digit", digit: char.charCodeAt(0) - 48, key: `d${fromRight}` });
    } else {
      tokens.unshift({ kind: "text", text: char, key: `s${fromRight}` });
    }
  }
  return tokens;
}

export interface RollingNumberProps {
  value: number;
  format?: (value: number) => string;
  className?: string;
}

/** A figure that rolls each digit when its value changes; screen readers get the full text. */
export function RollingNumber({ value, format, className = "" }: RollingNumberProps) {
  const text = format ? format(value) : String(value ?? "");
  const tokens = splitRollingDigits(text);
  const label: ReactNode = text;

  return (
    <span className={`rolling-number${className ? ` ${className}` : ""}`}>
      <span className="rolling-number__sr">{label}</span>
      {tokens.map((token) =>
        token.kind === "digit" ? (
          <span key={token.key} className="rolling-number__digit" aria-hidden="true">
            <span className="rolling-number__sizer">0</span>
            <span
              className="rolling-number__strip"
              style={{ ["--digit" as string]: token.digit } as React.CSSProperties}
            >
              {Array.from({ length: 10 }, (_, digit) => (
                <span key={digit}>{digit}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={token.key} className="rolling-number__char" aria-hidden="true">
            {token.text === " " ? "\u00A0" : token.text}
          </span>
        )
      )}
    </span>
  );
}
