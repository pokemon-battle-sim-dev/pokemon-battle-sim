import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeftIcon, ArrowRightIcon, BookIcon, ClockIcon } from "../components/Icons";
import {
  GUIDES,
  getGuide,
  guideForLanguage,
  guideSectionId,
  type GuideEntry,
  type GuideSection,
  type GuideSlug,
} from "../content/guides";
import "../styles/guides.css";

/*
 * WP7 Guides: an index of the four long-form guides and a reader for each.
 * The article text is data (`content/guides.ts`); this file only draws it.
 * Every in-app link is a hash route (`#/team`, `#/guides/<slug>`), so the
 * page never keeps reading anchors in the URL.
 */

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg";

/*
 * T106 F3: `--color-primary-text` is the light violet chosen to pass AA as text
 * on the dark palettes; on the light palettes that same violet is only 3.1:1 on
 * white. `--guide-accent` (styles/guides.css) is this page's text-safe accent:
 * the dark-palette text token by default, each theme's own primary otherwise.
 */
const ACCENT_TEXT = "text-[color:var(--guide-accent)]";

const BACK_LINK =
  `inline-flex min-h-[44px] w-fit items-center gap-1.5 text-sm font-semibold text-fg-secondary no-underline transition-colors hover:text-fg ${FOCUS_RING}`;

const CHIP_LINK =
  `inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold ${ACCENT_TEXT} no-underline transition-colors hover:border-primary/50 hover:bg-primary-soft hover:text-[color:var(--guide-accent)] ${FOCUS_RING}`;

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className={BACK_LINK}>
      <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
      {label}
    </a>
  );
}

function Hero({
  kicker,
  title,
  lede,
  children,
}: {
  kicker: string;
  title: string;
  lede: string;
  children?: ReactNode;
}) {
  return (
    <header className="guide-hero relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-8 lg:p-10">
      <span className={`inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary-soft px-2.5 py-1 text-2xs font-semibold uppercase tracking-[0.18em] ${ACCENT_TEXT}`}>
        <BookIcon className="h-3.5 w-3.5" aria-hidden="true" />
        {kicker}
      </span>
      <h1 className="mt-3 font-heading text-3xl text-fg sm:text-4xl">{title}</h1>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-fg-secondary sm:text-base">{lede}</p>
      {children}
    </header>
  );
}

function Meta({ updated, updatedLabel, minutesLabel }: { updated: string; updatedLabel: string; minutesLabel: string }) {
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
      <span className="inline-flex items-center gap-1.5">
        <ClockIcon className="h-4 w-4" aria-hidden="true" />
        {minutesLabel}
      </span>
      <time dateTime={updated}>{updatedLabel}</time>
    </p>
  );
}

function GuideIndex() {
  const { t, i18n } = useTranslation();
  return (
    <div data-testid="guides-index" className="guides-page mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pt-8">
      <BackLink href="#/" label={t("guides.backHome")} />
      <Hero kicker={t("guides.kicker")} title={t("guides.title")} lede={t("guides.lead")} />
      <ul className="grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2">
        {GUIDES.map((entry, index) => {
          const article = guideForLanguage(entry, i18n.language);
          return (
            <li key={entry.slug} className="flex min-w-0">
              <a
                href={`#/guides/${entry.slug}`}
                data-testid={`guide-card-${entry.slug}`}
                className={`guide-card flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border border-border bg-surface-raised p-5 text-fg no-underline shadow-sm ${FOCUS_RING}`}
              >
                <div className="flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                  <span className="tabular-nums">{String(index + 1).padStart(2, "0")}</span>
                  <span className="inline-flex items-center gap-1.5 normal-case tracking-normal">
                    <ClockIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("guides.minRead", { minutes: article.readingMinutes })}
                  </span>
                </div>
                <h2 className="font-heading text-xl leading-snug text-fg sm:text-2xl">{article.title}</h2>
                <p className="text-sm leading-relaxed text-fg-secondary">{article.description}</p>
                <span className={`mt-auto inline-flex items-center gap-1.5 pt-1 text-sm font-semibold ${ACCENT_TEXT}`}>
                  {t("guides.read")}
                  <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SectionCard({ slug, index, section }: { slug: GuideSlug; index: number; section: GuideSection }) {
  const id = guideSectionId(slug, index);
  return (
    <section
      id={id}
      className="scroll-mt-24 rounded-2xl border border-border bg-surface-raised p-5 shadow-sm sm:p-6"
    >
      <h2 className="font-heading text-lg leading-snug text-fg sm:text-xl">{section.heading}</h2>
      {section.paragraphs && section.paragraphs.length > 0 ? (
        <div className="mt-3 flex flex-col gap-3">
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph.slice(0, 48)} className="text-sm leading-relaxed text-fg-secondary sm:text-[15px]">
              {paragraph}
            </p>
          ))}
        </div>
      ) : null}
      {section.steps && section.steps.length > 0 ? (
      <ol className="mt-3 flex list-decimal flex-col gap-2.5 pl-5 text-sm leading-relaxed text-fg-secondary marker:font-semibold marker:text-[color:var(--guide-accent)] sm:text-[15px]">
          {section.steps.map((step) => (
            <li key={step.slice(0, 48)} className="pl-1">
              {step}
            </li>
          ))}
        </ol>
      ) : null}
      {section.links && section.links.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {section.links.map((link) => (
            <a key={link.href} href={link.href} className={CHIP_LINK}>
              {link.label}
              <ArrowRightIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function GuideArticleView({ entry }: { entry: GuideEntry }) {
  const { t, i18n } = useTranslation();
  const article = guideForLanguage(entry, i18n.language);
  const others = GUIDES.filter((item) => item.slug !== entry.slug);

  const jumpTo = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return (
    <div data-testid="guides-article" className="guides-page mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pt-8">
      <BackLink href="#/guides" label={t("guides.backToGuides")} />
      <Hero kicker={t("guides.kicker")} title={article.title} lede={article.lede}>
        <Meta
          updated={entry.updated}
          minutesLabel={t("guides.minRead", { minutes: article.readingMinutes })}
          updatedLabel={t("guides.updated", { date: entry.updated })}
        />
      </Hero>

      {/* T106 F1: no `items-start` here — the aside must stretch to the full row
          height so its sticky table of contents has somewhere to travel. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <article className="flex min-w-0 flex-col gap-4">
          {article.sections.map((section, index) => (
            <SectionCard key={section.heading} slug={entry.slug} index={index} section={section} />
          ))}

          <section aria-labelledby={`guide-${entry.slug}-faq`} className="mt-2 flex flex-col gap-3">
            <h2 id={`guide-${entry.slug}-faq`} className="scroll-mt-24 font-heading text-xl text-fg sm:text-2xl">
              {t("guides.faqTitle")}
            </h2>
            <dl className="flex flex-col gap-3">
              {article.faq.map((item) => (
                <div key={item.q} className="rounded-2xl border border-border bg-surface-raised p-5 shadow-sm">
                  <dt className="font-heading text-base font-semibold text-fg">{item.q}</dt>
                  <dd className="mt-2 text-sm leading-relaxed text-fg-secondary sm:text-[15px]">{item.a}</dd>
                </div>
              ))}
            </dl>
          </section>

          <nav aria-label={t("guides.moreGuides")} className="mt-2 flex flex-col gap-3">
            <h2 className="font-heading text-xl text-fg sm:text-2xl">{t("guides.moreGuides")}</h2>
            <ul className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
              {others.map((other) => {
                const otherArticle = guideForLanguage(other, i18n.language);
                return (
                  <li key={other.slug} className="flex min-w-0">
                    <a
                      href={`#/guides/${other.slug}`}
                      className={`guide-card flex min-w-0 flex-1 items-center justify-between gap-3 rounded-xl border border-border bg-surface-raised p-4 text-sm font-semibold text-fg no-underline shadow-sm ${FOCUS_RING}`}
                    >
                      <span className="min-w-0">{otherArticle.title}</span>
                      <ArrowRightIcon className={`h-4 w-4 shrink-0 ${ACCENT_TEXT}`} aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        </article>

        <aside className="hidden lg:block">
          <nav
            aria-label={t("guides.onThisPage")}
            className="sticky top-24 flex max-h-[calc(100vh-7rem)] flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-surface-raised p-4 shadow-sm"
          >
            <h2 className="text-2xs font-semibold uppercase tracking-[0.18em] text-muted">{t("guides.onThisPage")}</h2>
            <ol className="flex list-none flex-col gap-1 p-0">
              {article.sections.map((section, index) => (
                <li key={section.heading}>
                  <button
                    type="button"
                    onClick={() => jumpTo(guideSectionId(entry.slug, index))}
                    className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg ${FOCUS_RING}`}
                  >
                    <span className="tabular-nums text-muted">{String(index + 1).padStart(2, "0")}</span>
                    <span className="min-w-0">{section.heading}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </aside>
      </div>
    </div>
  );
}

function GuideNotFound() {
  const { t } = useTranslation();
  return (
    <div data-testid="guides-not-found" className="guides-page mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pt-8">
      <BackLink href="#/guides" label={t("guides.backToGuides")} />
      <Hero kicker={t("guides.kicker")} title={t("guides.notFoundTitle")} lede={t("guides.notFoundBody")}>
        <div className="mt-5 flex flex-wrap gap-2">
          <a href="#/guides" className={CHIP_LINK}>
            {t("guides.backToGuides")}
            <ArrowRightIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <a href="#/" className={CHIP_LINK}>
            {t("guides.backHome")}
          </a>
        </div>
      </Hero>
    </div>
  );
}

/**
 * `slug` comes from the hash route (`#/guides` → null, `#/guides/<slug>` → slug).
 * The page re-renders on hashchange because App owns the route state.
 */
export function GuidesPage({ slug = null }: { slug?: string | null }) {
  // T106 F2: guide → guide navigation (e.g. via "More guides") keeps this view
  // mounted, so the shell scroller would hold the previous article's offset.
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".app-shell__content");
    if (scroller) scroller.scrollTop = 0;
    else window.scrollTo(0, 0);
  }, [slug]);

  const entry = getGuide(slug);
  if (!entry) {
    return slug ? <GuideNotFound /> : <GuideIndex />;
  }
  return <GuideArticleView entry={entry} />;
}
