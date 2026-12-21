import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog, TeamEntryInput } from "../types";
import { useTeamBuilder } from "../store/teamBuilder";
import { useTodayKey } from "../hooks/useTodayKey";
import {
  ensureEvaluated,
  getDailyBoss,
  getDailyInfo,
  loadDailyState,
  saveDailyState,
  seasonRankOf,
  type DailyChallengeState,
  type DailyInfo,
} from "../utils/dailyChallenge";
import {
  DAILY_STREAK_MILESTONES,
  DAILY_TIER_ORDER,
} from "../utils/dailyChallengeConstants";
import { formatCopy, getDailyCopy, type DailyCopy } from "../utils/dailyCopy";
import { moveClassName, titleCase, typeColor, typeName } from "../utils/format";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookIcon,
  CheckIcon,
  ClockIcon,
  ShieldIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
  ZapIcon,
} from "../components/Icons";
import { DailyBattleView } from "../components/daily/DailyBattleView";
import { PokemonAnimatedSprite } from "../components/PokemonAnimatedSprite";
import {
  badgeName,
  clearBadgeForTier,
  dayUnit,
  formatDateLabel,
  isZh,
  nextRankOf,
  rankColorClass,
  rankName,
  tierBadgeName,
  tierLabel,
  titleName,
} from "../components/daily/dailyUi";

const STAT_ROWS: { key: string; label: string }[] = [
  { key: "hp", label: "HP" },
  { key: "attack", label: "Atk" },
  { key: "defense", label: "Def" },
  { key: "sp_attack", label: "SpA" },
  { key: "sp_defense", label: "SpD" },
  { key: "speed", label: "Spe" },
];

function loadEvaluated(dayKey: string): DailyChallengeState {
  const next = ensureEvaluated(loadDailyState(), dayKey);
  saveDailyState(next);
  return next;
}

function aiLabel(ai: "normal" | "hard", lang: string | undefined): string {
  if (isZh(lang)) return ai === "hard" ? "困难" : "普通";
  return ai === "hard" ? "Hard" : "Normal";
}

function TypeChip({ type, small = false }: { type: string; small?: boolean }) {
  const color = typeColor(type);
  return (
    <span
      className={`inline-flex items-center rounded-full font-display font-semibold uppercase tracking-wide text-white ${
        small ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-2xs"
      }`}
      style={{ backgroundColor: color }}
    >
      {typeName(type)}
    </span>
  );
}

function StatTile({
  label,
  value,
  hint,
  icon,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
  accent?: boolean;
}) {
  return (
    <div
      className={`flex flex-col rounded-2xl border p-3.5 ${
        accent ? "border-accent/30 bg-accent/5" : "border-border bg-surface"
      }`}
    >
      <dt className="flex items-center gap-1.5 font-display text-2xs font-semibold uppercase tracking-[0.12em] text-muted">
        {icon}
        {label}
      </dt>
      <dd className="m-0 mt-1.5 font-heading text-xl font-semibold leading-none text-fg">
        {value}
        {hint && <span className="ml-1.5 font-sans text-2xs font-normal text-fg-secondary">{hint}</span>}
      </dd>
    </div>
  );
}

function TeamPreview({
  team,
  max,
  copy,
  onGoTeam,
}: {
  team: TeamEntryInput[];
  max: number;
  copy: DailyCopy;
  onGoTeam: () => void;
}) {
  if (team.length === 0) {
    return (
      <div className="mt-4 flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border-strong bg-surface px-4 py-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="m-0 max-w-xl text-sm leading-relaxed text-fg-secondary">{copy.hero.teamEmpty}</p>
        <button
          type="button"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3.5 py-2 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          onClick={onGoTeam}
        >
          <BookIcon size={15} />
          {copy.hero.editTeam}
          <ArrowRightIcon size={14} />
        </button>
      </div>
    );
  }
  const shown = team.slice(0, max);
  return (
    <div className="mt-4">
      <div
        className={`grid gap-2.5 sm:grid-cols-2 ${
          shown.length === 4 ? "xl:grid-cols-2" : "xl:grid-cols-3"
        }`}
      >
        {shown.map((entry, index) => {
          const p = entry.pokemon;
          return (
            <div
              key={entry.id}
              className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-surface px-3 py-2.5"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-active font-display text-2xs font-semibold text-fg-secondary">
                {index + 1}
              </span>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface-raised">
                <PokemonAnimatedSprite
                  species={p.name}
                  side="front"
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-contain p-0.5"
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-fg">
                  {p.nickname || titleCase(p.name)}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1">
                  {p.types.map((type) => (
                    <TypeChip key={type} type={type} small />
                  ))}
                </span>
              </span>
              <span className="shrink-0 font-display text-2xs text-muted">Lv.{p.level ?? 50}</span>
            </div>
          );
        })}
      </div>
      {team.length > max && (
        <p className="m-0 mt-3 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs leading-relaxed text-warning">
          <ShieldIcon size={14} />
          {formatCopy(copy.hero.teamTooBig, { count: team.length, max })}
        </p>
      )}
      <p className="m-0 mt-3 text-xs text-muted">{copy.hero.noStreakRisk}</p>
    </div>
  );
}

function BossCard({
  entry,
  index,
  copy,
  catalog,
  isLead,
}: {
  entry: TeamEntryInput;
  index: number;
  copy: DailyCopy;
  catalog: PokedexCatalog;
  isLead: boolean;
}) {
  const p = entry.pokemon;
  const baseStats = catalog.pokemon[p.name]?.stats;
  const bst = baseStats
    ? Object.values(baseStats).reduce((sum, value) => sum + Number(value ?? 0), 0)
    : null;
  const moves = p.moves ?? [];
  return (
    <article className="flex flex-col overflow-hidden rounded-3xl border border-border bg-surface-raised p-4 transition-colors hover:border-border-strong sm:p-5">
      <div className="flex items-start gap-3.5 sm:gap-4">
        <div
          className={`relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border ${
            isLead ? "border-primary/40 bg-primary/10" : "border-border bg-surface"
          }`}
        >
          <PokemonAnimatedSprite
            species={p.name}
            side="front"
            alt={titleCase(p.name)}
            loading="lazy"
            className="h-full w-full object-contain p-1.5"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 font-display text-2xs font-semibold uppercase tracking-[0.12em] ${
                isLead
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-surface text-fg-secondary"
              }`}
            >
              {isLead ? copy.boss.lead : formatCopy(copy.boss.slot, { slot: index + 1 })}
            </span>
            {bst !== null && <span className="font-display text-2xs text-muted">BST {bst}</span>}
          </div>
          <h3 className="m-0 mt-1.5 truncate font-heading text-lg font-semibold leading-tight text-fg sm:text-xl">
            {titleCase(p.name)}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {p.types.map((type) => (
              <TypeChip key={type} type={type} />
            ))}
            <span className="ml-0.5 font-display text-2xs text-muted">Lv.{p.level ?? 50}</span>
          </div>
        </div>
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-surface px-3 py-2">
        <span className="font-display text-2xs uppercase tracking-[0.12em] text-muted">{copy.boss.ability}</span>
        <span className="truncate text-xs font-medium text-fg" title={titleCase(p.ability ?? "")}>
          {p.ability ? titleCase(p.ability) : "—"}
        </span>
      </div>

      <dl className="m-0 mt-3 grid grid-cols-3 gap-1.5">
        {STAT_ROWS.map((row) => (
          <div
            key={row.key}
            className="flex items-baseline justify-between gap-1 rounded-lg bg-surface px-2 py-1.5"
            title={row.label}
          >
            <dt className="font-display text-[10px] font-semibold uppercase tracking-wide text-muted">
              {row.label}
            </dt>
            <dd className="m-0 font-display text-xs font-semibold text-fg">{Number(p.stats[row.key] ?? 0)}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3.5">
        <div className="font-display text-2xs font-semibold uppercase tracking-[0.12em] text-muted">
          {copy.boss.moves}
        </div>
        {moves.length === 0 ? (
          <p className="m-0 mt-1.5 text-xs text-muted">{copy.boss.noMoves}</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {moves.map((move) => {
              const color = typeColor(move.move_type ?? "normal");
              const isStatus = move.damage_class === "status" || !move.power;
              return (
                <span
                  key={move.name}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-2xs text-fg"
                  style={{ borderColor: `${color}66`, backgroundColor: `${color}1A` }}
                  title={`${typeName(move.move_type ?? "normal")} · ${moveClassName(move.damage_class ?? "physical")}`}
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <span className="font-medium">{titleCase(move.name)}</span>
                  <span className="font-display text-[10px] text-muted">
                    {isStatus ? copy.boss.statusMove : formatCopy(copy.boss.power, { power: move.power ?? 0 })}
                  </span>
                </span>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
}

function ProgressPanel({
  state,
  info,
  copy,
  lang,
}: {
  state: DailyChallengeState;
  info: DailyInfo;
  copy: DailyCopy;
  lang: string | undefined;
}) {
  const seasonCp = state.seasonCp[String(info.seasonIndex)] ?? 0;
  const rank = seasonRankOf(state, info.dayKey);
  const nextRank = nextRankOf(rank.id);
  const nextMilestone = DAILY_STREAK_MILESTONES.find((m) => !state.badgeIds.includes(m.badgeId));
  const tierBadges = DAILY_TIER_ORDER.map((id) => ({
    id: clearBadgeForTier(id).id,
    group: copy.progress.firstClear,
    label: tierBadgeName(id, lang),
  }));
  const streakBadges = DAILY_STREAK_MILESTONES.map((m) => ({
    id: m.badgeId,
    group: copy.progress.trackTitle,
    label: `${badgeName(m.badgeId, lang)} · ${formatCopy(copy.progress.trackDays, { days: m.days })}`,
  }));
  const allBadges = [...tierBadges, ...streakBadges];
  const earnedCount = allBadges.filter((badge) => state.badgeIds.includes(badge.id)).length;

  return (
    <section className="mt-8" aria-labelledby="daily-progress-title">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <span className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
            {copy.eyebrow} · {formatCopy(copy.hero.seasonDay, { day: info.cycleDay + 1 })}
          </span>
          <h2
            id="daily-progress-title"
            className="m-0 mt-1 font-heading text-xl font-semibold tracking-tight text-fg sm:text-2xl"
          >
            {copy.progress.title}
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs text-fg-secondary">
          <ShieldIcon size={13} />
          {copy.progress.shield}: {state.shields > 0 ? copy.progress.shieldReady : copy.progress.shieldEmpty}
        </span>
      </div>

      <dl className="m-0 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile
          label={copy.progress.streak}
          value={state.currentStreak}
          hint={dayUnit(state.currentStreak, lang)}
          icon={<SwordsIcon size={12} />}
          accent
        />
        <StatTile
          label={copy.progress.best}
          value={state.bestStreak}
          hint={dayUnit(state.bestStreak, lang)}
          icon={<TrophyIcon size={12} />}
        />
        <StatTile
          label={copy.progress.lifetime}
          value={state.lifetimeCp}
          hint={copy.hero.cpUnit}
          icon={<SparklesIcon size={12} />}
        />
        <StatTile
          label={formatCopy(copy.progress.season, { season: info.seasonIndex + 1 })}
          value={seasonCp}
          hint={copy.hero.cpUnit}
          icon={<ZapIcon size={12} />}
        />
        <StatTile
          label={copy.progress.shield}
          value={state.shields}
          hint="max 1"
          icon={<ShieldIcon size={12} />}
        />
        <StatTile
          label={copy.progress.rank}
          value={
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${rankColorClass(rank.id)}`}
            >
              {rankName(rank.id, lang)}
            </span>
          }
        />
      </dl>

      {(nextRank || seasonCp > 0) && (
        <p className="m-0 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-secondary">
          <ZapIcon size={13} />
          {nextRank
            ? formatCopy(copy.progress.nextRank, {
                rank: rankName(nextRank.id, lang),
                cp: Math.max(0, nextRank.minSeasonCp - seasonCp),
              })
            : copy.progress.maxRank}
        </p>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="rounded-3xl border border-border bg-surface-raised p-4 sm:p-5">
          <h3 className="m-0 flex items-center gap-2 font-heading text-base font-semibold text-fg">
            <TrophyIcon size={16} />
            {copy.progress.trackTitle}
          </h3>
          <ol className="m-0 mt-3.5 grid list-none gap-2 p-0 sm:grid-cols-2">
            {DAILY_STREAK_MILESTONES.map((milestone) => {
              const done = state.badgeIds.includes(milestone.badgeId);
              const isNext = !done && nextMilestone?.days === milestone.days;
              return (
                <li
                  key={milestone.days}
                  className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 ${
                    done
                      ? "border-success/30 bg-success/5"
                      : isNext
                        ? "border-accent/40 bg-accent/5"
                        : "border-border bg-surface opacity-70"
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-xl font-display text-xs font-semibold ${
                      done
                        ? "bg-success/15 text-success"
                        : isNext
                          ? "bg-accent/15 text-accent"
                          : "bg-surface-active text-fg-secondary"
                    }`}
                  >
                    {milestone.days}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-fg">
                      {badgeName(milestone.badgeId, lang)}
                    </span>
                    <span className="mt-0.5 block text-2xs leading-snug text-fg-secondary">
                      {titleName(milestone.titleId, lang)} · +{milestone.cp} CP
                      {milestone.shield > 0 ? ` · +${milestone.shield} ${copy.progress.shield}` : ""}
                    </span>
                  </span>
                  {done ? (
                    <span className="flex shrink-0 items-center gap-1 font-display text-2xs font-semibold text-success">
                      <CheckIcon size={13} />
                      {copy.progress.trackDone}
                    </span>
                  ) : isNext ? (
                    <span className="flex shrink-0 items-center gap-1 font-display text-2xs font-semibold text-accent">
                      <ClockIcon size={13} />
                      {copy.progress.trackNext}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>

        <div className="flex flex-col gap-4">
          <div className="rounded-3xl border border-border bg-surface-raised p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 flex items-center gap-2 font-heading text-base font-semibold text-fg">
                <SparklesIcon size={16} />
                {copy.progress.badgesTitle}
              </h3>
              <span className="font-display text-2xs text-muted">
                {formatCopy(copy.progress.earnedCount, { count: earnedCount })} / {allBadges.length}
              </span>
            </div>
            <p className="m-0 mt-3 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              {copy.progress.firstClear}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {tierBadges.map((badge) => {
                const done = state.badgeIds.includes(badge.id);
                return (
                  <span
                    key={badge.id}
                    title={badge.label}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-2xs font-medium ${
                      done
                        ? "border-warning/40 bg-warning/10 text-fg"
                        : "border-dashed border-border bg-transparent text-muted opacity-70"
                    }`}
                  >
                    {done ? <TrophyIcon size={11} /> : <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" />}
                    {badge.label}
                  </span>
                );
              })}
            </div>
            {earnedCount === 0 && (
              <p className="m-0 mt-2.5 text-xs text-muted">{copy.progress.noBadges}</p>
            )}
            <p className="m-0 mt-4 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              {copy.progress.trackTitle}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {streakBadges.map((badge) => {
                const done = state.badgeIds.includes(badge.id);
                return (
                  <span
                    key={badge.id}
                    title={badge.label}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-2xs font-medium ${
                      done
                        ? "border-warning/40 bg-warning/10 text-fg"
                        : "border-dashed border-border bg-transparent text-muted opacity-70"
                    }`}
                  >
                    {done ? <TrophyIcon size={11} /> : <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" />}
                    {badge.label}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl border border-border bg-surface-raised p-4 sm:p-5">
            <h3 className="m-0 font-heading text-base font-semibold text-fg">{copy.progress.titlesTitle}</h3>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {DAILY_STREAK_MILESTONES.map((milestone) => {
                const done = state.titleIds.includes(milestone.titleId);
                return (
                  <span
                    key={milestone.titleId}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium ${
                      done
                        ? "border-primary/40 bg-primary/10 text-fg"
                        : "border-dashed border-border text-muted opacity-70"
                    }`}
                  >
                    <SparklesIcon size={11} />
                    {titleName(milestone.titleId, lang)}
                  </span>
                );
              })}
            </div>
            {state.titleIds.length === 0 && <p className="m-0 mt-2.5 text-xs text-muted">{copy.progress.noTitles}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

export function DailyChallengePage({
  catalog,
  onExit,
  onGoTeam,
  onProgressChange,
}: {
  catalog: PokedexCatalog | null | undefined;
  onExit: () => void;
  onGoTeam: () => void;
  onProgressChange?: (inProgress: boolean) => void;
}) {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const copy = getDailyCopy(lang);
  const todayKey = useTodayKey();
  const { team } = useTeamBuilder();
  const [state, setState] = useState<DailyChallengeState>(() => loadEvaluated(todayKey));
  const [mode, setMode] = useState<"hub" | "battle">("hub");
  const [battleDayKey, setBattleDayKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // The entry card lives below the fold on the landing page. Always open the
  // hub (and each battle) from the top instead of inheriting the old scroll.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [mode]);

  const info = useMemo(() => getDailyInfo(todayKey), [todayKey]);
  const boss = useMemo(() => (catalog ? getDailyBoss(todayKey, catalog) : null), [catalog, todayKey]);
  const battleInfo = useMemo(
    () => (battleDayKey ? getDailyInfo(battleDayKey) : null),
    [battleDayKey]
  );
  const battleBoss = useMemo(
    () => (battleDayKey && catalog ? getDailyBoss(battleDayKey, catalog) : null),
    [battleDayKey, catalog]
  );

  // Re-evaluate when the calendar day rolls over (or after returning to hub),
  // and persist the evaluation (shield consumption / streak reset) immediately.
  useEffect(() => {
    if (mode !== "hub") return;
    setState(loadEvaluated(todayKey));
  }, [todayKey, mode]);

  useEffect(() => {
    if (mode === "hub") onProgressChange?.(false);
  }, [mode, onProgressChange]);

  if (mode === "battle" && battleInfo && battleBoss) {
    return (
      <DailyBattleView
        key={`${battleInfo.dayKey}-${attempt}`}
        info={battleInfo}
        boss={battleBoss}
        onExit={onExit}
        onRetry={() => setAttempt((value) => value + 1)}
        onBackToHub={() => {
          setMode("hub");
          setBattleDayKey(null);
        }}
        onHome={onExit}
        onProgressChange={onProgressChange}
        onSettled={(next) => setState(next)}
      />
    );
  }

  const backButton = (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-xl border border-transparent px-2.5 py-1.5 text-sm font-medium text-fg-secondary transition-colors hover:bg-surface hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      onClick={onExit}
    >
      <ArrowLeftIcon size={15} />
      {copy.back}
    </button>
  );

  if (!catalog || !boss) {
    return (
      <div className="daily-page mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        {backButton}
        <div className="mt-5 rounded-3xl border border-border bg-surface-raised p-6 sm:p-8">
          <span className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
            {copy.eyebrow}
          </span>
          <h1 className="m-0 mt-2 font-heading text-2xl font-semibold text-fg sm:text-3xl">{copy.title}</h1>
          <p className="m-0 mt-3 text-sm leading-relaxed text-fg-secondary">{copy.common.unavailable}</p>
        </div>
      </div>
    );
  }

  const todayRecord = state.days[todayKey];
  const firstWinDone = Boolean(todayRecord?.won);
  const maxTeam = info.tier.teamSize;
  const canStart = team.length > 0;
  const startBattle = () => {
    setBattleDayKey(todayKey);
    setAttempt((value) => value + 1);
    setMode("battle");
  };
  const primaryLabel = canStart
    ? firstWinDone
      ? copy.hero.practiceStart
      : copy.hero.start
    : copy.hero.needTeam;
  const primaryAction = canStart ? startBattle : onGoTeam;
  const earnedTierBadge = todayRecord?.won ? clearBadgeForTier(info.tierId).id : null;

  return (
    <div className="daily-page relative min-h-screen overflow-hidden bg-bg text-fg">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[460px] opacity-90"
        style={{
          background:
            "radial-gradient(60% 100% at 15% 0%, color-mix(in srgb, var(--color-danger) 16%, transparent) 0%, transparent 65%), radial-gradient(45% 80% at 90% 5%, color-mix(in srgb, var(--color-accent) 12%, transparent) 0%, transparent 70%)",
        }}
      />
      <div className="relative mx-auto w-full max-w-6xl px-4 pb-16 pt-5 sm:px-6 lg:pt-8">
        {backButton}

        <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
          <div className="relative flex flex-col justify-between overflow-hidden rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-8">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-primary opacity-20 blur-3xl"
            />
            <div className="relative">
              <span className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1.5 font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                <SparklesIcon size={13} />
                {copy.eyebrow} · {formatDateLabel(todayKey, lang)}
              </span>
              <h1 className="m-0 mt-4 max-w-xl font-heading text-3xl font-semibold leading-[1.08] tracking-tight text-fg sm:text-4xl">
                {copy.title}
              </h1>
              <p className="m-0 mt-4 max-w-xl text-sm leading-relaxed text-fg-secondary sm:text-base">
                {copy.subtitle}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg">
                  <TrophyIcon size={13} />
                  {tierLabel(info.tier, copy)} · {info.tier.id}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary">
                  <ClockIcon size={13} />
                  {formatCopy(copy.hero.season, { season: info.seasonIndex + 1 })}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary">
                  {formatCopy(copy.hero.seasonDay, { day: info.cycleDay + 1 })}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary">
                  <ClockIcon size={13} />
                  {formatDateLabel(todayKey, lang)}
                </span>
              </div>
            </div>

            <div className="relative mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                onClick={primaryAction}
              >
                {canStart ? <SwordsIcon size={17} /> : <BookIcon size={17} />}
                {primaryLabel}
                <ArrowRightIcon size={16} />
              </button>
              {canStart && (
                <button
                  type="button"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  onClick={onGoTeam}
                >
                  {copy.hero.editTeam}
                </button>
              )}
              {!canStart && (
                <span className="text-xs text-fg-secondary">{copy.hero.teamEmpty}</span>
              )}
            </div>
          </div>

          <aside className="relative flex flex-col overflow-hidden rounded-3xl border border-primary/30 bg-surface-raised p-5 shadow-lg sm:p-6">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-16 -right-8 select-none font-heading text-[9rem] font-semibold leading-none text-primary opacity-10"
            >
              {info.tier.id}
            </div>
            <div className="relative flex items-center justify-between gap-2">
              <span className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-primary">
                {copy.hero.today}
              </span>
              <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 font-display text-2xs font-semibold text-primary">
                {info.tier.id} · {aiLabel(info.tier.ai, lang)}
              </span>
            </div>
            <h2 className="relative m-0 mt-3 font-heading text-2xl font-semibold tracking-tight text-fg">
              {tierLabel(info.tier, copy)}
            </h2>
            <p className="relative m-0 mt-2.5 text-sm leading-relaxed text-fg-secondary">
              {copy.tiers[info.tierId].body}
            </p>

            <dl className="relative m-0 mt-5 grid grid-cols-2 gap-2">
              <div className="rounded-2xl border border-border bg-surface px-3.5 py-3">
                <dt className="font-display text-2xs uppercase tracking-[0.12em] text-muted">{copy.hero.bossSize}</dt>
                <dd className="m-0 mt-1 inline-flex items-baseline gap-1 font-heading text-xl font-semibold text-fg">
                  {info.tier.teamSize}
                  <span className="font-sans text-2xs font-normal text-fg-secondary">Pokémon</span>
                </dd>
              </div>
              <div className="rounded-2xl border border-border bg-surface px-3.5 py-3">
                <dt className="font-display text-2xs uppercase tracking-[0.12em] text-muted">{copy.hero.ai}</dt>
                <dd className="m-0 mt-1 inline-flex items-baseline gap-1 font-heading text-xl font-semibold text-fg">
                  {aiLabel(info.tier.ai, lang)}
                  <span className="font-sans text-2xs font-normal text-fg-secondary">{copy.hero.level}</span>
                </dd>
              </div>
              <div className="col-span-2 flex items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent/5 px-3.5 py-3">
                <div>
                  <dt className="font-display text-2xs uppercase tracking-[0.12em] text-muted">
                    {copy.hero.firstReward}
                  </dt>
                  <dd className="m-0 mt-1 font-heading text-xl font-semibold leading-none text-accent">
                    +{info.tier.baseCp} <span className="font-display text-sm font-semibold">{copy.hero.cpUnit}</span>
                  </dd>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-2xs font-semibold ${
                    firstWinDone
                      ? "border-success/30 bg-success/10 text-success"
                      : "border-accent/30 bg-accent/10 text-accent"
                  }`}
                >
                  {firstWinDone ? <CheckIcon size={12} /> : <SparklesIcon size={12} />}
                  {firstWinDone ? copy.entry.firstWinDone : copy.entry.firstWinReady}
                </span>
              </div>
            </dl>
          </aside>
        </section>

        <section className="mt-5 rounded-3xl border border-border bg-surface-raised p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="m-0 font-heading text-lg font-semibold tracking-tight text-fg sm:text-xl">
                {copy.hero.teamTitle}
              </h2>
              <p className="m-0 mt-1 font-display text-2xs font-semibold uppercase tracking-[0.12em] text-muted">
                {formatCopy(copy.hero.teamCount, { count: team.length, max: maxTeam })}
              </p>
            </div>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              onClick={onGoTeam}
            >
              {copy.hero.editTeam}
              <ArrowRightIcon size={14} />
            </button>
          </div>
          {firstWinDone && (
            <p className="m-0 mt-3 flex items-start gap-2 rounded-xl border border-info/30 bg-info/10 px-3.5 py-2.5 text-xs leading-relaxed text-info">
              <SparklesIcon size={14} />
              {copy.hero.practiceHint}
            </p>
          )}
          <TeamPreview team={team} max={maxTeam} copy={copy} onGoTeam={onGoTeam} />
        </section>

        <section className="mt-8" aria-labelledby="daily-boss-title">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                {tierLabel(info.tier, copy)} · {info.tierId}
              </span>
              <h2
                id="daily-boss-title"
                className="m-0 mt-1 font-heading text-xl font-semibold tracking-tight text-fg sm:text-2xl"
              >
                {copy.boss.title}
              </h2>
              <p className="m-0 mt-1 text-xs text-fg-secondary">{copy.boss.subtitle}</p>
            </div>
            {earnedTierBadge && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs font-semibold text-fg">
                <TrophyIcon size={13} />
                {badgeName(earnedTierBadge, lang)}
              </span>
            )}
          </div>
          <div className="grid gap-3.5 md:grid-cols-2">
            {boss.entries.map((entry, index) => (
              <BossCard
                key={entry.id}
                entry={entry}
                index={index}
                copy={copy}
                catalog={catalog}
                isLead={index === 0}
              />
            ))}
          </div>
        </section>

        <ProgressPanel state={state} info={info} copy={copy} lang={lang} />

        <section className="mt-6 rounded-3xl border border-border bg-surface-raised p-5 sm:p-6">
          <h2 className="m-0 flex items-center gap-2 font-heading text-lg font-semibold tracking-tight text-fg">
            <ShieldIcon size={17} />
            {copy.hero.howTitle}
          </h2>
          <ol className="m-0 mt-3 grid list-none gap-2 p-0 text-sm leading-relaxed text-fg-secondary sm:grid-cols-3">
            {[copy.hero.rule1, copy.hero.rule2, copy.hero.rule3].map((rule, index) => (
              <li key={rule} className="flex gap-2.5 rounded-2xl border border-border bg-surface px-3.5 py-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-active font-display text-2xs font-semibold text-fg">
                  {index + 1}
                </span>
                <span>{rule}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
