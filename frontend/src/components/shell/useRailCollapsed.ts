import { useCallback, useEffect, useState } from "react";
import {
  RAIL_COLLAPSE_BREAKPOINT,
  readRailPreference,
  resolveRailCollapsed,
  writeRailPreference,
  type RailPreference,
} from "./nav";

function currentWidth(): number {
  return typeof window === "undefined" ? RAIL_COLLAPSE_BREAKPOINT : window.innerWidth;
}

/**
 * The rail is open by default on wide desktops, folds on narrower desktops,
 * and remembers an explicit user choice across reloads.
 */
export function useRailCollapsed() {
  const [preference, setPreference] = useState<RailPreference | null>(() => readRailPreference());
  const [width, setWidth] = useState<number>(currentWidth);

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const collapsed = resolveRailCollapsed(preference, width);

  const toggle = useCallback(() => {
    const next: RailPreference = collapsed ? "expanded" : "collapsed";
    setPreference(next);
    writeRailPreference(next);
  }, [collapsed]);

  return { collapsed, toggle };
}
