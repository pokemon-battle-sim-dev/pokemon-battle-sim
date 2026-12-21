import { useTranslation } from "react-i18next";
import {
  ArrowRightIcon,
  LayersIcon,
  PokeballIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
} from "../components/Icons";
import "../styles/champion-page.css";

export function ChampionPage() {
  const { t } = useTranslation();

  return (
    <div className="app champion-page" data-testid="champion-status">
      <header className="cp-head">
        <div>
          <div className="cp-kicker">{t("champion.kicker")}</div>
          <h1 className="cp-title">{t("nav.champion")}</h1>
          <p className="cp-lead">{t("champion.lead")}</p>
        </div>
        <a className="cp-btn cp-btn--quiet" href="#/games">
          <span>{t("champion.backGames")}</span>
          <ArrowRightIcon size={14} />
        </a>
      </header>

      <section className="cp-console" aria-label={t("champion.consoleLabel")}>
        <div className="cp-console__bar">
          <span className="cp-console__signal" aria-hidden="true">
            <span className="cp-signal-dot" />
            {t("champion.status")}
          </span>
          <span className="cp-console__tag">{t("champion.consoleTop")}</span>
          <span className="cp-console__id">{t("champion.consoleId")}</span>
        </div>
        <div className="cp-console__body">
          <div className="cp-console__emblem" aria-hidden="true">
            <span className="cp-emblem-ring cp-emblem-ring--outer" />
            <span className="cp-emblem-ring cp-emblem-ring--inner" />
            <span className="cp-emblem-core">
              <TrophyIcon size={44} />
            </span>
            <span className="cp-emblem-dot cp-emblem-dot--a" />
            <span className="cp-emblem-dot cp-emblem-dot--b" />
            <span className="cp-emblem-dot cp-emblem-dot--c" />
          </div>
          <div className="cp-console__copy">
            <h2>{t("champion.statusTitle")}</h2>
            <p>{t("champion.statusBody")}</p>
            <div className="cp-console__signal-row" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      </section>

      <div className="cp-columns">
        <section className="cp-panel" aria-label={t("champion.existsTitle")}>
          <div className="cp-panel__head">
            <span className="cp-panel__icon" aria-hidden="true">
              <PokeballIcon size={18} />
            </span>
            <h2>{t("champion.existsTitle")}</h2>
          </div>
          <ul className="cp-links">
            <li>
              <a className="cp-link" href="#/daily-challenge">
                <span className="cp-link__icon" aria-hidden="true">
                  <SparklesIcon size={18} />
                </span>
                <span className="cp-link__copy">
                  <span className="cp-link__title">{t("champion.existsDaily")}</span>
                  <span className="cp-link__cta">
                    {t("champion.existsDailyCta")}
                    <ArrowRightIcon size={14} />
                  </span>
                </span>
              </a>
            </li>
            <li>
              <a className="cp-link" href="#/local-battle">
                <span className="cp-link__icon" aria-hidden="true">
                  <SwordsIcon size={18} />
                </span>
                <span className="cp-link__copy">
                  <span className="cp-link__title">{t("champion.existsLocal")}</span>
                  <span className="cp-link__cta">
                    {t("champion.existsLocalCta")}
                    <ArrowRightIcon size={14} />
                  </span>
                </span>
              </a>
            </li>
            <li>
              <a className="cp-link" href="#/teams">
                <span className="cp-link__icon" aria-hidden="true">
                  <LayersIcon size={18} />
                </span>
                <span className="cp-link__copy">
                  <span className="cp-link__title">{t("champion.existsTeams")}</span>
                  <span className="cp-link__cta">
                    {t("champion.existsTeamsCta")}
                    <ArrowRightIcon size={14} />
                  </span>
                </span>
              </a>
            </li>
          </ul>
          <p className="cp-panel__note">{t("champion.footerNote")}</p>
        </section>

        <section className="cp-panel" aria-label={t("champion.plansTitle")}>
          <div className="cp-panel__head">
            <span className="cp-panel__icon" aria-hidden="true">
              <TrophyIcon size={18} />
            </span>
            <h2>{t("champion.plansTitle")}</h2>
          </div>
          <ol className="cp-plans">
            {[1, 2, 3].map((step) => (
              <li key={step}>
                <span className="cp-plan-num" aria-hidden="true">
                  {String(step).padStart(2, "0")}
                </span>
                <div>
                  <h3>{t(`champion.plan${step}Title`)}</h3>
                  <p>{t(`champion.plan${step}Body`)}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
