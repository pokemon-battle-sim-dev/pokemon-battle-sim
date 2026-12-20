// Runtime Mobile vs Desktop layout detector.
//
// Writes `data-device="mobile" | "desktop"` and `device-mobile` / `device-desktop`
// classes on `document.documentElement` so both CSS and React components can
// adapt cleanly on real phones/tablets, rotated viewports, and resized desktops.

import { useEffect, useState } from "react";

export type DeviceMode = "mobile" | "desktop";

export const MOBILE_BREAKPOINT_PX = 960;

export interface DeviceSignals {
  width: number;
  isCoarsePointer?: boolean;
  maxTouchPoints?: number;
  userAgent?: string;
}

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

export function detectDeviceMode(signals: DeviceSignals): DeviceMode {
  const { width, isCoarsePointer = false, maxTouchPoints = 0, userAgent = "" } = signals;
  if (width < MOBILE_BREAKPOINT_PX) return "mobile";
  if (isCoarsePointer && width < 1024) return "mobile";
  if (MOBILE_UA_RE.test(userAgent) && (isCoarsePointer || maxTouchPoints > 0) && width < 1200) {
    return "mobile";
  }
  return "desktop";
}

function readBrowserSignals(): DeviceSignals {
  if (typeof window === "undefined") {
    return { width: 1280, isCoarsePointer: false, maxTouchPoints: 0, userAgent: "" };
  }
  const coarse =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse)").matches
      : false;
  return {
    width: window.innerWidth,
    isCoarsePointer: coarse,
    maxTouchPoints: typeof navigator !== "undefined" ? navigator.maxTouchPoints ?? 0 : 0,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent ?? "" : "",
  };
}

export function applyDeviceMode(mode: DeviceMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.device = mode;
  root.classList.toggle("device-mobile", mode === "mobile");
  root.classList.toggle("device-desktop", mode === "desktop");
}

export function useDeviceMode(): DeviceMode {
  const [mode, setMode] = useState<DeviceMode>(() => {
    const initial = detectDeviceMode(readBrowserSignals());
    applyDeviceMode(initial);
    return initial;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      const next = detectDeviceMode(readBrowserSignals());
      applyDeviceMode(next);
      setMode(next);
    };
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: coarse)")
        : null;
    mq?.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      mq?.removeEventListener?.("change", sync);
    };
  }, []);

  return mode;
}
