import { useEffect, useState } from "react";
import { dayKeyOf, msUntilNextLocalMidnight } from "../utils/dailyChallenge";

/**
 * The device-local calendar day, refreshed at local midnight and when the tab
 * becomes visible again. Keeps the Daily Challenge in sync across midnight
 * without polling every second.
 */
export function useTodayKey(): string {
  const [dayKey, setDayKey] = useState(() => dayKeyOf(new Date()));

  useEffect(() => {
    let timer: number | undefined;
    const sync = () => setDayKey(dayKeyOf(new Date()));
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        sync();
        schedule();
      }, msUntilNextLocalMidnight(new Date()) + 500);
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      sync();
      schedule();
    };
    schedule();
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return dayKey;
}
