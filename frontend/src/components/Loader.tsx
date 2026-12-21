import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PokeballIcon } from "./Icons";
import { Mascot, type MascotMood } from "./Mascot";

export type LoaderSize = "xs" | "sm" | "md" | "lg";
export type LoaderScene = "capture" | "battle" | "pokedex" | "think" | "search";

const SCENE_MOOD: Record<LoaderScene, MascotMood> = {
  capture: "happy",
  battle: "celebrate",
  pokedex: "think",
  think: "think",
  search: "idle",
};

export interface LoaderProps {
  size?: LoaderSize;
  /** Scene loaders use the Ditto mascot; omit the scene for the Poké Ball. */
  scene?: LoaderScene;
  label?: string;
  aside?: string;
  children?: ReactNode;
  block?: boolean;
  className?: string;
}

/**
 * Honest waiting state: the Poké Ball for small inline waits, or a Ditto scene
 * for a region that is still filling in. One loader per region.
 */
export function Loader({
  size = "md",
  scene,
  label,
  aside,
  children,
  block = false,
  className = "",
}: LoaderProps) {
  const { t } = useTranslation();
  const text = label ?? t("common.loading");
  const classes = [
    "loader",
    scene ? "loader--scene" : "",
    `loader--${size}`,
    block ? "loader-block" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} role="status" aria-live="polite">
      {scene ? (
        <span className="loader__mascot" aria-hidden="true">
          <Mascot size={size === "lg" ? 136 : 108} mood={SCENE_MOOD[scene]} />
        </span>
      ) : (
        <span className="loader__ball" aria-hidden="true">
          <PokeballIcon size={size === "lg" ? 56 : 32} />
        </span>
      )}
      <span className="loader__copy">
        <span className="loader__label">{text}</span>
      </span>
      {aside || children ? (
        <span className="loader__extra">
          {aside ? <span className="loader__aside">{aside}</span> : null}
          {children}
        </span>
      ) : null}
    </div>
  );
}
