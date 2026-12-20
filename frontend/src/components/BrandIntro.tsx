import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Mascot } from "./Mascot";

const INTRO_KEY = "pokemon-battle:brandIntroSeen";
const HOLD_MS = 1650;
const EXIT_MS = 420;

/**
 * The boot splash — a brief brand beat with the Ditto mascot and the
 * wordmark, played once per device before the app is revealed.
 *
 * It never blocks the app: it is pure CSS motion, auto-dismisses after
 * ~2s, and clicking anywhere skips it immediately. It also never re-shows
 * once the device flag is set, so refreshes land straight on the app.
 */
export function BrandIntro() {
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (window.localStorage.getItem(INTRO_KEY)) {
      setHidden(true);
      return;
    }
    const hold = window.setTimeout(() => setLeaving(true), HOLD_MS);
    return () => window.clearTimeout(hold);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const exit = window.setTimeout(() => {
      window.localStorage.setItem(INTRO_KEY, "1");
      setHidden(true);
    }, EXIT_MS);
    return () => window.clearTimeout(exit);
  }, [leaving]);

  if (hidden) return null;

  return (
    <div
      className={`brand-intro${leaving ? " brand-intro--leaving" : ""}`}
      onClick={() => setLeaving(true)}
      role="presentation"
    >
      <div className="brand-intro__mascot">
        <Mascot size={108} mood="celebrate" />
      </div>
      <h1 className="brand-intro__wordmark">{t("common.appName")}</h1>
      <p className="brand-intro__tagline">{t("brandIntro.tagline")}</p>
      <div className="brand-intro__bar" aria-hidden="true" />
    </div>
  );
}
