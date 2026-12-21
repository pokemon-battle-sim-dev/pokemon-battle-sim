// WP12 Gyms & Trainers — the reference's route + stage, rebuilt as one page:
// the eight Kanto gym leaders and the Pokémon League as cards, each showing
// who leads it, the team they field, what to bring, the CP at stake and the
// badge it awards. Applying opens a short dialog that records the application
// on this device; the badge case and "beaten" ticks are device-local too.
// Nothing here starts a battle — the page says so, honestly, in its note.

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  ArrowLeftIcon,
  CheckIcon,
  CloseIcon,
  PokeballIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
} from "../components/Icons";
import {
  KANTO_GAME,
  KANTO_GYMS,
  KANTO_LEAGUE,
  KANTO_LEADERS,
  gymTier,
  type GymLeader,
} from "../data/gyms";
import { clearToasts, toast } from "../store/toast";
import type { PokedexCatalog } from "../types";
import {
  applyToGym,
  countersForType,
  cpRewardFor,
  difficultyForAceLevel,
  nextGym,
  readGymProgress,
  teamCounters,
  toggleBeaten,
  withdrawApplication,
  writeGymProgress,
  type GymCounter,
  type GymDifficulty,
  type GymProgress,
} from "../utils/gymGuide";
import { getPokemonSprite } from "../utils/pokemonAssets";
import { typeColor } from "../utils/typeColors";
import "../styles/gyms-page.css";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg";

const PRIMARY_BTN = `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-primary bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary/90 hover:text-on-primary ${FOCUS_RING}`;

const SECONDARY_BTN = `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-fg transition-colors hover:border-border-strong hover:bg-surface-hover ${FOCUS_RING}`;

const DIFFICULTY_DOT: Record<GymDifficulty, string> = {
  easy: "bg-success",
  medium: "bg-info",
  hard: "bg-warning",
  expert: "bg-danger",
};

/** Types that hit this leader's team super effectively; falls back to their speciality. */
function guideRows(
  leader: GymLeader,
  catalog: PokedexCatalog | null
): { rows: GymCounter[]; resolved: boolean } {
  const memberTypes = leader.team.map((member) => catalog?.pokemon[member.species]?.types ?? []);
  const rows = teamCounters(memberTypes, 4);
  if (rows.length > 0) return { rows, resolved: true };
  const fallback = countersForType(leader.type)
    .slice(0, 3)
    .map((type) => ({ type, hits: 0, quad: 0, resisted: 0, of: 0 }));
  return { rows: fallback, resolved: false };
}

function eyebrowFor(leader: GymLeader, t: TFunction): string {
  const tier = gymTier(leader);
  if (tier === "champion") return t("gymsPage.champion");
  if (tier === "elite") return t("gymsPage.eliteFour");
  return t("gymsPage.gymLabel", { order: leader.order });
}

function placeFor(leader: GymLeader): string {
  return gymTier(leader) === "gym" ? `${leader.gym} · ${leader.city}` : leader.city;
}

function TypePill({ type }: { type: string }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-2 py-0.5 text-2xs font-semibold text-fg">
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full"
        style={{ background: typeColor(type) }}
      />
      {t(`type.${type}`, { defaultValue: type })}
    </span>
  );
}

function DifficultyChip({ difficulty }: { difficulty: GymDifficulty }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-2 py-0.5 text-2xs font-semibold text-fg">
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DIFFICULTY_DOT[difficulty]}`} />
      {t(`gymsPage.difficulty.${difficulty}`)}
    </span>
  );
}

function CounterChip({ row }: { row: GymCounter }) {
  const { t } = useTranslation();
  return (
    <li className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2 py-0.5 text-2xs font-semibold text-fg">
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full"
        style={{ background: typeColor(row.type) }}
      />
      {t(`type.${row.type}`, { defaultValue: row.type })}
      {row.of > 0 ? (
        <span className="font-medium tabular-nums text-muted">
          {t("gymsPage.bringCount", { hits: row.hits, of: row.of })}
        </span>
      ) : null}
    </li>
  );
}

interface GymCardProps {
  leader: GymLeader;
  catalog: PokedexCatalog | null;
  beaten: boolean;
  applied: boolean;
  onOpen: (leader: GymLeader) => void;
}

function GymCard({ leader, catalog, beaten, applied, onOpen }: GymCardProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const difficulty = difficultyForAceLevel(leader.aceLevel);
  const cp = cpRewardFor(difficulty);
  const guide = guideRows(leader, catalog);
  const eyebrow = eyebrowFor(leader, t);

  return (
    <article
      data-testid={`gym-card-${leader.id}`}
      data-beaten={beaten ? "true" : "false"}
      data-applied={applied ? "true" : "false"}
      aria-labelledby={titleId}
      className="relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface-raised shadow-sm transition-colors hover:border-border-strong"
    >
      <span
        aria-hidden="true"
        className="h-1 w-full shrink-0"
        style={{ background: typeColor(leader.type) }}
      />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-semibold uppercase tracking-[0.18em] text-muted">
            {eyebrow}
          </span>
          <DifficultyChip difficulty={difficulty} />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 id={titleId} className="font-heading text-lg leading-tight text-fg">
              {leader.name}
            </h3>
            <TypePill type={leader.type} />
            {beaten ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success/10 px-1.5 py-0.5 text-2xs font-semibold text-fg">
                <CheckIcon className="h-3 w-3 text-success" aria-hidden="true" />
                {t("gymsPage.beaten")}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-muted">{placeFor(leader)}</p>
          {leader.badge ? (
            <p className="inline-flex items-center gap-1 text-2xs font-medium text-muted">
              <TrophyIcon className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
              {leader.badge}
            </p>
          ) : null}
        </div>

        <ul
          aria-label={t("gymsPage.teamLabel")}
          className="m-0 flex list-none flex-wrap items-end gap-x-2.5 gap-y-1 p-0"
        >
          {leader.team.map((member, index) => (
            <li key={`${member.species}-${index}`} className="flex flex-col items-center">
              <img
                src={getPokemonSprite(member.species)}
                alt={t("gymsPage.memberAlt", { name: member.name, level: member.level })}
                width={48}
                height={48}
                loading="lazy"
                className="h-12 w-12 object-contain [image-rendering:pixelated]"
              />
              <span className="-mt-0.5 text-2xs font-semibold tabular-nums text-muted">
                Lv {member.level}
              </span>
            </li>
          ))}
        </ul>

        {guide.rows.length > 0 ? (
          <div className="mt-auto flex flex-col gap-1.5 border-t border-border/70 pt-3">
            <span className="text-2xs font-semibold uppercase tracking-[0.16em] text-muted">
              {t("gymsPage.whatToBring")}
            </span>
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {guide.rows.map((row) => (
                <CounterChip key={row.type} row={row} />
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-heading text-sm text-fg">{t("gymsPage.reward", { cp })}</span>
          <button
            type="button"
            onClick={() => onOpen(leader)}
            aria-haspopup="dialog"
            aria-label={
              applied
                ? t("gymsPage.viewAppliedAria", { name: leader.name })
                : t("gymsPage.applyAria", { name: leader.name })
            }
            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold text-fg transition-colors ${FOCUS_RING} ${
              applied
                ? "border-success/50 bg-success/10 hover:bg-success/15"
                : "border-border bg-surface hover:border-border-strong hover:bg-surface-hover"
            }`}
          >
            {applied ? (
              <CheckIcon className="h-4 w-4 text-success" aria-hidden="true" />
            ) : (
              <SwordsIcon className="h-4 w-4" aria-hidden="true" />
            )}
            {applied ? t("gymsPage.applied") : t("gymsPage.apply")}
          </button>
        </div>
      </div>
    </article>
  );
}

interface GymDialogProps {
  leader: GymLeader;
  catalog: PokedexCatalog | null;
  appliedAt: string | null;
  beaten: boolean;
  onClose: () => void;
  onApply: () => void;
  onWithdraw: () => void;
  onToggleBeaten: () => void;
}

function GymDialog({
  leader,
  catalog,
  appliedAt,
  beaten,
  onClose,
  onApply,
  onWithdraw,
  onToggleBeaten,
}: GymDialogProps) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = panelRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || current === root)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
      previouslyFocused?.focus({ preventScroll: true });
    };
  }, []);

  const difficulty = difficultyForAceLevel(leader.aceLevel);
  const cp = cpRewardFor(difficulty);
  const guide = guideRows(leader, catalog);
  const eyebrow = eyebrowFor(leader, t);

  const facts = [
    { label: t("gymsPage.difficultyLabel"), value: t(`gymsPage.difficulty.${difficulty}`) },
    { label: t("gymsPage.aceLevelLabel"), value: t("gymsPage.aceLevel", { level: leader.aceLevel }) },
    leader.badge
      ? { label: t("gymsPage.badgeLabel"), value: leader.badge }
      : { label: t("gymsPage.placeLabel"), value: leader.city },
    { label: t("gymsPage.rewardLabel"), value: t("gymsPage.reward", { cp }) },
  ];

  let sentDate = "";
  if (appliedAt) {
    const parsed = new Date(appliedAt);
    if (!Number.isNaN(parsed.getTime())) {
      sentDate = parsed.toLocaleDateString(i18n.language === "zh" ? "zh-CN" : "en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    }
  }

  return (
    <div
      data-testid="gym-dialog-scrim"
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-bg/80 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="gym-dialog"
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-border bg-surface shadow-xl focus-visible:!shadow-xl !outline-none sm:rounded-3xl"
      >
        <span
          aria-hidden="true"
          className="h-1 w-full shrink-0"
          style={{ background: typeColor(leader.type) }}
        />

        <div className="flex items-start justify-between gap-3 px-5 pt-4 sm:px-6">
          <div className="min-w-0">
            <p className="text-2xs font-semibold uppercase tracking-[0.18em] text-muted">
              {eyebrow} · {t("gymsPage.applyKicker")}
            </p>
            <h2
              id={titleId}
              className="mt-1 font-heading text-xl leading-tight text-fg sm:text-2xl"
            >
              {t("gymsPage.dialogTitle", { name: leader.name })}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-secondary">
              <span>{placeFor(leader)}</span>
              <TypePill type={leader.type} />
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("gymsPage.close")}
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-fg transition-colors hover:border-border-strong hover:bg-surface-hover ${FOCUS_RING}`}
          >
            <CloseIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4 sm:px-6">
          {appliedAt ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-success/40 bg-success/10 p-3 text-sm text-fg"
            >
              <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <div className="min-w-0">
                <p className="m-0 font-semibold text-fg">{t("gymsPage.sentTitle")}</p>
                <p className="m-0 mt-0.5 text-fg">
                  {sentDate
                    ? t("gymsPage.sentOn", { date: sentDate })
                    : t("gymsPage.sentRecorded")}
                </p>
              </div>
            </div>
          ) : null}

          <dl className="m-0 grid grid-cols-2 gap-2">
            {facts.map((fact) => (
              <div
                key={fact.label}
                className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-surface-raised px-3 py-2"
              >
                <dt className="text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
                  {fact.label}
                </dt>
                <dd className="m-0 truncate font-heading text-sm text-fg" title={fact.value}>
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>

          <section className="flex flex-col gap-2">
            <h3 className="m-0 font-heading text-sm text-fg">
              {t("gymsPage.teamTitle", { name: leader.name, count: leader.team.length })}
            </h3>
            <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 sm:grid-cols-2">
              {leader.team.map((member, index) => (
                <li
                  key={`${member.species}-${index}`}
                  className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface-raised px-2 py-1"
                >
                  <img
                    src={getPokemonSprite(member.species)}
                    alt=""
                    width={36}
                    height={36}
                    className="h-9 w-9 shrink-0 object-contain [image-rendering:pixelated]"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">
                    {member.name}
                  </span>
                  <span className="shrink-0 text-2xs font-semibold tabular-nums text-muted">
                    Lv {member.level}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {guide.rows.length > 0 ? (
            <section className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="m-0 font-heading text-sm text-fg">{t("gymsPage.whatToBring")}</h3>
                <span className="text-2xs text-muted">{t("gymsPage.whatToBringHint")}</span>
              </div>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {guide.rows.map((row) => (
                  <CounterChip key={row.type} row={row} />
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 border-t border-border px-5 py-4 sm:px-6">
          <button
            type="button"
            aria-pressed={beaten}
            onClick={onToggleBeaten}
            className={`inline-flex min-h-[44px] w-fit items-center gap-2 rounded-md px-1 text-sm font-medium text-fg ${FOCUS_RING}`}
          >
            <span
              aria-hidden="true"
              className={`inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
                beaten ? "border-success bg-success text-bg" : "border-border-strong bg-surface"
              }`}
            >
              {beaten ? <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            </span>
            {t("gymsPage.beatenToggle", { name: leader.name })}
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {appliedAt ? (
              <>
                <button type="button" onClick={onWithdraw} className={SECONDARY_BTN}>
                  {t("gymsPage.withdraw")}
                </button>
                <button type="button" onClick={onClose} className={PRIMARY_BTN}>
                  {t("gymsPage.close")}
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={onClose} className={SECONDARY_BTN}>
                  {t("gymsPage.cancel")}
                </button>
                <button type="button" onClick={onApply} className={PRIMARY_BTN}>
                  <SwordsIcon className="h-4 w-4" aria-hidden="true" />
                  {t("gymsPage.sendChallenge")}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function GymsPage({ catalog }: { catalog: PokedexCatalog | null }) {
  const { t } = useTranslation();
  const [progress, setProgress] = useState<GymProgress>(() => readGymProgress());
  const [activeId, setActiveId] = useState<string | null>(null);
  const pendingToasts = useRef<Array<Parameters<typeof toast>[0]>>([]);

  const commit = (next: GymProgress) => {
    setProgress(next);
    writeGymProgress(next);
  };

  const next = nextGym(KANTO_GYMS, progress.beaten);
  const earnedBadges = KANTO_GYMS.filter((gym) => progress.beaten.includes(gym.order)).length;
  const active = activeId
    ? KANTO_LEADERS.find((leader) => leader.id === activeId) ?? null
    : null;

  // On phones the toast stack sits at the bottom of the screen, right on top of the
  // bottom-sheet dialog. Hold confirmations until the sheet closes so the toast
  // never covers the dialog's fields or actions.
  const notify = (options: Parameters<typeof toast>[0]) => {
    const compact =
      typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches;
    if (compact) pendingToasts.current.push(options);
    else toast(options);
  };

  const handleClose = () => {
    setActiveId(null);
    if (pendingToasts.current.length === 0) return;
    const queued = pendingToasts.current;
    pendingToasts.current = [];
    window.setTimeout(() => {
      queued.forEach((options) => toast(options));
    }, 300);
  };

  const handleApply = (leader: GymLeader) => {
    commit(applyToGym(progress, leader.id, new Date().toISOString()));
    notify({
      kind: "success",
      title: t("gymsPage.toastAppliedTitle", { name: leader.name }),
      description: t("gymsPage.toastAppliedDesc"),
    });
  };

  const handleWithdraw = (leader: GymLeader) => {
    commit(withdrawApplication(progress, leader.id));
    notify({
      kind: "info",
      title: t("gymsPage.toastWithdrawnTitle", { name: leader.name }),
      description: t("gymsPage.toastWithdrawnDesc"),
    });
  };

  const handleToggleBeaten = (leader: GymLeader) => {
    const nextProgress = toggleBeaten(progress, leader.order);
    commit(nextProgress);
    const isBeaten = nextProgress.beaten.includes(leader.order);
    if (isBeaten) {
      const earned = KANTO_GYMS.filter((gym) => nextProgress.beaten.includes(gym.order)).length;
      notify({
        kind: "success",
        title: leader.badge
          ? t("gymsPage.toastBadgeTitle", { badge: leader.badge })
          : t("gymsPage.toastBeatenTitle", { name: leader.name }),
        description: leader.badge
          ? t("gymsPage.toastBadgeDesc", { earned, total: KANTO_GYMS.length })
          : t("gymsPage.toastBeatenDesc"),
      });
    } else {
      notify({
        kind: "info",
        title: t("gymsPage.toastUnbeatenTitle", { name: leader.name }),
        description: t("gymsPage.toastUnbeatenDesc"),
      });
    }
  };

  const cardFor = (leader: GymLeader) => (
    <GymCard
      key={leader.id}
      leader={leader}
      catalog={catalog}
      beaten={progress.beaten.includes(leader.order)}
      applied={Boolean(progress.applied[leader.id])}
      onOpen={(picked) => {
        // A toast left over from a previous action would sit on top of the phone's
        // bottom sheet, so clear it before the sheet opens (see the notify comment).
        if (
          typeof window !== "undefined" &&
          window.matchMedia("(max-width: 639px)").matches
        ) {
          clearToasts();
        }
        setActiveId(picked.id);
      }}
    />
  );

  return (
    <div
      data-testid="gyms-page"
      className="gyms-page mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pt-8"
    >
      <a
        href="#/"
        className={`inline-flex min-h-[44px] w-fit items-center gap-1.5 py-2 text-sm font-semibold text-muted no-underline transition-colors hover:text-fg hover:no-underline ${FOCUS_RING}`}
      >
        <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
        {t("gymsPage.backHome")}
      </a>

      <header className="gym-hero relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-8 lg:p-10">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary-soft px-2.5 py-1 text-2xs font-semibold uppercase tracking-[0.18em] text-fg">
          <SparklesIcon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          {t("gymsPage.kicker")}
        </span>
        <h1 className="mt-3 font-heading text-3xl text-fg sm:text-4xl">{t("gymsPage.title")}</h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-fg-secondary sm:text-base">
          {t("gymsPage.lead")}
        </p>

        <div className="mt-4 flex max-w-3xl items-start gap-2.5 rounded-xl border border-border bg-surface/70 p-3.5 text-sm leading-relaxed text-fg-secondary">
          <PokeballIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <p className="m-0">{t("gymsPage.note")}</p>
        </div>

        <div className="mt-5 flex max-w-3xl flex-col gap-3 rounded-2xl border border-border bg-surface/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-fg">
              <TrophyIcon className="h-4 w-4 text-warning" aria-hidden="true" />
              {t("gymsPage.badgesEarned", { earned: earnedBadges, total: KANTO_GYMS.length })}
            </span>
            <span className="text-sm text-fg-secondary">
              {next
                ? t("gymsPage.nextUp", { name: next.name, gym: next.gym })
                : t("gymsPage.allBadges")}
            </span>
          </div>
          <ol
            aria-hidden="true"
            className="m-0 flex list-none flex-wrap items-center gap-2 p-0"
          >
            {KANTO_GYMS.map((gym) => {
              const earned = progress.beaten.includes(gym.order);
              return (
                <li
                  key={gym.id}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border text-2xs font-semibold tabular-nums ${
                    earned
                      ? "border-success/50 bg-success/15 text-success"
                      : "border-border bg-surface text-muted"
                  }`}
                >
                  {earned ? <CheckIcon className="h-4 w-4" aria-hidden="true" /> : gym.order}
                </li>
              );
            })}
          </ol>
        </div>
      </header>

      <section aria-labelledby="gyms-title" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="gyms-title" className="font-heading text-xl text-fg sm:text-2xl">
            {t("gymsPage.gymsTitle")}
          </h2>
          <p className="m-0 text-sm leading-relaxed text-fg-secondary">
            {t("gymsPage.gymsNote")}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {KANTO_GYMS.map(cardFor)}
        </div>
      </section>

      <section aria-labelledby="league-title" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="league-title" className="font-heading text-xl text-fg sm:text-2xl">
            {t("gymsPage.leagueTitle")}
          </h2>
          <p className="m-0 text-sm leading-relaxed text-fg-secondary">
            {t("gymsPage.leagueNote")}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {KANTO_LEAGUE.map(cardFor)}
        </div>
      </section>

      <p className="m-0 text-2xs text-muted">
        {t("gymsPage.sourceNote", { source: KANTO_GAME.source })}
      </p>

      {active ? (
        <GymDialog
          key={active.id}
          leader={active}
          catalog={catalog}
          appliedAt={progress.applied[active.id] ?? null}
          beaten={progress.beaten.includes(active.order)}
          onClose={handleClose}
          onApply={() => handleApply(active)}
          onWithdraw={() => handleWithdraw(active)}
          onToggleBeaten={() => handleToggleBeaten(active)}
        />
      ) : null}
    </div>
  );
}
