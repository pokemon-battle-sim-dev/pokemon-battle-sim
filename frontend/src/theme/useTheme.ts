import { useSyncExternalStore } from "react";
import { getTheme, subscribeTheme, type Theme } from "./index";

const getServerSnapshot = (): Theme => "dark";

/** Subscribes a component to palette changes from any toggle or tab. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, getTheme, getServerSnapshot);
}
