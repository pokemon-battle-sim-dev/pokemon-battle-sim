import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { JOURNEYS, readJourneyFacts } from "../utils/journeys";
import { CheckIcon } from "./Icons";

/**
 * The trainer's journey badges — a compact strip of achievements earned by
 * doing things (finishing onboarding, studying the type chart, battling,
 * signing in). Locked badges render as a hollow "not yet" silhouette.
 */
export function JourneysCard() {
  const { t } = useTranslation();
  const [facts] = useState(readJourneyFacts);
  const unlocked = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const j of JOURNEYS) m.set(j.id, j.unlocked(facts));
    return m;
  }, [facts]);

  return (
    <div className="journeys-card">
      <div className="journeys-card__head">
        <span className="section-kicker-v3">{t("journeys.kicker")}</span>
        <h2>{t("journeys.title")}</h2>
        <p>{t("journeys.subtitle")}</p>
      </div>
      <div className="journeys-card__grid">
        {JOURNEYS.map((j) => {
          const on = unlocked.get(j.id);
          return (
            <div key={j.id} className={`journey-badge${on ? " journey-badge--on" : ""}`}>
              <div className="journey-badge__icon">
                {on ? <CheckIcon size={18} /> : <span className="journey-badge__lock" />}
              </div>
              <h3>{t(`journeys.${j.titleKey}`)}</h3>
              <p>{t(`journeys.${j.descKey}`)}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
