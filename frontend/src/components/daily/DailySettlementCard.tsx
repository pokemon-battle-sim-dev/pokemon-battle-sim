import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DailyChallengeState, DailyInfo, DailyWinReward } from "../../utils/dailyChallenge";
import { seasonRankOf } from "../../utils/dailyChallenge";
import { formatCopy, getDailyCopy } from "../../utils/dailyCopy";
import { DAILY_STREAK_MILESTONES } from "../../utils/dailyChallengeConstants";
import { formatDailyShareText, type DailyShareCopy } from "../../utils/dailyShare";
import { titleCase } from "../../utils/format";
import { useTeamBuilder } from "../../store/teamBuilder";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  TrophyIcon,
} from "../Icons";
import {
  badgeName,
  dayUnit,
  nextRankOf,
  rankColorClass,
  rankName,
  tierLabel,
  titleName,
} from "./dailyUi";

type ShareStatus = "idle" | "shared" | "copied" | "failed";

function isShareAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * Post-battle settlement for the Daily Challenge. It replaces the shared
 * arena's generic result panel so we can show first-win CP, milestone CP,
 * shield overflow, newly unlocked badges/titles and the live streak — all
 * derived from the pure applyAttemptResult() return value.
 */
export function DailySettlementCard({
  info,
  reward,
  state,
  turns,
  won,
  timedOut = false,
  onRetry,
  onBack,
  onHome,
}: {
  info: DailyInfo;
  reward: DailyWinReward | null;
  state: DailyChallengeState;
  turns: number;
  won: boolean;
  timedOut?: boolean;
  onRetry: () => void;
  onBack: () => void;
  onHome: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { team } = useTeamBuilder();
  const [shareStatus, setShareStatus] = useState<ShareStatus>("idle");
  const copy = getDailyCopy(i18n.language);
  const lang = i18n.language;
  const practice = won && reward === null;
  const title = won
    ? practice
      ? copy.settlement.practiceTitle
      : copy.settlement.winTitle
    : copy.settlement.lossTitle;
  const body = won
    ? practice
      ? copy.settlement.practiceBody
      : copy.settlement.winFirst
    : timedOut
      ? copy.settlement.timeoutBody
      : copy.settlement.lossBody;
  const rank = seasonRankOf(state, info.dayKey);
  const seasonCp = state.seasonCp[String(info.seasonIndex)] ?? 0;
  const nextRank = nextRankOf(rank.id);
  const firstWinDone = Boolean(state.days[info.dayKey]?.won);
  const allTitleCount = DAILY_STREAK_MILESTONES.length;
  const shareCopy: DailyShareCopy = {
    header: t("daily.share.header"),
    win: t("daily.share.win"),
    loss: t("daily.share.loss"),
    timeout: t("daily.share.timeout"),
    tier: t("daily.share.tier"),
    team: t("daily.share.team"),
    streak: t("daily.share.streak"),
    teamSeparator: t("daily.share.teamSeparator"),
    unknownTeam: t("daily.share.unknownTeam"),
  };
  // The snapshot caps the player's team to today's Boss size; mirror that cap
  // here so the shared result names exactly the Pokémon that entered battle.
  const shareTeamNames = team
    .slice(0, info.tier.teamSize)
    .map((entry) => entry.pokemon.nickname?.trim() || titleCase(entry.pokemon.name));
  const shareText = formatDailyShareText({
    copy: shareCopy,
    date: info.dayKey,
    won,
    timedOut,
    turns,
    tierName: tierLabel(info.tier, copy),
    tierId: info.tier.id,
    teamNames: shareTeamNames,
    streak: state.currentStreak,
    url:
      typeof window === "undefined"
        ? ""
        : `${window.location.origin}${window.location.pathname}#/daily-challenge`,
  });
  const shareFeedback =
    shareStatus === "shared"
      ? t("daily.share.shared")
      : shareStatus === "copied"
        ? t("daily.share.copied")
        : shareStatus === "failed"
          ? t("daily.share.failed")
          : "";

  const handleShare = async () => {
    setShareStatus("idle");

    // Prefer the native share sheet when the browser supports it.
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: shareCopy.header, text: shareText });
        setShareStatus("shared");
        return;
      } catch (error) {
        // A dismissed share sheet is not a failure; don't fall back to the clipboard.
        if (isShareAbort(error)) {
          setShareStatus("idle");
          return;
        }
        // Other Web Share failures fall through to the clipboard fallback.
      }
    }

    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      try {
        await navigator.clipboard.writeText(shareText);
        setShareStatus("copied");
        return;
      } catch {
        // Clipboard access can be denied in insecure or restricted contexts.
      }
    }

    setShareStatus("failed");
  };

  return (
    <section
      className={`daily-settlement mx-auto w-full max-w-3xl overflow-hidden rounded-3xl border bg-surface-raised shadow-xl ${
        won ? "border-success/40" : "border-border"
      }`}
      aria-labelledby="daily-settlement-title"
      role="status"
    >
      <div
        className={`relative border-b px-5 py-6 sm:px-7 sm:py-7 ${
          won ? "border-success/25 bg-success/10" : "border-border bg-surface"
        }`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full blur-3xl ${
            won ? "bg-success opacity-20" : "bg-danger opacity-10"
          }`}
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] ${
                won
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-border bg-surface-raised text-fg-secondary"
              }`}
            >
              {won ? <TrophyIcon size={12} /> : <ShieldIcon size={12} />}
              {copy.eyebrow} · {info.tier.id}
            </span>
            <h2
              id="daily-settlement-title"
              className="mb-2 mt-3 font-heading text-2xl font-semibold leading-tight tracking-tight text-fg sm:text-3xl"
            >
              {title}
            </h2>
            <p className="m-0 max-w-xl text-sm leading-relaxed text-fg-secondary">{body}</p>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1">
            <span
              className={`rounded-xl border px-3 py-2 font-heading text-lg font-semibold ${
                won ? "border-success/30 bg-success/10 text-success" : "border-border bg-surface text-fg-secondary"
              }`}
            >
              {won ? copy.settlement.victoryLabel : copy.settlement.defeatLabel}
            </span>
            <span className="font-display text-2xs uppercase tracking-[0.12em] text-muted">
              {copy.settlement.turns} {turns}
            </span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-5 sm:p-7">
        {reward && (
          <div className="rounded-2xl border border-accent/30 bg-accent/5 p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="font-display text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
                  {copy.settlement.cpGained}
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-heading text-3xl font-semibold leading-none text-accent">
                    +{reward.totalCpGained}
                  </span>
                  <span className="font-display text-sm font-semibold text-accent">{copy.hero.cpUnit}</span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-surface px-3 py-1 text-xs font-medium text-fg">
                <SparklesIcon size={12} />
                {formatCopy(copy.settlement.streakNow, {})} {reward.streak}
              </span>
            </div>

            <dl className="m-0 mt-4 grid gap-2 border-t border-accent/15 pt-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-fg-secondary">{copy.settlement.daily}</dt>
                <dd className="m-0 font-display text-fg">+{reward.cpDaily}</dd>
              </div>
              {reward.cpMilestones.map((milestone) => (
                <div className="flex items-center justify-between gap-4" key={milestone.days}>
                  <dt className="text-fg-secondary">
                    {copy.settlement.milestone} · {formatCopy(copy.settlement.milestoneBadge, { days: milestone.days })}
                  </dt>
                  <dd className="m-0 font-display text-fg">+{milestone.cp}</dd>
                </div>
              ))}
              {reward.cpShieldOverflow > 0 && (
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-secondary">{copy.settlement.overflow}</dt>
                  <dd className="m-0 font-display text-fg">+{reward.cpShieldOverflow}</dd>
                </div>
              )}
            </dl>
          </div>
        )}

        {firstWinDone && !practice && (
          <p className="m-0 flex items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs text-fg-secondary">
            <CheckIcon size={14} />
            {copy.settlement.firstWinNote}
          </p>
        )}

        {(reward?.newBadges.length ?? 0) > 0 && (
          <div>
            <h3 className="m-0 mb-2 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
              {copy.settlement.newBadges}
            </h3>
            <div className="flex flex-wrap gap-2">
              {reward?.newBadges.map((badgeId) => (
                <span
                  key={badgeId}
                  className="inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs font-semibold text-fg"
                >
                  <TrophyIcon size={13} />
                  {badgeName(badgeId, lang)}
                </span>
              ))}
            </div>
          </div>
        )}

        {(reward?.newTitles.length ?? 0) > 0 && (
          <div>
            <h3 className="m-0 mb-2 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
              {copy.settlement.newTitles}
            </h3>
            <div className="flex flex-wrap gap-2">
              {reward?.newTitles.map((titleId) => (
                <span
                  key={titleId}
                  className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-fg"
                >
                  <SparklesIcon size={13} />
                  {titleName(titleId, lang)}
                </span>
              ))}
            </div>
          </div>
        )}

        <dl className="m-0 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-border bg-surface px-3.5 py-3">
            <dt className="font-display text-2xs uppercase tracking-[0.12em] text-muted">
              {copy.settlement.streakNow}
            </dt>
            <dd className="m-0 mt-1 font-heading text-xl font-semibold text-fg">
              {state.currentStreak}{" "}
              <span className="text-xs font-normal text-fg-secondary">{dayUnit(state.currentStreak, lang)}</span>
            </dd>
          </div>
          <div className="rounded-2xl border border-border bg-surface px-3.5 py-3">
            <dt className="font-display text-2xs uppercase tracking-[0.12em] text-muted">
              {copy.settlement.best}
            </dt>
            <dd className="m-0 mt-1 font-heading text-xl font-semibold text-fg">
              {state.bestStreak}{" "}
              <span className="text-xs font-normal text-fg-secondary">{dayUnit(state.bestStreak, lang)}</span>
            </dd>
          </div>
          <div className="rounded-2xl border border-border bg-surface px-3.5 py-3">
            <dt className="font-display text-2xs uppercase tracking-[0.12em] text-muted">
              {copy.settlement.shieldNow}
            </dt>
            <dd className="m-0 mt-1 font-heading text-xl font-semibold text-fg">
              {state.shields} <span className="text-xs font-normal text-fg-secondary">/ 1</span>
            </dd>
          </div>
          <div className="rounded-2xl border border-border bg-surface px-3.5 py-3">
            <dt className="font-display text-2xs uppercase tracking-[0.12em] text-muted">
              {copy.settlement.rankNow}
            </dt>
            <dd className="m-0 mt-1 flex items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${rankColorClass(rank.id)}`}
              >
                {rankName(rank.id, lang)}
              </span>
              <span className="font-display text-2xs text-muted">{seasonCp} CP</span>
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-xl border border-transparent bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={onRetry}
          >
            <RefreshIcon size={15} />
            <span>{copy.settlement.tryAgain}</span>
            <ArrowRightIcon size={15} />
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={() => void handleShare()}
          >
            <CopyIcon size={15} />
            <span>{t("daily.share.button")}</span>
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={onBack}
          >
            <span>{copy.settlement.backToHub}</span>
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-xl border border-transparent px-3 py-2.5 text-sm font-medium text-fg-secondary transition-colors hover:text-fg"
            onClick={onHome}
          >
            <span>{copy.settlement.home}</span>
          </button>
        </div>

        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={`m-0 min-h-5 text-xs font-medium ${
            shareStatus === "failed" ? "text-danger" : "text-success"
          }`}
        >
          {shareFeedback}
        </p>

        <p className="m-0 text-xs text-muted">
          {copy.settlement.streakNow}: {state.currentStreak} ·{" "}
          {copy.settlement.newTitles}: {state.titleIds.length}/{allTitleCount}
          {nextRank && (
            <>
              {" "}
              · {formatCopy(copy.progress.nextRank, {
                rank: rankName(nextRank.id, lang),
                cp: Math.max(0, nextRank.minSeasonCp - seasonCp),
              })}
            </>
          )}
        </p>
      </div>
    </section>
  );
}
