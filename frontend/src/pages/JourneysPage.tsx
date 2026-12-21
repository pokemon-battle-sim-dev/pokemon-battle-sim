import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  PokeballIcon,
  SparklesIcon,
  TrophyIcon,
} from "../components/Icons";
import {
  JOURNEY_LEVELS,
  JOURNEY_XP,
  MISSION_XP,
  localizedText,
  type JourneyLevel,
  type JourneyMission,
} from "../content/journeys";
import {
  firstOpenLevelId,
  levelProgress,
  overallProgress,
  readCompletedMissions,
  toggleMission,
  writeCompletedMissions,
  type LevelProgress,
} from "../utils/journeyProgress";
import "../styles/journeys-page.css";

/*
 * WP8 Journeys: the six-level mission ladder of the reference build
 * (`pokemonTeamBuilder-ref/src/components/journeys/JourneyList.jsx`) as a
 * local, self-reported checklist.
 *
 * - The content (6 levels / 27 missions / 6 badges) is static data in
 *   `content/journeys.ts`; the chrome copy lives under `journeysPage.*` in the
 *   i18n catalogs.
 * - The reference derives completion from account facts. Here the trainer
 *   ticks a mission and the ids are kept in localStorage
 *   (`utils/journeyProgress.ts`), so nothing leaves the browser.
 * - A level earns its badge when every mission in it is ticked; the badge
 *   list repeats the six badges at a glance.
 */

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg";

const BACK_LINK = `inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-fg-secondary no-underline transition-colors hover:text-fg ${FOCUS_RING}`;

const XP_PILL_DONE =
  "inline-flex shrink-0 items-center rounded-full border border-warning/35 bg-warning/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-warning";
const XP_PILL_PENDING =
  "inline-flex shrink-0 items-center rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-semibold tabular-nums text-muted";

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className={BACK_LINK}>
      <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
      {label}
    </a>
  );
}

function MissionRow({
  mission,
  done,
  language,
  onToggle,
}: {
  mission: JourneyMission;
  done: boolean;
  language: string | undefined;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const title = localizedText(mission.title, language);
  const hint = localizedText(mission.hint, language);

  return (
    <li
      data-testid={`journey-mission-${mission.id}`}
      data-done={done ? "true" : "false"}
      className={`flex items-start gap-3 rounded-xl p-3 transition-colors motion-reduce:transition-none ${
        done ? "bg-success/5" : "hover:bg-surface-hover"
      }`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={t(done ? "journeysPage.markUndone" : "journeysPage.markDone", { title })}
        onClick={onToggle}
        className={`journey-mission__check mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
          done
            ? "border-success bg-success text-on-primary"
            : "border-dashed border-muted/70 bg-transparent text-transparent hover:border-primary"
        }`}
      >
        <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <div className="min-w-0 flex-1">
        <p
          className={`text-sm font-semibold leading-snug sm:text-[15px] ${
            done ? "text-fg-secondary" : "text-fg"
          }`}
        >
          {title}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-fg-secondary">{hint}</p>
        {done ? (
          <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-success">
            <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {t("journeysPage.done")}
          </span>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className={done ? XP_PILL_DONE : XP_PILL_PENDING}>
          {t("journeysPage.xpReward", { xp: MISSION_XP })}
        </span>
        {mission.to && !done ? (
          <a
            href={mission.to}
            aria-label={t("journeysPage.goAria", { title })}
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-primary no-underline transition-colors hover:bg-primary-soft motion-reduce:transition-none ${FOCUS_RING}`}
          >
            {t("journeysPage.go")}
            <ArrowRightIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </div>
    </li>
  );
}

function LevelTile({
  earned,
  current,
  size,
}: {
  earned: boolean;
  current: boolean;
  size: "md" | "sm";
}) {
  const box = size === "md" ? "h-12 w-12 rounded-2xl" : "h-10 w-10 rounded-xl";
  const icon = size === "md" ? "h-6 w-6" : "h-5 w-5";
  const tone = earned
    ? "border-warning/40 bg-warning/10 text-warning"
    : current
      ? "border-primary/50 bg-primary/10 text-primary"
      : "border-dashed border-border-strong bg-surface text-muted";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center border ${box} ${tone}`}
    >
      {earned ? (
        <TrophyIcon className={icon} />
      ) : current ? (
        <SparklesIcon className={icon} />
      ) : (
        <PokeballIcon className={icon} />
      )}
    </span>
  );
}

function LevelCard({
  level,
  index,
  progress,
  current,
  open,
  language,
  onToggleOpen,
  onToggleMission,
  completed,
}: {
  level: JourneyLevel;
  index: number;
  progress: LevelProgress;
  current: boolean;
  open: boolean;
  language: string | undefined;
  onToggleOpen: () => void;
  onToggleMission: (missionId: string) => void;
  completed: readonly string[];
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const bodyId = useId();
  const doneSet = new Set(completed);
  const badgeName = localizedText(level.badge.name, language);

  return (
    <section
      data-testid={`journey-level-${level.id}`}
      aria-labelledby={headingId}
      className={`overflow-hidden rounded-2xl border bg-surface-raised shadow-sm transition-colors motion-reduce:transition-none ${
        progress.complete
          ? "border-success/40"
          : open
            ? "border-primary/40"
            : "border-border"
      }`}
    >
      <h2 id={headingId} className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggleOpen}
          className={`flex w-full items-center gap-3 p-4 text-left sm:gap-4 sm:p-5 ${FOCUS_RING}`}
        >
          <LevelTile earned={progress.complete} current={current} size="md" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-2xs font-semibold uppercase tracking-[0.18em] text-muted">
              {t("journeysPage.levelLabel", { level: index + 1 })}
              {current && !progress.complete ? (
                <span className="ml-2 normal-case tracking-normal text-primary">
                  · {t("journeysPage.startHere")}
                </span>
              ) : null}
            </span>
            <span className="font-heading text-lg leading-snug text-fg sm:text-xl">
              {localizedText(level.title, language)}
            </span>
            <span className="text-sm leading-relaxed text-fg-secondary">
              {localizedText(level.sub, language)}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span
              className={`text-sm font-semibold tabular-nums ${
                progress.complete ? "text-success" : "text-muted"
              }`}
            >
              {progress.done}/{progress.total}
            </span>
            <ChevronDownIcon
              aria-hidden="true"
              className={`h-5 w-5 text-muted transition-transform motion-reduce:transition-none ${
                open ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>
      </h2>

      {open ? (
        <div
          id={bodyId}
          className="flex flex-col gap-3 border-t border-border/70 px-4 pb-4 pt-4 sm:px-5 sm:pb-5"
        >
          <div className="flex items-center gap-3">
            <div className="flex flex-1 gap-1.5" aria-hidden="true">
              {level.missions.map((mission, missionIndex) => (
                <span
                  key={mission.id}
                  className={`h-1.5 flex-1 rounded-full ${
                    missionIndex < progress.done
                      ? progress.complete
                        ? "bg-success"
                        : "bg-primary"
                      : "bg-border"
                  }`}
                />
              ))}
            </div>
            <span className="shrink-0 text-xs font-medium text-muted">
              {t("journeysPage.missionsProgress", {
                done: progress.done,
                total: progress.total,
              })}
            </span>
          </div>

          <ul className="flex list-none flex-col gap-1 p-0">
            {level.missions.map((mission) => (
              <MissionRow
                key={mission.id}
                mission={mission}
                done={doneSet.has(mission.id)}
                language={language}
                onToggle={() => onToggleMission(mission.id)}
              />
            ))}
          </ul>

          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm">
            <span className="inline-flex min-w-0 items-center gap-2 text-fg-secondary">
              <TrophyIcon
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 ${progress.complete ? "text-warning" : "text-muted"}`}
              />
              <span className="min-w-0">
                {t("journeysPage.reward")}:{" "}
                <strong
                  className={`font-semibold ${
                    progress.complete ? "text-warning" : "text-fg"
                  }`}
                >
                  {badgeName}
                </strong>
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-2">
              {progress.complete ? (
                <span className="rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
                  {t("journeysPage.earned")}
                </span>
              ) : null}
              <span className="text-xs font-semibold tabular-nums text-muted">
                {t("journeysPage.xpReward", { xp: JOURNEY_XP })}
              </span>
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function JourneysPage() {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [completed, setCompleted] = useState<string[]>(() => readCompletedMissions());
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => {
    const firstOpen = firstOpenLevelId(JOURNEY_LEVELS, completed);
    return new Set(firstOpen ? [firstOpen] : []);
  });

  const overall = useMemo(() => overallProgress(JOURNEY_LEVELS, completed), [completed]);
  const currentId = useMemo(() => firstOpenLevelId(JOURNEY_LEVELS, completed), [completed]);
  const percent = overall.total > 0 ? Math.round((overall.done / overall.total) * 100) : 0;

  const toggleLevel = (levelId: string) => {
    setOpenIds((previous) => {
      const next = new Set(previous);
      if (next.has(levelId)) next.delete(levelId);
      else next.add(levelId);
      return next;
    });
  };

  const handleToggleMission = (missionId: string) => {
    const next = toggleMission(completed, missionId);
    setCompleted(next);
    writeCompletedMissions(next);
  };

  return (
    <div
      data-testid="journeys-page"
      className="journeys-page mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pt-8"
    >
      <BackLink href="#/" label={t("journeysPage.backHome")} />

      <header className="journey-hero relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-8 lg:p-10">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary-soft px-2.5 py-1 text-2xs font-semibold uppercase tracking-[0.18em] text-primary">
          <SparklesIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {t("journeysPage.kicker")}
        </span>
        <h1 className="mt-3 font-heading text-3xl text-fg sm:text-4xl">
          {t("journeysPage.title")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-fg-secondary sm:text-base">
          {t("journeysPage.lead")}
        </p>

        <div className="mt-4 flex max-w-3xl items-start gap-2.5 rounded-xl border border-border bg-surface/70 p-3.5 text-sm leading-relaxed text-fg-secondary">
          <PokeballIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <p>{t("journeysPage.note")}</p>
        </div>

        <div className="mt-5 flex max-w-3xl flex-col gap-2">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={overall.total}
            aria-valuenow={overall.done}
            aria-label={t("journeysPage.progressAria")}
            className="h-2 w-full overflow-hidden rounded-full bg-border"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${
                overall.complete ? "bg-success" : "bg-primary"
              }`}
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-fg-secondary">
            <span className="font-medium text-fg">
              {t("journeysPage.missionsProgress", {
                done: overall.done,
                total: overall.total,
              })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <TrophyIcon className="h-4 w-4 text-warning" aria-hidden="true" />
              {t("journeysPage.badgesEarned", {
                done: overall.badgesEarned,
                total: overall.badgesTotal,
              })}
            </span>
          </div>
          {overall.complete ? (
            <p className="text-sm font-semibold text-success">{t("journeysPage.allDone")}</p>
          ) : null}
        </div>
      </header>

      <section aria-labelledby="journey-levels-title" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="journey-levels-title" className="font-heading text-xl text-fg sm:text-2xl">
            {t("journeysPage.levelsTitle")}
          </h2>
          <p className="text-sm leading-relaxed text-fg-secondary">{t("journeysPage.levelsNote")}</p>
        </div>
        <ol className="flex list-none flex-col gap-3 p-0">
          {JOURNEY_LEVELS.map((level, index) => (
            <li key={level.id} className="min-w-0">
              <LevelCard
                level={level}
                index={index}
                progress={levelProgress(level, completed, MISSION_XP, JOURNEY_XP)}
                current={currentId === level.id}
                open={openIds.has(level.id)}
                language={language}
                onToggleOpen={() => toggleLevel(level.id)}
                onToggleMission={handleToggleMission}
                completed={completed}
              />
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="journey-badges-title" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="journey-badges-title" className="font-heading text-xl text-fg sm:text-2xl">
            {t("journeysPage.badgeSectionTitle")}
          </h2>
          <p className="text-sm leading-relaxed text-fg-secondary">
            {t("journeysPage.badgeSectionNote")}
          </p>
        </div>
        <ul className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {JOURNEY_LEVELS.map((level, index) => {
            const progress = levelProgress(level, completed, MISSION_XP, JOURNEY_XP);
            const earned = progress.complete;
            return (
              <li
                key={level.badge.id}
                data-testid={`journey-badge-${level.id}`}
                data-earned={earned ? "true" : "false"}
                className={`flex min-w-0 items-start gap-3 rounded-2xl border p-4 shadow-sm ${
                  earned ? "border-warning/35 bg-surface-raised" : "border-border bg-surface"
                }`}
              >
                <LevelTile earned={earned} current={currentId === level.id} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-heading text-base leading-snug text-fg">
                      {localizedText(level.badge.name, language)}
                    </h3>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-2xs font-semibold uppercase tracking-[0.14em] ${
                        earned
                          ? "border-success/40 bg-success/10 text-success"
                          : "border-border text-muted"
                      }`}
                    >
                      {earned ? t("journeysPage.earned") : t("journeysPage.locked")}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                    {t("journeysPage.levelLabel", { level: index + 1 })}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-fg-secondary">
                    {localizedText(level.badge.description, language)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
