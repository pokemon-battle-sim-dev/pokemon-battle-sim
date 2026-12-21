import type { ComponentType, CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRightIcon,
  BarChartIcon,
  GridIcon,
  LayersIcon,
  PokeballIcon,
  ShieldIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
  ZapIcon,
} from "../components/Icons";
import "../styles/games-hub.css";

export type GameStatus = "open" | "offline" | "preview" | "prototype" | "soon";

export interface GamesHubCard {
  id: string;
  titleKey: string;
  descriptionKey: string;
  metaKey: string;
  ctaKey: string;
  href: string;
  icon: ComponentType<{ size?: number }>;
  tone: string;
  status: GameStatus;
  featured: boolean;
}

/** Prominent cards, in the order the hub is meant to be read. */
export const FEATURED_GAME_IDS = ["tower", "champion", "daily"] as const;

export function getGamesHubCards(online: boolean): GamesHubCard[] {
  return [
    {
      id: "tower",
      titleKey: "nav.tower",
      descriptionKey: "gamesHub.games.tower.desc",
      metaKey: "gamesHub.games.tower.meta",
      ctaKey: "gamesHub.games.tower.cta",
      href: "#/tower",
      icon: LayersIcon,
      tone: "var(--color-info)",
      status: "open",
      featured: true,
    },
    {
      id: "champion",
      titleKey: "nav.champion",
      descriptionKey: "gamesHub.games.champion.desc",
      metaKey: "gamesHub.games.champion.meta",
      ctaKey: "gamesHub.games.champion.cta",
      href: "#/champion",
      icon: TrophyIcon,
      tone: "var(--color-accent)",
      status: "soon",
      featured: true,
    },
    {
      id: "daily",
      titleKey: "nav.daily",
      descriptionKey: "gamesHub.games.daily.desc",
      metaKey: "gamesHub.games.daily.meta",
      ctaKey: "gamesHub.games.daily.cta",
      href: "#/daily-challenge",
      icon: SparklesIcon,
      tone: "var(--color-primary)",
      status: "open",
      featured: true,
    },
    {
      id: "pvp",
      titleKey: "nav.pvp",
      descriptionKey: "gamesHub.games.pvp.desc",
      metaKey: "gamesHub.games.pvp.meta",
      ctaKey: "gamesHub.games.pvp.cta",
      href: "#/pvp",
      icon: ShieldIcon,
      tone: "var(--color-info)",
      status: online ? "open" : "offline",
      featured: false,
    },
    {
      id: "local",
      titleKey: "gamesHub.games.local.title",
      descriptionKey: "gamesHub.games.local.desc",
      metaKey: "gamesHub.games.local.meta",
      ctaKey: "gamesHub.games.local.cta",
      href: "#/local-battle",
      icon: SwordsIcon,
      tone: "var(--color-info)",
      status: "open",
      featured: false,
    },
    {
      id: "quiz",
      titleKey: "nav.quiz",
      descriptionKey: "gamesHub.games.quiz.desc",
      metaKey: "gamesHub.games.quiz.meta",
      ctaKey: "gamesHub.games.quiz.cta",
      href: "#/ref/quiz",
      icon: ZapIcon,
      tone: "var(--color-primary)",
      status: "prototype",
      featured: false,
    },
    {
      id: "tierlist",
      titleKey: "nav.tierlist",
      descriptionKey: "gamesHub.games.tierlist.desc",
      metaKey: "gamesHub.games.tierlist.meta",
      ctaKey: "gamesHub.games.tierlist.cta",
      href: "#/ref/tierlist",
      icon: BarChartIcon,
      tone: "var(--color-accent)",
      status: "preview",
      featured: false,
    },
    {
      id: "pokepuzzle",
      titleKey: "nav.pokepuzzle",
      descriptionKey: "gamesHub.games.pokepuzzle.desc",
      metaKey: "gamesHub.games.pokepuzzle.meta",
      ctaKey: "gamesHub.games.pokepuzzle.cta",
      href: "#/ref/pokepuzzle",
      icon: GridIcon,
      tone: "var(--color-info)",
      status: "soon",
      featured: false,
    },
    {
      id: "battlesFriends",
      titleKey: "nav.battlesFriends",
      descriptionKey: "gamesHub.games.battlesFriends.desc",
      metaKey: "gamesHub.games.battlesFriends.meta",
      ctaKey: "gamesHub.games.battlesFriends.cta",
      href: "#/ref/battles-friends",
      icon: ShieldIcon,
      tone: "var(--color-success)",
      status: "preview",
      featured: false,
    },
  ];
}

function toneStyle(card: GamesHubCard): CSSProperties {
  return { "--gh-tone": card.tone } as CSSProperties;
}

function StatusPill({ status }: { status: GameStatus }) {
  const { t } = useTranslation();
  return (
    <span className="gh-status">
      <span className="gh-status__dot" aria-hidden="true" />
      <span>{t(`gamesHub.status.${status}`)}</span>
    </span>
  );
}

function CardIcon({ card }: { card: GamesHubCard }) {
  const Icon = card.icon;
  return (
    <span className="gh-icon" aria-hidden="true">
      <Icon size={20} />
    </span>
  );
}

export function GamesHubPage({ online = true }: { online?: boolean }) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const cards = getGamesHubCards(online);
  const featured = cards.filter((card) => card.featured);
  const more = cards.filter((card) => !card.featured);
  const [hero, ...sideCards] = featured;
  const dateLabel = new Intl.DateTimeFormat(isZh ? "zh-CN" : "en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  return (
    <div className="app games-page">
      <header className="gh-head">
        <div className="gh-head__copy">
          <div className="gh-kicker">
            <PokeballIcon size={14} />
            <span>{t("gamesHub.kicker")}</span>
          </div>
          <h1 className="gh-title">{t("gamesHub.title")}</h1>
          <p className="gh-lead">{t("gamesHub.lead")}</p>
        </div>
        <div className="gh-date" aria-label={t("gamesHub.dateLabel")}>
          {dateLabel}
        </div>
      </header>

      <section className="gh-featured" aria-label={t("gamesHub.featuredLabel")}>
        <a
          className="gh-card gh-card--hero"
          href={hero.href}
          data-game-id={hero.id}
          style={toneStyle(hero)}
        >
          <div className="gh-card__top">
            <span className="gh-card__index">01</span>
            <StatusPill status={hero.status} />
          </div>
          <div className="gh-card__hero-copy">
            <CardIcon card={hero} />
            <h2>{t(hero.titleKey)}</h2>
            <p>{t(hero.descriptionKey)}</p>
            <span className="gh-card__meta">{t(hero.metaKey)}</span>
            <span className="gh-card__cta">
              <span>{t(hero.ctaKey)}</span>
              <ArrowRightIcon size={15} />
            </span>
          </div>
          <span className="gh-watermark" aria-hidden="true">
            <hero.icon size={196} />
          </span>
        </a>

        {sideCards.map((card, index) => {
          const Icon = card.icon;
          return (
            <a
              key={card.id}
              className="gh-card gh-card--side"
              href={card.href}
              data-game-id={card.id}
              style={toneStyle(card)}
            >
              <div className="gh-card__top">
                <span className="gh-card__index">{String(index + 2).padStart(2, "0")}</span>
                <StatusPill status={card.status} />
              </div>
              <div className="gh-card__side-copy">
                <div className="gh-card__side-head">
                  <span className="gh-icon" aria-hidden="true">
                    <Icon size={19} />
                  </span>
                  <h2>{t(card.titleKey)}</h2>
                </div>
                <p>{t(card.descriptionKey)}</p>
                <span className="gh-card__meta">{t(card.metaKey)}</span>
              </div>
              <span className={`gh-card__cta${card.status === "open" ? " is-primary" : ""}`}>
                <span>{t(card.ctaKey)}</span>
                <ArrowRightIcon size={15} />
              </span>
            </a>
          );
        })}
      </section>

      <section className="gh-more" aria-label={t("gamesHub.moreTitle")}>
        <div className="gh-section-head">
          <h2>{t("gamesHub.moreTitle")}</h2>
          <span>{t("gamesHub.moreCount", { count: more.length })}</span>
        </div>
        <div className="gh-grid">
          {more.map((card) => (
            <a
              key={card.id}
              className="gh-mini"
              href={card.href}
              data-game-id={card.id}
              style={toneStyle(card)}
            >
              <div className="gh-mini__top">
                <CardIcon card={card} />
                <StatusPill status={card.status} />
              </div>
              <div className="gh-mini__body">
                <h3>{t(card.titleKey)}</h3>
                <p>{t(card.descriptionKey)}</p>
                <span className="gh-card__meta">{t(card.metaKey)}</span>
              </div>
              <span className="gh-mini__cta">
                <span>{t(card.ctaKey)}</span>
                <ArrowRightIcon size={14} />
              </span>
            </a>
          ))}
        </div>
      </section>

      <footer className="gh-footer">
        <div className="gh-note">
          <h2>{t("gamesHub.noteTitle")}</h2>
          <p>{t("gamesHub.noteBody")}</p>
        </div>
        <div className="gh-prep">
          <div>
            <h2>{t("gamesHub.prepTitle")}</h2>
            <p>{t("gamesHub.prepBody")}</p>
          </div>
          <div className="gh-prep__actions">
            <a className="gh-link" href="#/team">
              <span>{t("gamesHub.prepBuilder")}</span>
              <ArrowRightIcon size={14} />
            </a>
            <a className="gh-link gh-link--quiet" href="#/types">
              <span>{t("gamesHub.prepTypes")}</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
