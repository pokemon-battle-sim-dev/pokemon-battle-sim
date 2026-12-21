import { useState } from "react";
import { GridIcon, SparklesIcon, SwordsIcon, TrophyIcon } from "../Icons";
import { PokemonAnimatedSprite } from "../PokemonAnimatedSprite";
import {
  getDailyInfo,
  type DailyBoss,
  type DailyChallengeState,
  type DailyInfo,
} from "../../utils/dailyChallenge";
import type { DailyCopy } from "../../utils/dailyCopy";
import { formatCopy } from "../../utils/dailyCopy";
import { titleCase } from "../../utils/format";
import { getDailyRowMeta, getDailyRowName, tierLabel } from "./dailyUi";
import {
  getDailyRankingEntries,
  summarizeDailyRail,
  type DailyRankingEntry,
  type DailyRankingTab,
} from "./dailyRailModel";

export interface DailyRailProps {
  info: DailyInfo;
  boss: DailyBoss;
  state: DailyChallengeState;
  todayKey: string;
  copy: DailyCopy;
  lang: string | undefined;
  trainerName: string | null;
}

const TABS: DailyRankingTab[] = ["daily", "yours", "week"];

export function DailyRail({ info, boss, state, todayKey, copy, lang, trainerName }: DailyRailProps) {
  const [tab, setTab] = useState<DailyRankingTab>("daily");
  const summary = summarizeDailyRail(state, todayKey);
  const entries = getDailyRankingEntries(tab, state, todayKey);
  const displayName = trainerName || copy.ranking.you;
  const gamesLabel = formatCopy(copy.ranking.todayGames, {
    done: summary.todayGames,
    total: summary.todayGamesTotal,
  });

  function rowValue(entry: DailyRankingEntry): string {
    if (entry.kind === "lifetime") {
      return `${entry.baseCp} ${copy.hero.cpUnit}`;
    }
    const baseCp = entry.dayKey ? getDailyInfo(entry.dayKey).tier.baseCp : entry.baseCp;
    return entry.won ? `+${baseCp} ${copy.hero.cpUnit}` : "—";
  }

  return (
    <aside className="daily-side" aria-label={copy.ranking.railAria}>
      <section className="daily-rail-card daily-team-card" aria-labelledby="daily-team-title">
        <div className="daily-rail-head">
          <h2 id="daily-team-title" className="daily-rail-title">
            <TrophyIcon size={14} />
            {copy.ranking.teamOfDay}
          </h2>
          <span className="daily-rail-meta">
            {tierLabel(info.tier, copy)} · {info.tier.id}
          </span>
        </div>
        <ul className="daily-team-grid">
          {boss.entries.map((entry, index) => {
            const name = titleCase(entry.pokemon.name);
            return (
              <li
                key={entry.id}
                className="daily-team"
                aria-label={index === 0 ? `${name} · ${copy.ranking.lead}` : name}
              >
                <PokemonAnimatedSprite
                  species={entry.pokemon.name}
                  side="front"
                  alt=""
                  loading="lazy"
                  className="daily-team__sprite"
                />
                <span className="daily-team__name">{name}</span>
                {index === 0 && <span className="daily-team__lead-dot" aria-hidden="true" />}
                <span className="daily-team__bar" aria-hidden="true" />
              </li>
            );
          })}
        </ul>
      </section>

      <section className="daily-rail-card daily-ranking-card" aria-labelledby="daily-ranking-title">
        <span className="daily-kicker">
          <SparklesIcon size={12} />
          {copy.ranking.kicker}
        </span>
        <h2 id="daily-ranking-title" className="daily-ranking-title">
          {copy.ranking.title}
        </h2>
        <div className="daily-games-chip" aria-label={formatCopy(copy.ranking.todayGamesAria, { done: summary.todayGames, total: summary.todayGamesTotal })}>
          <GridIcon size={12} />
          {gamesLabel}
        </div>

        <div className="daily-tabs" role="tablist" aria-label={copy.ranking.tabsAria}>
          {TABS.map((item) => (
            <button
              key={item}
              id={`daily-tab-${item}`}
              type="button"
              role="tab"
              aria-selected={tab === item}
              aria-controls="daily-ranking-panel"
              className={`daily-tabs__tab${tab === item ? " is-active" : ""}`}
              onClick={() => setTab(item)}
            >
              {copy.ranking.tabs[item]}
            </button>
          ))}
        </div>

        <div
          id="daily-ranking-panel"
          className="daily-ranking__panel"
          role="tabpanel"
          aria-labelledby={`daily-tab-${tab}`}
        >
          {entries.length === 0 ? (
            <p className="daily-ranking__empty">{copy.ranking.empty[tab]}</p>
          ) : (
            <ol className="daily-ranking__rows">
              {entries.map((entry, index) => (
                <li key={entry.key} className={`daily-row${entry.won ? " is-won" : ""}`}>
                  <span className="daily-row__rank" aria-label={`#${index + 1}`}>
                    {index + 1}
                  </span>
                  <span className="daily-row__body">
                    <span className="daily-row__name">
                      {getDailyRowName(tab, entry, displayName, lang)}
                    </span>
                    <span className="daily-row__meta">{getDailyRowMeta(entry, copy)}</span>
                  </span>
                  <span className="daily-row__value">{rowValue(entry)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <p className="daily-ranking__note">{copy.ranking.localNote}</p>

        <dl className="daily-stats" aria-label={copy.ranking.statsAria}>
          <div className="daily-stat">
            <dt>
              <SwordsIcon size={12} />
              {copy.ranking.streak}
            </dt>
            <dd>{summary.streak}</dd>
          </div>
          <div className="daily-stat">
            <dt>
              <TrophyIcon size={12} />
              {copy.ranking.wins}
            </dt>
            <dd>{summary.wins}</dd>
          </div>
          <div className="daily-stat">
            <dt>
              <SparklesIcon size={12} />
              {copy.ranking.days}
            </dt>
            <dd>{summary.activeDays}</dd>
          </div>
        </dl>
      </section>
    </aside>
  );
}
