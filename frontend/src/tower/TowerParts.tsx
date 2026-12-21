import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertIcon,
  ArrowLeftIcon,
  CheckIcon,
  LayersIcon,
  RefreshIcon,
  SparklesIcon,
} from "../components/Icons";
import { PokemonAnimatedSprite } from "../components/PokemonAnimatedSprite";
import { titleCase, typeColor } from "../utils/format";
import { towerBandForFloor, towerFloorList, towerFloorReward } from "./towerModel";
import type { TowerAiLevel, TowerBand, TowerConfig, TowerOpponentPreview, TowerRecord } from "./types";

export function TowerBackdrop() {
  return <div className="tower-backdrop" aria-hidden="true" />;
}

const PRIMARY_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-md transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-fg transition hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const DANGER_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-semibold text-danger transition hover:bg-danger/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:cursor-not-allowed disabled:opacity-60";

export function TowerNotice({
  tone = "error",
  children,
}: {
  tone?: "error" | "info";
  children: ReactNode;
}) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`tower-notice tower-notice--${tone}`}>
      {tone === "error" ? (
        <AlertIcon size={16} aria-hidden="true" />
      ) : (
        <SparklesIcon size={16} aria-hidden="true" />
      )}
      <p className="min-w-0 flex-1 text-sm leading-relaxed">{children}</p>
    </div>
  );
}

function TowerCardShell({
  onExit,
  children,
}: {
  onExit?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="tower-page relative min-h-screen overflow-hidden bg-bg text-fg">
      <TowerBackdrop />
      <div className="relative mx-auto w-full max-w-2xl px-4 pb-20 pt-6 sm:px-6">
        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className="tower-back-button inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-xs font-semibold text-fg-secondary transition hover:bg-surface-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <ArrowLeftIcon size={14} aria-hidden="true" />
            {t("tower.backHome")}
          </button>
        )}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

export function TowerMessageCard({
  loading = false,
  icon,
  titleKey,
  bodyKey,
  errorKey,
  onRetry,
  retryKey = "tower.error.retry",
  onExit,
}: {
  loading?: boolean;
  icon?: ReactNode;
  titleKey: string;
  bodyKey?: string;
  errorKey?: string | null;
  onRetry?: () => void;
  retryKey?: string;
  onExit?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <TowerCardShell onExit={onExit}>
      <div className="tower-message-card rounded-3xl border border-border bg-surface-raised/90 p-6 text-center shadow-2xl shadow-black/20 backdrop-blur sm:p-9" role="status">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
          {loading ? (
            <span className="tower-spinner" aria-hidden="true" />
          ) : (
            (icon ?? <AlertIcon size={26} aria-hidden="true" />)
          )}
        </div>
        <h1 className="mt-5 font-heading text-2xl font-semibold text-fg sm:text-3xl">{t(titleKey)}</h1>
        {bodyKey && (
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-fg-secondary">{t(bodyKey)}</p>
        )}
        {errorKey && (
          <div className="mx-auto mt-5 max-w-md text-left">
            <TowerNotice>{t(errorKey)}</TowerNotice>
          </div>
        )}
        {onRetry && (
          <button type="button" onClick={onRetry} className={PRIMARY_BUTTON + " mt-6 w-full sm:w-auto"}>
            <RefreshIcon size={16} aria-hidden="true" />
            {t(retryKey)}
          </button>
        )}
      </div>
    </TowerCardShell>
  );
}

export function TowerAuthGate({
  onSignIn,
  onRetry,
  onExit,
  signedIn,
  messageKey,
}: {
  onSignIn: () => void;
  onRetry?: () => void;
  onExit?: () => void;
  signedIn: boolean;
  messageKey?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <TowerCardShell onExit={onExit}>
      <div className="tower-message-card rounded-3xl border border-border bg-surface-raised/90 p-6 text-center shadow-2xl shadow-black/20 backdrop-blur sm:p-9">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
          <LayersIcon size={26} aria-hidden="true" />
        </div>
        <span className="tower-eyebrow mt-5 inline-flex items-center gap-1.5">
          <SparklesIcon size={13} aria-hidden="true" />
          {t("tower.auth.kicker")}
        </span>
        <h1 className="mt-3 font-heading text-2xl font-semibold text-fg sm:text-3xl">
          {t("tower.auth.title")}
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-fg-secondary">
          {t("tower.auth.body")}
        </p>
        {messageKey && (
          <div className="mx-auto mt-5 max-w-md text-left">
            <TowerNotice>{t(messageKey)}</TowerNotice>
          </div>
        )}
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <button type="button" onClick={onSignIn} className={PRIMARY_BUTTON}>
            {t("tower.auth.signIn")}
          </button>
          {signedIn && onRetry && (
            <button type="button" onClick={onRetry} className={SECONDARY_BUTTON}>
              <RefreshIcon size={16} aria-hidden="true" />
              {t("tower.auth.retry")}
            </button>
          )}
        </div>
      </div>
    </TowerCardShell>
  );
}

export function BandBadge({ level }: { level: TowerAiLevel }) {
  const { t } = useTranslation();
  return (
    <span className={`tower-band-badge tower-band-badge--${level}`}>
      <span className="tower-band-badge__dot" aria-hidden="true" />
      {t(`tower.bands.${level}`)}
    </span>
  );
}

export function TowerRecordCard({
  record,
  titleKey = "tower.record.title",
  subtitleKey = "tower.record.subtitle",
  className = "",
}: {
  record: TowerRecord | null;
  titleKey?: string;
  subtitleKey?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const stats: { key: string; labelKey: string; value: string; accent?: boolean }[] = [
    {
      key: "best",
      labelKey: "tower.record.bestFloor",
      value:
        record && record.bestFloor > 0
          ? String(record.bestFloor)
          : t("tower.record.none"),
      accent: true,
    },
    { key: "runs", labelKey: "tower.record.totalRuns", value: String(record?.totalRuns ?? 0) },
    { key: "wins", labelKey: "tower.record.totalWins", value: String(record?.totalWins ?? 0) },
    { key: "cp", labelKey: "tower.record.totalCp", value: String(record?.totalCp ?? 0) },
  ];
  return (
    <section className={`tower-record-card rounded-3xl border border-border bg-surface-raised/80 p-5 sm:p-6 ${className}`} aria-label={t("tower.record.title")}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold text-fg">{t(titleKey)}</h2>
          <p className="mt-1 text-xs text-fg-secondary">{t(subtitleKey)}</p>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
          <LayersIcon size={19} aria-hidden="true" />
        </span>
      </div>
      <dl className="m-0 mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.key} className="tower-stat rounded-2xl border border-border/70 bg-surface/70 px-3.5 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-fg-secondary">{t(stat.labelKey)}</dt>
            <dd className={`m-0 mt-1 font-heading text-xl font-semibold leading-tight ${stat.accent ? "text-primary" : "text-fg"}`}>
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="tower-record-scope mt-4 border-t border-border/60 pt-3 text-[11px] leading-relaxed text-fg-secondary">
        {t("tower.record.cpScopeNote")}
      </p>
    </section>
  );
}

export function TowerFloorLadder({
  config,
  currentFloor = 0,
}: {
  config: TowerConfig;
  currentFloor?: number;
}) {
  const { t } = useTranslation();
  const floors = towerFloorList(config);
  return (
    <div className="tower-ladder-scroll">
      <ol className="tower-ladder" aria-label={t("tower.overview.ladderTitle")}>
        {floors.map((floor) => {
          const band = towerBandForFloor(config, floor);
          if (!band) return null;
          const state =
            currentFloor > 0 && floor < currentFloor
              ? "is-cleared"
              : floor === currentFloor
                ? "is-current"
                : "is-upcoming";
          const bandLabel = t(`tower.bands.${band.aiLevel}`);
          const reward = towerFloorReward(config, floor);
          const ariaLabel =
            reward !== null
              ? t("tower.overview.floorAriaReward", { floor, band: bandLabel, cp: reward })
              : t("tower.overview.floorAria", { floor, band: bandLabel });
          return (
            <li
              key={floor}
              className={`tower-ladder__step tower-ladder__step--${band.aiLevel} ${state}`}
              aria-label={ariaLabel}
              aria-current={state === "is-current" ? "step" : undefined}
            >
              <span className="tower-ladder__node">
                {state === "is-cleared" ? (
                  <CheckIcon size={14} aria-hidden="true" />
                ) : (
                  <span className="tower-ladder__num">{floor}</span>
                )}
              </span>
              <span className="tower-ladder__band">{bandLabel}</span>
              <span className="tower-ladder__meta">
                {t("tower.overview.teamSizeNote", { count: band.teamSize })}
              </span>
              {reward !== null && (
                <span className="tower-ladder__reward">
                  {t("tower.overview.floorRewardNote", { cp: reward })}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export interface TowerSquadMember {
  name: string;
  nickname?: string | null;
  level: number;
  types: string[];
}

export function TowerSquadList({
  members,
  className = "",
}: {
  members: TowerSquadMember[];
  className?: string;
}) {
  return (
    <ul className={`tower-squad-list grid gap-2 sm:grid-cols-2 ${className}`}>
      {members.map((member, index) => (
        <li
          key={`${member.name}-${index}`}
          className="tower-squad-row flex min-w-0 items-center gap-3 rounded-2xl border border-border/70 bg-surface/70 p-2.5"
        >
          <span className="tower-squad-art flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-raised">
            <PokemonAnimatedSprite
              species={member.name}
              side="front"
              alt={titleCase(member.name)}
              width={44}
              height={44}
              className="h-11 w-11 object-contain"
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-heading text-sm font-semibold text-fg">
                {member.nickname?.trim() || titleCase(member.name)}
              </span>
              <span className="shrink-0 text-[11px] font-semibold tabular-nums text-fg-secondary">
                Lv.{member.level}
              </span>
            </span>
            <span className="mt-1 flex flex-wrap gap-1">
              {member.types.slice(0, 2).map((type) => (
                <span
                  key={type}
                  className="tower-type-pill"
                  style={{ "--type-color": typeColor(type) } as CSSProperties}
                >
                  {titleCase(type)}
                </span>
              ))}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TowerOpponentSquad({
  preview,
  className = "",
}: {
  preview: TowerOpponentPreview[];
  className?: string;
}) {
  return (
    <TowerSquadList
      className={className}
      members={preview.map((member) => ({
        name: member.name,
        nickname: member.nickname,
        level: member.level,
        types: member.types,
      }))}
    />
  );
}

export function TowerRunBar({
  floor,
  maxFloors,
  band,
  rewardCp,
  onRetire,
  disabled = false,
}: {
  floor: number;
  maxFloors: number;
  band: TowerBand | null;
  /** Base CP for winning this floor; hidden when the config does not publish it. */
  rewardCp: number | null;
  onRetire: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const tiles = Array.from({ length: Math.max(0, maxFloors) }, (_, index) => index + 1);
  return (
    <div className="tower-run-bar-shell">
      <div className="tower-run-bar" role="region" aria-label={t("tower.battle.progressLabel")}>
        <span className="tower-run-bar__brand">
          <LayersIcon size={15} aria-hidden="true" />
          {t("tower.badge")}
        </span>
        <span className="tower-run-bar__chip">{t("tower.battle.floorChip", { floor, max: maxFloors })}</span>
        {band && <BandBadge level={band.aiLevel} />}
        <span className="tower-run-pips hide-mobile" aria-hidden="true">
          {tiles.map((tile) => (
            <span
              key={tile}
              className={`tower-run-pip${tile < floor ? " is-cleared" : tile === floor ? " is-current" : ""}`}
            />
          ))}
        </span>
        <span className="tower-run-bar__spacer" />
        {rewardCp !== null && (
          <span
            className="tower-run-bar__cp"
            title={t("tower.battle.rewardPreviewAria", { cp: rewardCp })}
          >
            <SparklesIcon size={13} aria-hidden="true" />
            {t("tower.battle.rewardPreview", { cp: rewardCp })}
          </span>
        )}
        <button
          type="button"
          className="tower-run-bar__retire"
          onClick={onRetire}
          disabled={disabled}
        >
          {t("tower.battle.retire")}
        </button>
      </div>
    </div>
  );
}

export { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON };
