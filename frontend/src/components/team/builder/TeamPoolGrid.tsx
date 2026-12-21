import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../../../types";
import { MAX_TEAM_SIZE } from "../../../store/teamBuilder";
import { filterAndSortSpecies, titleCase, typeName } from "../../../utils/format";
import { ALL_TYPES } from "../../../utils/format";
import { getPokemonImage } from "../../../utils/pokemonAssets";
import {
  filterPokedexSpecies,
  loadPokedexFavorites,
  savePokedexFavorites,
  togglePokedexFavorite,
} from "../../../utils/pokedexFilters";
import { PlusIcon, SearchIcon } from "../../Icons";
import { TypeIcon } from "../../TypeIcon";

function StarIcon({ filled, size = 16 }: { filled?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2.8l2.82 5.72 6.31.92-4.57 4.45 1.08 6.29L12 17.2l-5.64 2.98 1.08-6.29L2.87 9.44l6.31-.92L12 2.8z" />
    </svg>
  );
}

/**
 * Always-visible species pool. Search, type filter and the favorites list come
 * from the same helpers/storage that power the Pokedex.
 */
export function TeamPoolGrid({
  catalog,
  teamLength,
  onAddRecommended,
  onOpenBuilder,
}: {
  catalog: PokedexCatalog;
  teamLength: number;
  onAddRecommended: (species: string) => void;
  onOpenBuilder: (species: string) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => loadPokedexFavorites());
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const atCapacity = teamLength >= MAX_TEAM_SIZE;

  useEffect(() => {
    savePokedexFavorites(favorites);
  }, [favorites]);

  const shown = useMemo(() => {
    const base = filterAndSortSpecies(
      catalog,
      query,
      typeFilter === "all" ? null : typeFilter,
      "asc",
    );
    return filterPokedexSpecies(base, catalog.pokemon, {
      generation: null,
      favoritesOnly,
      favorites: favoriteSet,
    });
  }, [catalog, query, typeFilter, favoritesOnly, favoriteSet]);

  const hasActiveFilter = query.trim().length > 0 || typeFilter !== "all" || favoritesOnly;
  const clearFilters = () => {
    setQuery("");
    setTypeFilter("all");
    setFavoritesOnly(false);
  };

  return (
    <section
      className="tb-pool rounded-3xl border border-border bg-surface-raised p-3 shadow-lg sm:p-4"
      aria-label={t("builderUi.pool.customize")}
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t("pokedex.searchPlaceholder")}</span>
            <SearchIcon
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-secondary"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("pokedex.searchPlaceholder")}
              aria-label={t("pokedex.searchPlaceholder")}
              autoComplete="off"
              className="h-10 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm text-fg outline-none transition placeholder:text-muted focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
            />
          </label>
          <label className="flex shrink-0 items-center gap-2">
            <span className="sr-only">{t("builderUi.pool.types")}</span>
            <select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              aria-label={t("builderUi.pool.types")}
              className="h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm font-medium text-fg outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20 sm:w-auto sm:min-w-[8.5rem]"
            >
              <option value="all">{t("builderUi.pool.allTypes")}</option>
              {ALL_TYPES.map((type) => (
                <option key={type} value={type}>
                  {typeName(type)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly((value) => !value)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              favoritesOnly
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-border bg-surface text-fg-secondary hover:bg-surface-hover hover:text-fg"
            }`}
          >
            <StarIcon filled={favoritesOnly} size={14} />
            {t("builderUi.pool.favorites")}
          </button>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-10 items-center rounded-full border-0 bg-transparent px-2.5 text-xs font-semibold text-primary-text underline-offset-2 hover:underline"
            >
              {t("builderUi.pool.clearFilters")}
            </button>
          )}
          <span
            className="ml-auto text-[11px] font-medium tabular-nums text-fg-secondary sm:text-xs"
            aria-live="polite"
          >
            {t("builderUi.pool.count", { filtered: shown.length, total: catalog.names.length })}
          </span>
        </div>
      </div>

      {atCapacity && (
        <p
          role="status"
          className="mt-3 flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-fg-secondary"
        >
          <span className="shrink-0 text-accent" aria-hidden="true">
            <StarIcon size={13} />
          </span>
          {t("team.teamFull", { max: MAX_TEAM_SIZE })}
        </p>
      )}

      {shown.length === 0 ? (
        <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-4 py-10 text-center">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface-hover text-fg-secondary">
            <SearchIcon size={19} />
          </span>
          <p className="text-sm font-medium text-fg-secondary">{t("builderUi.pool.empty")}</p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-10 items-center rounded-full border border-border bg-surface-raised px-4 text-xs font-semibold text-fg transition-colors hover:bg-surface-hover"
            >
              {t("builderUi.pool.clearFilters")}
            </button>
          )}
        </div>
      ) : (
        <div
          className="tb-pool-scroll mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:max-h-[calc(100vh-17rem)] lg:overflow-y-auto lg:pr-1 xl:grid-cols-5 xl:gap-2.5"
          role="list"
        >
          {shown.map((name) => {
            const profile = catalog.pokemon[name];
            if (!profile) return null;
            const displayName = titleCase(name);
            const isFavorite = favoriteSet.has(name);
            return (
              <article
                key={name}
                role="listitem"
                className="tb-pool-tile group/tile relative flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-2 transition-colors hover:border-primary/50 hover:bg-surface-hover"
              >
                <div className="flex items-start justify-between gap-1">
                  <span className="pl-1 pt-1 text-[10px] font-semibold tabular-nums text-muted">
                    #{String(profile.id).padStart(3, "0")}
                  </span>
                  <button
                    type="button"
                    aria-pressed={isFavorite}
                    aria-label={t(isFavorite ? "pokedex.favoriteRemove" : "pokedex.favoriteAdd", {
                      name: displayName,
                    })}
                    title={t(isFavorite ? "pokedex.favoriteRemove" : "pokedex.favoriteAdd", {
                      name: displayName,
                    })}
                    onClick={() => setFavorites((list) => togglePokedexFavorite(list, name))}
                    className={`-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 transition-colors hover:bg-surface-raised lg:h-8 lg:w-8 ${
                      isFavorite ? "text-accent" : "text-fg-secondary hover:text-fg"
                    }`}
                  >
                    <StarIcon filled={isFavorite} size={15} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenBuilder(name)}
                  aria-label={t("builderUi.pool.customizeAria", { name: displayName })}
                  title={t("builderUi.pool.customize")}
                  className="-mt-2 flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-xl border-0 bg-transparent p-0 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="flex h-[4.25rem] w-full items-center justify-center sm:h-[4.75rem]">
                    <img
                      src={getPokemonImage(name, "thumb")}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-[4.25rem] w-[4.25rem] object-contain transition-transform duration-150 group-hover/tile:scale-[1.04] sm:h-[4.75rem] sm:w-[4.75rem]"
                      onError={(event) => {
                        (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
                      }}
                    />
                  </span>
                  <span className="max-w-full truncate text-xs font-bold leading-tight text-fg">
                    {displayName}
                  </span>
                  <span className="flex flex-wrap items-center justify-center gap-1">
                    {profile.types.map((type) => (
                      <TypeIcon key={type} type={type} size={15} />
                    ))}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={atCapacity}
                  aria-label={t("builderUi.pool.quickAddAria", { name: displayName })}
                  title={
                    atCapacity
                      ? t("team.teamFull", { max: MAX_TEAM_SIZE })
                      : t("builderUi.pool.quickAddAria", { name: displayName })
                  }
                  onClick={() => onAddRecommended(name)}
                  className="mt-2 inline-flex h-10 w-full items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-primary/30 bg-primary-soft px-1 text-[10px] font-semibold text-primary-text transition-colors hover:bg-primary hover:text-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-hover disabled:text-muted sm:px-1.5 sm:text-[11px] lg:h-8 lg:text-xs"
                >
                  <PlusIcon size={13} />
                  <span>{t("builderUi.pool.quickAdd")}</span>
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
