import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/client";
import type { PublicAccountProfile } from "../../data/accountStore";
import type { PokedexCatalog } from "../../types";
import { dayKeyFor } from "../../quiz/quizModel";
import { loadDailyMimicState, MIMIC_MAX_GUESSES, type DailyMimicState } from "../../utils/dailyMimic";
import type { TrainerStats } from "../../utils/trainerProfile";
import { getPokemonImage, getPokemonSprite } from "../../utils/pokemonAssets";
import { Mascot } from "../Mascot";
import { DailyMimicModal } from "./DailyMimicModal";
import {
  AlertIcon,
  ArrowRightIcon,
  BookIcon,
  CheckIcon,
  GridIcon,
  LayersIcon,
  PokeballIcon,
  RefreshIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
  ZapIcon,
} from "../Icons";
import { buildWeekActivity, getGreetingKey, getSeasonPhase } from "./homeModel";
import { TowerEntryCard, type TowerEntryStatus } from "../../tower/TowerEntryCard";

const SQUAD_ART = ["garchomp", "gengar", "dragonite", "metagross", "milotic", "tyranitar"];
const ONBOARD_ART = ["pikachu", "eevee", "bulbasaur"];
const HERO_BOSS = "gengar";
const MIME_CLUES = 5;

const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export interface HomeDashboardProps {
  account: PublicAccountProfile | null;
  stats: TrainerStats;
  catalog?: PokedexCatalog | null;
  /** Caller-supplied clock keeps greeting/streak rendering deterministic in tests. */
  now?: Date;
  loading?: boolean;
  offline?: boolean;
  loadingStep?: number;
  loadingTotal?: number;
  onStart: () => void;
  onLocalBattle?: () => void;
  onDaily?: () => void;
  onTower?: () => void;
  onOpenAccount: () => void;
  onRetry?: () => void;
}

/**
 * The Home dashboard, split from the data-loading page so every section can be
 * rendered and tested as plain markup. All activity shown here is real:
 * the streak and week dots come from recorded battles; unbuilt modes keep
 * their honest "Soon" / "In development" status.
 */
export function HomeDashboard({
  account,
  stats,
  catalog = null,
  now = new Date(),
  loading = false,
  offline = false,
  loadingStep = 0,
  loadingTotal = 0,
  onStart,
  onLocalBattle,
  onDaily,
  onTower,
  onOpenAccount,
  onRetry,
}: HomeDashboardProps) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const greeting = getGreetingKey(now);
  const seasonPhase = getSeasonPhase(now);
  const battleTimestamps = (account?.battleHistory ?? []).map((record) => record.endedAt);
  const week = buildWeekActivity(battleTimestamps, now);
  const activeToday = week.days.find((day) => day.isToday)?.active ?? false;
  const todayKey = dayKeyFor(now);

  const [mimicOpen, setMimicOpen] = useState(false);
  const [mimicState, setMimicState] = useState<DailyMimicState>(() => loadDailyMimicState(todayKey));
  const [towerStatus, setTowerStatus] = useState<TowerEntryStatus | null>(null);

  useEffect(() => {
    setMimicState(loadDailyMimicState(todayKey));
  }, [todayKey]);

  useEffect(() => {
    if (!account) {
      setTowerStatus(null);
      return;
    }
    let cancelled = false;
    void Promise.all([
      api.getTowerActive().catch(() => null),
      api.getTowerRecord().catch(() => null),
    ]).then(([active, record]) => {
      if (cancelled) return;
      const activeFloor =
        active && active.active && active.run.status === "active"
          ? active.run.current_floor
          : null;
      const maxFloors = 10;
      const bestFloor = record?.bestFloor ?? (active && active.active ? active.run.best_floor : 0);
      if (activeFloor !== null || bestFloor > 0) {
        setTowerStatus({ activeFloor, maxFloors, bestFloor });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [account]);

  const titleName = (title: TrainerStats["activeTitle"] | null | undefined) =>
    title ? (isZh ? title.nameZh : title.nameEn) : "";
  const activeTitleName = titleName(stats.activeTitle);
  const nextTitleName = titleName(stats.nextTitle);

  const battles = account?.battleHistory.length ?? 0;
  const teamsSaved = account?.savedTeams.length ?? 0;
  const year = now.getFullYear();
  const hasBattles = battles > 0;
  const bannerTitle = hasBattles
    ? t("landing.home.bannerTitleHasBattles", { year })
    : t("landing.home.bannerTitleNew", { year });
  const bannerDesc = hasBattles
    ? t("landing.home.bannerDescHasBattles", { battles, wins: stats.wins, teams: teamsSaved })
    : t("landing.home.bannerDescNew");

  const primaryAction = onDaily ?? onLocalBattle ?? onStart;
  const displayName = account?.displayName || account?.username || "";
  const greetingChip = account
    ? t("landing.home.greetingUserChip", { name: displayName })
    : t("landing.home.greetingGuestChip");

  return (
    <div className="home-hub" data-testid="home-dashboard">
      <div className="home-hub__main">
        <header className="home-greeting">
          <div className="home-greeting__avatar">
            <Mascot size={50} mood="happy" />
          </div>
          <div className="home-greeting__copy">
            <h2 className="home-greeting__title">{t(`landing.home.greeting.${greeting}`)}</h2>
            <a className="home-greeting__chip" href="#/champion">
              <span>{greetingChip}</span>
              <ArrowRightIcon size={14} />
            </a>
          </div>
        </header>

        <section className="home-seasonal" aria-label={t("landing.home.seasonalAria")}>
          <div className="home-seasonal__art" aria-hidden="true">
            <span className="home-seasonal__spark home-seasonal__spark--one" />
            <span className="home-seasonal__spark home-seasonal__spark--two" />
            <Mascot size={48} mood="celebrate" />
          </div>
          <div className="home-seasonal__copy">
            <p className="home-seasonal__kicker">
              {seasonPhase === "wrapped"
                ? t("landing.home.bannerKickerWrapped", { year })
                : t("landing.home.bannerKickerSeason", { year })}
            </p>
            <h2 className="home-seasonal__title">{bannerTitle}</h2>
            <p className="home-seasonal__desc">{bannerDesc}</p>
          </div>
          <div className="home-seasonal__actions">
            <button type="button" className="home-btn home-btn--soft" onClick={onOpenAccount}>
              {t("landing.home.bannerAction")}
            </button>
            <a className="home-seasonal__quiet" href="#/games">
              {t("landing.home.bannerQuiet")}
              <ArrowRightIcon size={13} />
            </a>
          </div>
        </section>

        {loading && (
          <div className="home-notice" role="status">
            <span className="home-notice__spinner" aria-hidden="true" />
            <div>
              <strong>{t("landing.loadingTitle", { step: loadingStep, total: loadingTotal })}</strong>
              <p>{t("landing.initializing")}</p>
            </div>
          </div>
        )}

        {offline && (
          <div className="home-notice home-notice--offline" role="alert">
            <span className="home-notice__icon" aria-hidden="true">
              <AlertIcon size={18} />
            </span>
            <div className="home-notice__copy">
              <strong>{t("landing.offlineNoticeTitle")}</strong>
              <p>{t("landing.offlineNoticeDesc")}</p>
            </div>
            <div className="home-notice__actions">
              {onRetry && (
                <button type="button" className="home-btn home-btn--soft" onClick={onRetry}>
                  <RefreshIcon size={14} />
                  <span>{t("landing.retry")}</span>
                </button>
              )}
              {onLocalBattle && (
                <button type="button" className="home-btn home-btn--soft" onClick={onLocalBattle}>
                  <SwordsIcon size={14} />
                  <span>{t("landing.localBattleCta")}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <section className="home-champion" aria-labelledby="home-champion-title">
          <div className="home-champion__copy">
            <p className="home-champion__eyebrow">
              <span className="home-dot home-dot--live" aria-hidden="true" />
              {t("landing.home.championEyebrow")}
            </p>
            <h2 id="home-champion-title" className="home-champion__title">
              {t("landing.home.championTitle")}
            </h2>
            <p className="home-champion__desc">{t("landing.home.championDesc")}</p>
            <p className="home-champion__meta">{t("landing.home.championMeta")}</p>
            <div className="home-champion__footer">
              <div className="home-champion__team" role="group" aria-label={t("landing.home.championTeamAria")}>
                {SQUAD_ART.map((name) => (
                  <span key={name} className="home-champion__team-member">
                    <img src={getPokemonSprite(name, "front")} alt="" aria-hidden="true" loading="lazy" />
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="home-cta"
                onClick={primaryAction}
                aria-label={t("landing.home.heroCtaAria")}
              >
                <SwordsIcon size={16} />
                <span>{t("landing.home.heroCta")}</span>
                <ArrowRightIcon size={15} />
              </button>
            </div>
          </div>
          <div className="home-champion__art" aria-hidden="true">
            <span className="home-champion__sun" />
            <img
              className="home-champion__silhouette"
              src={getPokemonImage(HERO_BOSS)}
              alt=""
              loading="eager"
            />
            <img className="home-champion__boss" src={getPokemonImage(HERO_BOSS)} alt="" loading="eager" />
            <span className="home-champion__vs">VS</span>
          </div>
        </section>

        {onTower && (
          <div className="home-tower-entry">
            <TowerEntryCard onOpen={onTower} towerStatus={towerStatus} />
          </div>
        )}

        <section className="home-route" aria-labelledby="home-route-title">
          <div className="home-route__head">
            <h2 id="home-route-title" className="home-route__title">
              {t("landing.home.routeTitle")}
            </h2>
            <a className="home-route__all" href="#/games">
              {t("landing.home.routeAll")}
              <ArrowRightIcon size={13} />
            </a>
          </div>
          <div className="home-route__grid">
            <article className="home-route-card home-route-card--daily">
              <div className="home-route-card__top">
                <span className="home-route-card__icon" aria-hidden="true">
                  <SparklesIcon size={18} />
                </span>
                <span className="home-status home-status--live">{t("landing.home.statusOpen")}</span>
              </div>
              <div>
                <h3 className="home-route-card__title">{t("landing.home.routeDailyTitle")}</h3>
                <p className="home-route-card__desc">{t("landing.home.routeDailyDesc")}</p>
              </div>
              <p className="home-route-card__meta">{t("landing.home.routeDailyMeta")}</p>
              <button
                type="button"
                className="home-btn home-btn--soft home-route-card__action"
                onClick={onDaily ?? onLocalBattle ?? onStart}
              >
                <SwordsIcon size={15} />
                <span>{t("landing.home.routeDailyCta")}</span>
                <ArrowRightIcon size={14} />
              </button>
              <span className="home-route-card__watermark" aria-hidden="true">
                <PokeballIcon size={132} />
              </span>
            </article>

            <a className="home-route-card home-route-card--link home-route-card--quiz" href="#/quiz">
              <div className="home-route-card__top">
                <span className="home-route-card__icon" aria-hidden="true">
                  <BookIcon size={18} />
                </span>
                <span className="home-status home-status--live">{t("landing.home.statusOpen")}</span>
              </div>
              <h3 className="home-route-card__title">{t("landing.home.routeQuizTitle")}</h3>
              <p className="home-route-card__desc">{t("landing.home.routeQuizDesc")}</p>
              <p className="home-route-card__meta">{t("landing.home.routeQuizMeta")}</p>
              <span className="home-route-card__link">
                {t("landing.home.routeQuizCta")}
                <ArrowRightIcon size={14} />
              </span>
            </a>

            <a className="home-route-card home-route-card--link home-route-card--tier" href="#/ref/tierlist">
              <div className="home-route-card__top">
                <span className="home-route-card__icon" aria-hidden="true">
                  <GridIcon size={18} />
                </span>
                <span className="home-status">{t("landing.home.statusPreview")}</span>
              </div>
              <h3 className="home-route-card__title">{t("landing.home.routeTierTitle")}</h3>
              <p className="home-route-card__desc">{t("landing.home.routeTierDesc")}</p>
              <p className="home-route-card__meta">{t("landing.home.routeTierMeta")}</p>
              <span className="home-route-card__link">
                {t("landing.home.routeTierCta")}
                <ArrowRightIcon size={14} />
              </span>
            </a>
          </div>
        </section>

        <section className="home-squad-bar" aria-labelledby="home-squad-title">
          <span className="home-squad-bar__icon" aria-hidden="true">
            <LayersIcon size={18} />
          </span>
          <div className="home-squad-bar__copy">
            <h2 id="home-squad-title" className="home-squad-bar__title">
              {t("landing.home.buildTitle")}
            </h2>
            <p>{t("landing.home.buildDesc")}</p>
          </div>
          <button type="button" className="home-btn home-btn--soft" onClick={onStart}>
            <span>{t("landing.home.buildCta")}</span>
            <ArrowRightIcon size={14} />
          </button>
        </section>

      </div>

      <aside className="home-hub__rail" aria-label={t("landing.home.railAria")}>
        <article className="home-rail-card home-streak" aria-labelledby="home-streak-heading">
          <div className="home-streak__head">
            <span className="home-streak__icon" aria-hidden="true">
              <ZapIcon size={18} />
            </span>
            <h3 id="home-streak-heading" className="home-streak__heading">
              <span className="home-streak__number">{week.streak}</span>
              <span className="home-streak__unit">{t("landing.home.streakDays")}</span>
            </h3>
            {activeToday ? (
              <span className="home-streak__lit">
                <CheckIcon size={13} />
                {t("landing.home.streakLit")}
              </span>
            ) : (
              <button type="button" className="home-rail-link" onClick={onDaily ?? onLocalBattle ?? onStart}>
                {t("landing.home.streakLight")}
                <ArrowRightIcon size={13} />
              </button>
            )}
          </div>

          <ol className="home-streak__week" aria-label={t("landing.home.weekAria")}>
            {week.days.map((day) => {
              const weekday = t(`landing.home.weekdays.${WEEKDAY_KEYS[day.weekdayIndex]}`);
              const state = day.active ? t("landing.home.dayLit") : t("landing.home.dayOpen");
              const classes = [
                "home-streak__day",
                day.active ? "is-lit" : "",
                day.isToday ? "is-today" : "",
                day.isFuture ? "is-future" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <li
                  key={day.key}
                  className={classes}
                  aria-label={t("landing.home.dayAria", { weekday, date: day.dateNumber, state })}
                  aria-current={day.isToday ? "date" : undefined}
                >
                  <span className="home-streak__weekday" aria-hidden="true">
                    {weekday}
                  </span>
                  <span className="home-streak__date" aria-hidden="true">
                    {day.dateNumber}
                  </span>
                  <span className="home-streak__pip" aria-hidden="true" />
                </li>
              );
            })}
          </ol>

          <div className="home-streak__foot">
            <div className="home-streak__meta">
              <p className="home-streak__title">{t("landing.home.streakTitle", { title: activeTitleName })}</p>
              <p className="home-streak__next">
                {nextTitleName
                  ? t("landing.home.streakNext", { name: nextTitleName })
                  : t("landing.home.streakMax")}
                <span aria-hidden="true"> · </span>
                {t("landing.home.streakPoints", { points: stats.points })}
              </p>
            </div>
            <a className="home-rail-link" href="#/account/overview">
              {t("landing.home.streakTitlesCta")}
              <ArrowRightIcon size={13} />
            </a>
          </div>
        </article>

        <article className="home-rail-card home-mime" aria-labelledby="home-mime-title">
          <div className="home-mime__art" aria-hidden="true">
            <Mascot size={40} mood={mimicState.solved ? "celebrate" : "think"} />
          </div>
          <div className="home-mime__body">
            <p className="home-mime__eyebrow">
              <span className="home-dot home-dot--pink" aria-hidden="true" />
              {t("landing.home.mimeTitleShort")}
              <span className="home-mime__soon">
                {mimicState.solved
                  ? isZh
                    ? "已识破"
                    : "Solved"
                  : isZh
                    ? "今日开放"
                    : "Live"}
              </span>
            </p>
            <p className="home-mime__pips" aria-hidden="true">
              {Array.from({ length: MIME_CLUES }, (_, index) => (
                <i
                  key={index}
                  className={
                    index < Math.min(MIME_CLUES, mimicState.guesses.length + 1)
                      ? "is-active"
                      : undefined
                  }
                />
              ))}
            </p>
            <h3 id="home-mime-title" className="home-mime__heading">
              {t("landing.home.mimeTitle")}
            </h3>
            <p className="home-mime__desc">
              {isZh
                ? "根据 5 条渐进线索，猜出百变怪今天变身成了哪只宝可梦。"
                : "Guess which mystery Pokémon Ditto is mimicking today from 5 progressive clues."}
            </p>
            <button
              type="button"
              className="home-mime__play"
              disabled={!catalog}
              onClick={() => setMimicOpen(true)}
            >
              <span>
                {mimicState.solved || mimicState.guesses.length >= MIMIC_MAX_GUESSES
                  ? isZh
                    ? "查看结果"
                    : "View result"
                  : t("landing.home.mimePlay")}
              </span>
              <ArrowRightIcon size={13} />
            </button>
          </div>
        </article>
        <DailyMimicModal
          open={mimicOpen}
          onClose={() => setMimicOpen(false)}
          catalog={catalog}
          dayKey={todayKey}
          onStateChange={setMimicState}
        />

        <article className="home-rail-card home-center" aria-labelledby="home-center-title">
          <h3 id="home-center-title" className="home-center__title">
            <span className="home-dot home-dot--pink" aria-hidden="true" />
            {t("landing.home.centerTitle")}
          </h3>
          <div className="home-center__list">
            <a className="home-center__row" href="#/pokepuzzle">
              <span className="home-center__icon home-center__icon--puzzle" aria-hidden="true">
                <GridIcon size={15} />
              </span>
              <span className="home-center__label">{t("landing.home.centerPuzzle")}</span>
              <span className="home-center__state">{t("landing.home.centerPuzzleStatus")}</span>
              <ArrowRightIcon size={13} />
            </a>
            <a className="home-center__row" href="#/champion">
              <span className="home-center__icon home-center__icon--champion" aria-hidden="true">
                <TrophyIcon size={15} />
              </span>
              <span className="home-center__label">{t("landing.home.centerChampion")}</span>
              <span className="home-center__state">{t("landing.home.centerChampionStatus")}</span>
              <ArrowRightIcon size={13} />
            </a>
            <a className="home-center__row" href="#/ref/forum">
              <span className="home-center__icon home-center__icon--diary" aria-hidden="true">
                <BookIcon size={15} />
              </span>
              <span className="home-center__label">{t("landing.home.centerDiary")}</span>
              <span className="home-center__state">{t("landing.home.centerDiaryStatus")}</span>
              <ArrowRightIcon size={13} />
            </a>
          </div>
          <a className="home-center__foot" href="#/games">
            <span>{t("landing.home.centerFooter")}</span>
            <ArrowRightIcon size={14} />
          </a>
        </article>

        <article className="home-rail-card home-onboard" aria-labelledby="home-onboard-title">
          <div className="home-onboard__art" aria-hidden="true">
            {ONBOARD_ART.map((name) => (
              <img key={name} src={getPokemonImage(name)} alt="" loading="lazy" />
            ))}
          </div>
          <h3 id="home-onboard-title" className="home-rail-title">
            {t("landing.home.onboardTitle")}
          </h3>
          <p className="home-rail-desc">{t("landing.home.onboardDesc")}</p>
          <button type="button" className="home-rail-link" onClick={onOpenAccount}>
            {account ? t("landing.home.onboardUserCta") : t("landing.home.onboardGuestCta")}
            <ArrowRightIcon size={13} />
          </button>
        </article>
      </aside>
    </div>
  );
}
