import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../../types";
import { useTodayKey } from "../../hooks/useTodayKey";
import { ensureEvaluated, getDailyBoss, loadDailyState } from "../../utils/dailyChallenge";
import { getDailyCopy, formatCopy } from "../../utils/dailyCopy";
import { titleCase } from "../../utils/format";
import { PokemonAnimatedSprite } from "../PokemonAnimatedSprite";
import { dayUnit, formatDateLabel, tierLabel } from "./dailyUi";
import { ArrowRightIcon, CheckIcon, ShieldIcon, SparklesIcon } from "../Icons";

/**
 * Landing-page entry card for the Daily Challenge. It previews today's Boss
 * lineup and the player's live streak, then opens the dedicated challenge hub.
 * Rendered only when the catalog is loaded and App wires the callback.
 */
export function DailyEntryCard({
  catalog,
  onOpen,
}: {
  catalog: PokedexCatalog;
  onOpen: () => void;
}) {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const copy = getDailyCopy(i18n.language);
  const todayKey = useTodayKey();
  const state = useMemo(() => ensureEvaluated(loadDailyState(), todayKey), [todayKey]);
  const boss = useMemo(() => getDailyBoss(todayKey, catalog), [todayKey, catalog]);
  const { info } = boss;
  const tierName = tierLabel(info.tier, copy);
  const firstWinDone = Boolean(state.days[todayKey]?.won);
  const firstWinLabel = firstWinDone ? copy.entry.firstWinDone : copy.entry.firstWinReady;

  return (
    <section
      className="daily-entry relative overflow-hidden rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6 lg:p-7"
      aria-labelledby="daily-entry-title"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-28 h-64 w-64 rounded-full bg-primary opacity-20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-accent opacity-10 blur-3xl"
      />

      <div className="relative grid items-center gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-primary">
              <SparklesIcon size={12} />
              {formatCopy(copy.entry.eyebrow, { date: formatDateLabel(todayKey, i18n.language) })}
            </span>
            <span className="inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-1 font-display text-2xs font-semibold uppercase tracking-[0.1em] text-fg-secondary">
              {tierName} · {info.tier.id}
            </span>
          </div>

          <h2
            id="daily-entry-title"
            className="m-0 font-heading text-xl font-semibold leading-tight tracking-tight text-fg sm:text-2xl"
          >
            {copy.entry.title}
          </h2>
          <p className="mb-4 mt-2 max-w-xl text-sm leading-relaxed text-fg-secondary">
            {formatCopy(copy.entry.body, {
              count: info.tier.teamSize,
              tier: tierName,
              cp: info.tier.baseCp,
            })}
          </p>

          <div className="mb-5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              {copy.entry.streak} <b className="font-display text-fg">{state.currentStreak}</b>{" "}
              {dayUnit(state.currentStreak, lang)}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                firstWinDone
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-accent/30 bg-accent/10 text-accent"
              }`}
            >
              {firstWinDone ? <CheckIcon size={12} /> : <ShieldIcon size={12} />}
              {firstWinLabel}
            </span>
            {state.shields > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary">
                <ShieldIcon size={12} />
                {copy.progress.shield} ×{state.shields}
              </span>
            )}
          </div>

          <button
            type="button"
            className="daily-cta group inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={onOpen}
          >
            <span>{copy.entry.cta}</span>
            <ArrowRightIcon size={15} />
          </button>
        </div>

        <div className="min-w-0 rounded-2xl border border-border bg-surface/80 p-4 backdrop-blur-sm">
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="font-display text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
              {copy.hero.today} · {tierName}
            </span>
            <span className="rounded-full bg-primary/15 px-2 py-0.5 font-display text-2xs font-semibold text-primary">
              +{info.tier.baseCp} {copy.hero.cpUnit}
            </span>
          </div>

          <ul className="daily-entry-lineup m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
            {boss.entries.map((entry, index) => (
              <li
                key={entry.id}
                className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-surface-raised px-2.5 py-2"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-bg/60">
                  <PokemonAnimatedSprite
                    species={entry.pokemon.name}
                    side="front"
                    alt={titleCase(entry.pokemon.name)}
                    loading="lazy"
                    className="h-10 w-10 object-contain"
                    onFinalError={(event) => {
                      event.currentTarget.style.visibility = "hidden";
                    }}
                  />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-2xs text-muted">#{String(index + 1).padStart(2, "0")}</span>
                  <span className="block truncate text-xs font-semibold text-fg">{titleCase(entry.pokemon.name)}</span>
                </span>
              </li>
            ))}
          </ul>

          <p className="mb-0 mt-3 flex items-center gap-1.5 text-xs text-fg-secondary">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            {firstWinDone ? copy.entry.practice : formatCopy(copy.entry.reward, { cp: info.tier.baseCp })}
          </p>
        </div>
      </div>
    </section>
  );
}
