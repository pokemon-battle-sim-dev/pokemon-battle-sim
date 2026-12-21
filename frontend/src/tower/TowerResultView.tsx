import { useTranslation } from "react-i18next";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  LayersIcon,
  LogOutIcon,
  ShieldIcon,
  SparklesIcon,
  TrophyIcon,
} from "../components/Icons";
import {
  BandBadge,
  DANGER_BUTTON,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  TowerBackdrop,
  TowerOpponentSquad,
  TowerRecordCard,
} from "./TowerParts";
import { towerBandForFloor, towerFloorReward } from "./towerModel";
import type { TowerResultState } from "./towerState";
import type { TowerConfig, TowerRecord } from "./types";

export type { TowerResultState } from "./towerState";

const MILESTONE_KEYS: Record<string, string> = {
  B1: "tower.result.milestoneB1",
  B2: "tower.result.milestoneB2",
  B3: "tower.result.milestoneB3",
  B4: "tower.result.milestoneB4",
  B5: "tower.result.milestoneB5",
  CHAMPION: "tower.result.milestoneChampion",
};

export interface TowerResultViewProps {
  result: TowerResultState;
  record: TowerRecord | null;
  config: TowerConfig | null;
  onContinue: () => void;
  onRetire: () => void;
  onClimbAgain: () => void;
  onBackHome: () => void;
}

export function TowerResultView({
  result,
  record,
  config,
  onContinue,
  onRetire,
  onClimbAgain,
  onBackHome,
}: TowerResultViewProps) {
  const { t } = useTranslation();
  const { run } = result;
  const isMidWin = result.floorResult === "won" && !result.finished;
  const isTop = result.floorResult === "won" && result.finished;
  const isLost = result.floorResult === "lost";
  const isRetired = result.floorResult === "retired";
  const nextFloor = isMidWin ? result.nextFloor : null;
  const nextBand = nextFloor ? towerBandForFloor(config, nextFloor) : null;
  const nextReward = nextFloor ? towerFloorReward(config, nextFloor) : null;
  const reachedBand = towerBandForFloor(config, run.current_floor);
  const bandLabel = reachedBand ? t(`tower.bands.${reachedBand.aiLevel}`) : null;
  const baseRewardCp = Math.max(0, result.rewardCp - result.bonusCp);
  const showMilestones = result.floorResult !== "lost" && result.milestonesUnlocked.length > 0;

  let kicker = "";
  let title = "";
  let body = "";
  if (isMidWin) {
    kicker = t("tower.result.wonKicker", { floor: run.best_floor });
    title = t("tower.result.wonTitle", { floor: run.best_floor });
    body = t("tower.result.wonBody");
  } else if (isTop) {
    kicker = t("tower.result.topKicker");
    title = t("tower.result.topTitle", { count: config?.maxFloors ?? run.best_floor });
    body = t("tower.result.topBody");
  } else if (isLost) {
    kicker = t("tower.result.lostKicker");
    title = t("tower.result.lostTitle", { floor: run.current_floor });
    body = t("tower.result.lostBody", { floor: run.current_floor });
  } else {
    kicker = t("tower.result.retiredKicker");
    title = t("tower.result.retiredTitle", { floor: run.current_floor });
    body = t("tower.result.retiredBody");
  }

  const heroIcon = isMidWin || isTop ? (
    <TrophyIcon size={30} aria-hidden="true" />
  ) : isLost ? (
    <ShieldIcon size={30} aria-hidden="true" />
  ) : (
    <LogOutIcon size={30} aria-hidden="true" />
  );

  return (
    <div
      className="tower-page tower-result-page relative min-h-screen overflow-hidden bg-bg text-fg"
      data-testid="tower-result"
      data-result={result.floorResult}
    >
      <TowerBackdrop />
      <div className="relative mx-auto w-full max-w-5xl px-4 pb-20 pt-6 sm:px-6 lg:px-8 lg:pt-9">
        <button
          type="button"
          onClick={onBackHome}
          className="tower-back-button inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-xs font-semibold text-fg-secondary transition hover:bg-surface-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowLeftIcon size={14} aria-hidden="true" />
          {t("tower.result.backHome")}
        </button>

        <header className={`tower-result-hero tower-result-hero--${isTop ? "top" : result.floorResult} mt-5 overflow-hidden rounded-3xl border p-5 sm:p-7`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <span className="tower-result-kicker inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em]">
                <LayersIcon size={14} aria-hidden="true" />
                {kicker}
              </span>
              <h1 className="mt-3 font-heading text-3xl font-semibold leading-tight tracking-tight text-fg sm:text-4xl">
                {title}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fg-secondary sm:text-base">{body}</p>
            </div>
            <span className="tower-result-icon flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-current/20 bg-surface/60">
              {heroIcon}
            </span>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {result.rewardCp > 0 ? (
              <span className="tower-reward-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-heading text-base font-semibold">
                <SparklesIcon size={15} aria-hidden="true" />
                {t("tower.result.rewardEarned", { cp: result.rewardCp })}
              </span>
            ) : (
              <span className="tower-chip">{t("tower.result.rewardNone")}</span>
            )}
            {result.rewardCp > 0 && result.bonusCp > 0 && (
              <span className="tower-chip">
                {t("tower.result.rewardBreakdown", {
                  base: baseRewardCp,
                  bonus: result.bonusCp,
                })}
              </span>
            )}
            {isRetired && (
              <span className="tower-chip">
                <SparklesIcon size={13} aria-hidden="true" />
                {t("tower.result.bankedNote", { cp: run.earned_cp })}
              </span>
            )}
            {bandLabel && (
              <span className="tower-chip">
                {t("tower.overview.floorAria", { floor: run.current_floor, band: bandLabel })}
              </span>
            )}
          </div>
          {showMilestones && (
            <div
              className="tower-result-milestones mt-4 flex flex-wrap items-center gap-2"
              aria-label={t("tower.result.milestonesUnlocked")}
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-fg-secondary">
                <TrophyIcon size={13} aria-hidden="true" />
                {t("tower.result.milestonesUnlocked")}
              </span>
              {result.milestonesUnlocked.map((id) => (
                <span key={id} className="tower-chip">
                  {t(MILESTONE_KEYS[id] ?? id)}
                </span>
              ))}
            </div>
          )}
        </header>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            <section className="tower-panel rounded-3xl border border-border bg-surface-raised/75 p-5 sm:p-6" aria-labelledby="tower-run-stats-title">
              <h2 id="tower-run-stats-title" className="font-heading text-base font-semibold text-fg">
                {t("tower.result.runStatsTitle")}
              </h2>
              <dl className="m-0 mt-3 grid grid-cols-3 gap-2.5">
                <div className="tower-stat rounded-2xl border border-border/70 bg-surface/70 px-3 py-3">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-fg-secondary">
                    {t("tower.result.floorsCleared")}
                  </dt>
                  <dd className="m-0 mt-1 font-heading text-2xl font-semibold text-fg">{run.best_floor}</dd>
                </div>
                <div className="tower-stat rounded-2xl border border-border/70 bg-surface/70 px-3 py-3">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-fg-secondary">
                    {t("tower.result.runCp")}
                  </dt>
                  <dd className="m-0 mt-1 font-heading text-2xl font-semibold text-primary">+{run.earned_cp}</dd>
                </div>
                <div className="tower-stat rounded-2xl border border-border/70 bg-surface/70 px-3 py-3">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-fg-secondary">
                    {t("tower.result.reachedFloor")}
                  </dt>
                  <dd className="m-0 mt-1 font-heading text-2xl font-semibold text-fg">{run.current_floor}</dd>
                </div>
              </dl>
            </section>

            {isMidWin && nextFloor ? (
              <section className="tower-panel tower-next-card rounded-3xl border border-border bg-surface-raised/75 p-5 sm:p-6" aria-labelledby="tower-next-title">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary">
                      {t("tower.result.nextKicker", { floor: nextFloor })}
                    </span>
                    <h2 id="tower-next-title" className="mt-2 font-heading text-xl font-semibold text-fg">
                      {t("tower.result.nextTitle")}
                    </h2>
                    <p className="mt-1 text-sm text-fg-secondary">
                      {t("tower.result.nextBody", {
                        count: result.nextPreview.length || nextBand?.teamSize || 0,
                        band: nextBand ? t(`tower.bands.${nextBand.aiLevel}`) : "",
                      })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {nextBand && <BandBadge level={nextBand.aiLevel} />}
                    {nextReward !== null && (
                      <span className="tower-chip tower-next-reward">
                        <SparklesIcon size={13} aria-hidden="true" />
                        {t("tower.result.nextReward", { cp: nextReward })}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-4">
                  {result.nextPreview.length > 0 ? (
                    <TowerOpponentSquad preview={result.nextPreview} />
                  ) : (
                    <div className="tower-next-pending rounded-2xl border border-dashed border-border bg-surface/40 px-4 py-5 text-center text-sm text-fg-secondary" role="status">
                      {t("tower.result.fallbackNext")}
                    </div>
                  )}
                </div>
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                  <button type="button" onClick={onContinue} className={PRIMARY_BUTTON + " sm:flex-1"}>
                    <ArrowRightIcon size={16} aria-hidden="true" />
                    {t("tower.result.continue", { floor: nextFloor })}
                  </button>
                  <button type="button" onClick={onRetire} className={DANGER_BUTTON}>
                    {t("tower.result.retire")}
                  </button>
                </div>
              </section>
            ) : (
              <section className="tower-panel tower-next-card rounded-3xl border border-border bg-surface-raised/75 p-5 sm:p-6" aria-labelledby="tower-finish-title">
                <h2 id="tower-finish-title" className="font-heading text-xl font-semibold text-fg">
                  {t("tower.result.closedTitle")}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-fg-secondary">
                  {t("tower.result.closedBody")}
                </p>
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                  <button type="button" onClick={onClimbAgain} className={PRIMARY_BUTTON + " sm:flex-1"}>
                    <LayersIcon size={16} aria-hidden="true" />
                    {t("tower.result.climbAgain")}
                  </button>
                  <button type="button" onClick={onBackHome} className={SECONDARY_BUTTON}>
                    {t("tower.result.backHome")}
                  </button>
                </div>
              </section>
            )}
          </div>

          <div className="min-w-0">
            <TowerRecordCard
              record={record}
              titleKey="tower.result.recordTitle"
              subtitleKey="tower.result.recordSubtitle"
              className="h-full"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
