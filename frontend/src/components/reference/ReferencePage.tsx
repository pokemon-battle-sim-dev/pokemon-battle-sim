import { useTranslation } from "react-i18next";
import "../../styles/reference.css";
import {
  REFERENCE_KIND_KEYS,
  getReferencePage,
  type ReferencePageKind,
  type ReferencePageSpec,
} from "./catalog";
import { QuizPrototype } from "./QuizPrototype";

const KIND_TONE: Record<ReferencePageKind, string> = {
  readonly: "border-primary/30 bg-primary-soft text-primary",
  deferred: "border-border bg-surface text-muted",
  prototype: "border-accent bg-accent-soft text-accent",
};

const ACTION_PRIMARY =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-primary bg-primary px-4 py-2 text-sm font-semibold text-on-primary no-underline transition-colors hover:bg-primary/90 hover:text-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg";
const ACTION_SECONDARY =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-fg no-underline transition-colors hover:border-border-strong hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg";
const TAG =
  "inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-2xs font-medium text-muted";
const CARD =
  "ref-card flex flex-col gap-2 rounded-xl border border-border bg-surface-raised p-5 shadow-sm";

interface ReferencePageProps {
  /** Rail id from `RAIL_ROUTES`, or null when the hash carried no reference id. */
  pageId: string | null | undefined;
}

function ReferenceNotFound() {
  const { t } = useTranslation();
  return (
    <div
      className="reference-page mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-24 pt-8 sm:px-6 lg:px-8"
      data-testid="reference-not-found"
    >
      <header className="ref-hero relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-8 lg:p-10">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          {t("reference.notFoundKicker")}
        </p>
        <h1 className="mt-2 font-heading text-3xl text-fg">{t("reference.notFoundTitle")}</h1>
        <p className="mt-3 max-w-2xl text-sm text-fg-secondary sm:text-base">
          {t("reference.notFoundBody")}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <a href="#/" className={ACTION_PRIMARY}>
            {t("reference.backHome")}
          </a>
          <a href="#/games" className={ACTION_SECONDARY}>
            {t("reference.quiz.exploreGames")}
          </a>
        </div>
      </header>
    </div>
  );
}

function ReferencePageView({ spec }: { spec: ReferencePageSpec }) {
  const { t } = useTranslation();
  const kindLabel = t(REFERENCE_KIND_KEYS[spec.kind]);

  return (
    <div
      className="reference-page mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pt-8"
      data-page={spec.id}
      data-kind={spec.kind}
      data-testid={`reference-page-${spec.id}`}
    >
      <a
        href="#/"
        className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-muted no-underline transition-colors hover:text-fg hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span aria-hidden="true">←</span>
        {t("reference.backHome")}
      </a>

      <header className="ref-hero relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-8 lg:p-10">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            {spec.kicker}
          </p>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${KIND_TONE[spec.kind]}`}
            data-testid="reference-kind-badge"
          >
            <span aria-hidden="true" className="ref-kind-dot" />
            {kindLabel}
          </span>
        </div>
        <h1 className="mt-3 font-heading text-3xl text-fg sm:text-4xl">{spec.title}</h1>
        <p className="mt-4 max-w-2xl text-sm text-fg-secondary sm:text-base">{spec.lead}</p>
        <p
          className="mt-6 flex max-w-3xl items-start gap-3 rounded-xl border border-border bg-surface p-4 text-sm text-fg-secondary"
          role="note"
          data-testid="reference-status-note"
        >
          <span aria-hidden="true" className="mt-0.5 text-primary">
            ⓘ
          </span>
          <span>{spec.statusNote}</span>
        </p>
      </header>

      {spec.id === "quiz" ? <QuizPrototype /> : null}

      {spec.sections.map((section) => (
        <section
          key={section.id}
          className="flex flex-col gap-3"
          aria-labelledby={`ref-section-${section.id}`}
        >
          <div className="flex flex-col gap-1">
            <h2
              id={`ref-section-${section.id}`}
              className="font-heading text-xl text-fg"
            >
              {section.title}
            </h2>
            {section.note ? <p className="text-sm text-muted">{section.note}</p> : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {section.cards.map((card) => (
              <article key={card.title} className={CARD}>
                <h3 className="text-base font-semibold text-fg">{card.title}</h3>
                {card.meta ? <p className="text-xs text-muted">{card.meta}</p> : null}
                {card.body ? (
                  <p className="text-sm text-fg-secondary">{card.body}</p>
                ) : null}
                {card.tags && card.tags.length > 0 ? (
                  <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                    {card.tags.map((tag) => (
                      <span key={tag} className={TAG}>
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ))}

      {spec.board ? (
        <section className="flex flex-col gap-3" aria-labelledby="ref-board-title">
          <div className="flex flex-col gap-1">
            <h2 id="ref-board-title" className="font-heading text-xl text-fg">
              {spec.board.title}
            </h2>
            <p className="text-sm text-muted">{spec.board.note}</p>
          </div>
          <div className="flex flex-col gap-2" data-testid="reference-tier-board">
            {spec.board.rows.map((row) => (
              <div
                key={row.tier}
                className="flex items-stretch gap-3 rounded-xl border border-border bg-surface-raised p-3 shadow-sm"
              >
                <div className="flex w-11 shrink-0 items-center justify-center rounded-lg bg-primary-soft font-heading text-lg text-primary">
                  {row.tier}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {row.entries.map((entry) => (
                    <span
                      key={entry}
                      className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-fg"
                    >
                      {entry}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {spec.actions && spec.actions.length > 0 ? (
        <section
          className="flex flex-col gap-3 rounded-2xl border border-border bg-surface-raised p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"
          aria-label={t("reference.actionsLabel")}
          data-testid="reference-actions"
        >
          <h2 className="font-heading text-lg text-fg">{t("reference.actionsLabel")}</h2>
          <div className="flex flex-wrap gap-2">
            {spec.actions.map((action) => (
              <a
                key={action.to}
                href={action.to}
                className={action.primary ? ACTION_PRIMARY : ACTION_SECONDARY}
              >
                {action.label}
              </a>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Renders any reference-rail destination from the static catalog. Unknown ids
 * (a stale bookmark, a typo) get an honest not-found sheet with a way home.
 */
export function ReferencePage({ pageId }: ReferencePageProps) {
  const spec = getReferencePage(pageId);
  if (!spec) return <ReferenceNotFound />;
  return <ReferencePageView spec={spec} />;
}
