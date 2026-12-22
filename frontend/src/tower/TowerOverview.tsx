import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BarChartIcon,
  LayersIcon,
  PencilIcon,
  ShieldIcon,
  SparklesIcon,
} from "../components/Icons";
import {
  BandBadge,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  TowerBackdrop,
  TowerFloorLadder,
  TowerNotice,
  TowerRecordCard,
  TowerSquadList,
} from "./TowerParts";
import { towerFloorReward, type TowerTeamOption } from "./towerModel";
import type { TowerConfig, TowerRecord } from "./types";

export interface TowerOverviewProps {
  config: TowerConfig;
  record: TowerRecord | null;
  teamOptions: TowerTeamOption[];
  selectedTeamId: string | null;
  onSelectTeam: (id: string) => void;
  activeRunBanner?: {
    floor: number;
    maxFloors: number;
    onResume: () => void;
  };
  onStart: () => void;
  starting: boolean;
  setupErrorKey: string | null;
  onGoTeam: () => void;
  onExit: () => void;
}

export function TowerOverview({
  config,
  record,
  teamOptions,
  selectedTeamId,
  onSelectTeam,
  activeRunBanner,
  onStart,
  starting,
  setupErrorKey,
  onGoTeam,
  onExit,
}: TowerOverviewProps) {
  const { t, i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const selected = teamOptions.find((option) => option.id === selectedTeamId) ?? teamOptions[0] ?? null;
  const bandCount = config.bands.length;
  const floorRewards = config.bands
    .map((band) => towerFloorReward(config, band.floorMin))
    .filter((value): value is number => value !== null);
  const minReward = floorRewards.length > 0 ? Math.min(...floorRewards) : null;
  const maxReward = floorRewards.length > 0 ? Math.max(...floorRewards) : null;
  const bonuses = config.bonuses;
  const chips: { key: string; icon: ReactNode; text: string }[] = [
    {
      key: "floors",
      icon: <LayersIcon size={14} aria-hidden="true" />,
      text: t("tower.chips.floors", { count: config.maxFloors }),
    },
    {
      key: "bands",
      icon: <BarChartIcon size={14} aria-hidden="true" />,
      text: t("tower.chips.bands", { count: bandCount }),
    },
    ...(minReward !== null && maxReward !== null
      ? [
          {
            key: "reward",
            icon: <SparklesIcon size={14} aria-hidden="true" />,
            text: t("tower.chips.reward", { min: minReward, max: maxReward }),
          },
        ]
      : []),
    {
      key: "locked",
      icon: <ShieldIcon size={14} aria-hidden="true" />,
      text: t("tower.chips.locked"),
    },
  ];

  return (
    <div className="tower-page relative min-h-screen overflow-hidden bg-bg text-fg" data-testid="tower-overview">
      <TowerBackdrop />
      <div className="relative mx-auto w-full max-w-6xl px-4 pb-20 pt-6 sm:px-6 lg:px-8 lg:pt-9">
        <button
          type="button"
          onClick={onExit}
          className="tower-back-button inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-xs font-semibold text-fg-secondary transition hover:bg-surface-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowLeftIcon size={14} aria-hidden="true" />
          {t("tower.backHome")}
        </button>

        {activeRunBanner && (
          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 shadow-md sm:flex-row sm:items-center sm:justify-between">
            <div>
              <strong className="block font-heading text-base font-semibold text-fg">
                {isZh
                  ? `进行中的爬塔 · 第 ${activeRunBanner.floor} / ${activeRunBanner.maxFloors} 层`
                  : `Active Climb in Progress · Floor ${activeRunBanner.floor} / ${activeRunBanner.maxFloors}`}
              </strong>
              <span className="mt-0.5 block text-xs text-fg-secondary">
                {isZh
                  ? "你可以随时继续当前楼层战斗，或查看下方梯队与历史战绩。"
                  : "Resume your current floor battle whenever ready, or review your Tower stats below."}
              </span>
            </div>
            <button
              type="button"
              onClick={activeRunBanner.onResume}
              className={PRIMARY_BUTTON}
            >
              <ArrowRightIcon size={15} aria-hidden="true" />
              <span>{isZh ? `继续第 ${activeRunBanner.floor} 层` : `Resume Floor ${activeRunBanner.floor}`}</span>
            </button>
          </div>
        )}

        <header className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-stretch">
          <div className="tower-hero-copy flex flex-col justify-center py-1">
            <span className="tower-eyebrow inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-primary">
              <LayersIcon size={13} aria-hidden="true" />
              {t("tower.eyebrow")}
            </span>
            <h1 className="tower-title mt-4 font-heading text-4xl font-semibold leading-[0.98] tracking-tight text-fg sm:text-5xl lg:text-6xl">
              {t("tower.heroLead")}
              <span className="tower-title-accent ml-2 inline-block sm:ml-3">{t("tower.heroAccent")}</span>
            </h1>
            <p className="tower-hero-sub mt-4 max-w-2xl text-sm leading-relaxed text-fg-secondary sm:text-base">
              {t("tower.heroSubtitle")}
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {chips.map((chip) => (
                <li key={chip.key} className="tower-chip">
                  {chip.icon}
                  <span>{chip.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <TowerRecordCard record={record} className="h-full" />
        </header>

        <section className="tower-panel mt-6 rounded-3xl border border-border bg-surface-raised/75 p-5 sm:p-6" aria-labelledby="tower-ladder-title">
          <div className="tower-panel-head flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="tower-ladder-title" className="font-heading text-xl font-semibold text-fg sm:text-2xl">
                {t("tower.overview.ladderTitle")}
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-fg-secondary">
                {t("tower.overview.ladderSubtitle")}
              </p>
            </div>
            <div className="tower-legend flex flex-wrap items-center gap-2">
              <BandBadge level="easy" />
              <BandBadge level="normal" />
              <BandBadge level="hard" />
            </div>
          </div>
          <TowerFloorLadder config={config} currentFloor={record?.bestFloor ?? 0} />
          {bonuses && (
            <p className="tower-bonus-note mt-4 flex max-w-4xl items-start gap-2 text-xs leading-relaxed text-fg-secondary">
              <SparklesIcon size={14} className="mt-0.5 shrink-0 text-primary-text" aria-hidden="true" />
              <span>
                {t("tower.overview.bonusNote", {
                  bandBonus: bonuses.bandFirstClearCp,
                  championFloor: bonuses.championFloor,
                  championBonus: bonuses.championFirstClearCp,
                  repeatBonus: bonuses.championRepeatClearCp,
                })}
              </span>
            </p>
          )}
        </section>

        {!activeRunBanner && (
          <section id="tower-setup" className="tower-panel mt-6 rounded-3xl border border-border bg-surface-raised/75 p-5 sm:p-6" aria-labelledby="tower-setup-title">
          <div className="tower-panel-head">
            <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary">
              {t("tower.overview.setupKicker")}
            </span>
            <h2 id="tower-setup-title" className="mt-2 font-heading text-xl font-semibold text-fg sm:text-2xl">
              {t("tower.overview.setupTitle")}
            </h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-fg-secondary">
              {t("tower.overview.setupSubtitle")}
            </p>
          </div>

          {teamOptions.length === 0 || !selected ? (
            <div className="tower-empty mt-5 flex flex-col items-start gap-4 rounded-2xl border border-dashed border-border bg-surface/50 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-heading text-lg font-semibold text-fg">{t("tower.overview.emptyTitle")}</h3>
                <p className="mt-1 text-sm leading-relaxed text-fg-secondary">{t("tower.overview.emptyBody")}</p>
              </div>
              <button type="button" onClick={onGoTeam} className={PRIMARY_BUTTON + " shrink-0"}>
                <PencilIcon size={16} aria-hidden="true" />
                {t("tower.overview.emptyCta")}
              </button>
            </div>
          ) : (
            <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="flex min-w-0 flex-col gap-2">
                {teamOptions.map((option) => {
                  const active = option.id === selected.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      disabled={starting}
                      onClick={() => onSelectTeam(option.id)}
                      className={`tower-team-option${active ? " is-active" : ""} flex w-full items-center gap-3 rounded-2xl border border-border bg-surface/60 p-3.5 text-left transition hover:border-primary/40 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-70`}
                    >
                      <span className="tower-team-option__radio" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-heading text-base font-semibold text-fg">
                          {option.label}
                        </span>
                        <span className="mt-0.5 block text-xs text-fg-secondary">
                          {t(option.source === "builder" ? "tower.overview.currentSquad" : "tower.overview.savedTeam")}
                          {" · "}
                          {t("tower.overview.monCount", { count: option.entries.length })}
                        </span>
                      </span>
                    </button>
                  );
                })}
                <button type="button" onClick={onGoTeam} className={SECONDARY_BUTTON + " mt-1 w-full"}>
                  <PencilIcon size={16} aria-hidden="true" />
                  {t("tower.overview.editTeam")}
                </button>
              </div>
              <div className="tower-setup-preview min-w-0 rounded-2xl border border-border/80 bg-surface/45 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-heading text-base font-semibold text-fg">{selected.label}</h3>
                  <span className="tower-chip">{t("tower.overview.monCount", { count: selected.entries.length })}</span>
                </div>
                <TowerSquadList
                  className="mt-3"
                  members={selected.entries.map((entry) => ({
                    name: entry.pokemon.name,
                    nickname: entry.pokemon.nickname,
                    level: entry.pokemon.level,
                    types: entry.pokemon.types,
                  }))}
                />
                <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-fg-secondary">
                  <ShieldIcon size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  {t("tower.overview.lockNote")}
                </p>
                {setupErrorKey && (
                  <div className="mt-4">
                    <TowerNotice>{t(setupErrorKey)}</TowerNotice>
                  </div>
                )}
                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <button type="button" onClick={onExit} className={SECONDARY_BUTTON}>
                    {t("tower.backHome")}
                  </button>
                  <button type="button" onClick={onStart} disabled={starting} className={PRIMARY_BUTTON}>
                    {starting ? (
                      <span className="tower-spinner tower-spinner--sm" aria-hidden="true" />
                    ) : (
                      <ArrowRightIcon size={16} aria-hidden="true" />
                    )}
                    {starting ? t("tower.overview.starting") : t("tower.overview.start")}
                  </button>
                </div>
              </div>
            </div>
          )}
          </section>
        )}
      </div>
    </div>
  );
}
