import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import {
  titleCase,
  typeName,
  typeColor,
  ALL_TYPES,
  filterAndSortSpecies,
  type SortOrder,
} from "../utils/format";
import {
  POKEDEX_GENERATIONS,
  countActivePokedexFilters,
  filterPokedexSpecies,
  loadPokedexFavorites,
  parsePokedexGeneration,
  savePokedexFavorites,
  togglePokedexFavorite,
  type PokedexGeneration,
} from "../utils/pokedexFilters";
import { getPokemonImage } from "../utils/pokemonAssets";
import { PokedexDetail } from "../components/pokedex/PokedexDetail";
import { TypeBadge, TypeIcon } from "../components/TypeIcon";
import {
  ArrowLeftIcon,
  BookIcon,
  CloseIcon,
  DenseGridIcon,
  GridIcon,
  SearchIcon,
  SlidersIcon,
  SparklesIcon,
} from "../components/Icons";

type ExtendedSort = SortOrder | "bst";

function baseStatTotal(stats: Record<string, number> | undefined): number {
  if (!stats) return 0;
  return Object.values(stats).reduce((sum, v) => sum + Number(v || 0), 0);
}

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

export function PokedexPage({
  catalog,
  onBack,
  onBuild,
}: {
  catalog: PokedexCatalog;
  onBack: () => void;
  onBuild: (species: string) => void;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [generation, setGeneration] = useState<PokedexGeneration | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => loadPokedexFavorites());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOrder, setSortOrder] = useState<ExtendedSort>("asc");
  const [dense, setDense] = useState(false);
  const [wide, setWide] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches
  );

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1280px)");
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    savePokedexFavorites(favorites);
  }, [favorites]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const activeCount = countActivePokedexFilters({ typeFilter, generation, favoritesOnly });

  const filtered = useMemo(() => {
    const base = filterAndSortSpecies(
      catalog,
      query,
      typeFilter,
      sortOrder === "desc" ? "desc" : "asc"
    );
    const sorted =
      sortOrder === "bst"
        ? [...base].sort(
            (a, b) => baseStatTotal(catalog.pokemon[b]?.stats) - baseStatTotal(catalog.pokemon[a]?.stats)
          )
        : base;
    return filterPokedexSpecies(sorted, catalog.pokemon, {
      generation,
      favoritesOnly,
      favorites: favoriteSet,
    });
  }, [catalog, query, typeFilter, sortOrder, generation, favoritesOnly, favoriteSet]);

  const clearAllFilters = () => {
    setQuery("");
    setTypeFilter(null);
    setGeneration(null);
    setFavoritesOnly(false);
  };

  const toggleFavorite = (name: string) => {
    setFavorites((current) => togglePokedexFavorite(current, name));
  };

  if (selected && !wide) {
    return (
      <PokedexDetail
        name={selected}
        catalog={catalog}
        onBack={() => setSelected(null)}
        onBuild={onBuild}
      />
    );
  }

  const list = (
    <div className="pokedex-list-pane">
      <section className="pokedex-tracker" aria-label={t("pokedex.trackerLabel")}>
        <div className="pokedex-tracker-head">
          <div className="pokedex-tracker-title">
            <span className="pokedex-tracker-icon">
              <BookIcon size={16} />
            </span>
            <span>{t("pokedex.trackerTitle")}</span>
          </div>
          <div className="pokedex-tracker-meta">
            <span className="pokedex-tracker-count">
              {t("pokedex.count", { filtered: filtered.length, total: catalog.names.length })}
            </span>
            <span className="pokedex-tracker-fact">{t("pokedex.generationScope")}</span>
            <span className="pokedex-tracker-fact">{t("pokedex.typeScope")}</span>
          </div>
        </div>

        <div className="pokedex-toolbar">
          <div className="pokedex-search">
            <SearchIcon size={16} />
            <input
              type="search"
              aria-label={t("pokedex.searchPlaceholder")}
              placeholder={t("pokedex.searchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="pokedex-search-clear"
                onClick={() => setQuery("")}
                aria-label={t("pokedex.clearSearch")}
              >
                <CloseIcon size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`pokedex-filter-button${filtersOpen ? " is-open" : ""}${activeCount > 0 ? " has-active" : ""}`}
            aria-expanded={filtersOpen}
            aria-controls="pokedex-filter-panel"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersIcon size={15} />
            <span>{t("pokedex.filters")}</span>
            {activeCount > 0 && <span className="pokedex-filter-count">{activeCount}</span>}
          </button>

          <select
            className="pokedex-sort-select"
            aria-label={t("pokedex.sortLabel")}
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as ExtendedSort)}
          >
            <option value="asc">{t("pokedex.asc")}</option>
            <option value="desc">{t("pokedex.desc")}</option>
            <option value="bst">{t("pokedex.bstDesc")}</option>
          </select>
        </div>

        {filtersOpen && (
          <div id="pokedex-filter-panel" className="pokedex-filter-panel">
            <div className="pokedex-filter-panel-head">
              <span className="pokedex-filter-panel-title">
                <SlidersIcon size={14} />
                {t("pokedex.filterTitle")}
              </span>
              <button
                type="button"
                className="pokedex-filter-reset"
                onClick={clearAllFilters}
                disabled={activeCount === 0 && query === ""}
              >
                {t("pokedex.resetFilters")}
              </button>
            </div>

            <div className="pokedex-filter-types" role="group" aria-label={t("common.types")}>
              <button
                type="button"
                className={`pokedex-type-chip${typeFilter === null ? " is-active" : ""}`}
                aria-pressed={typeFilter === null}
                onClick={() => setTypeFilter(null)}
              >
                {t("pokedex.allTypes")}
              </button>
              {ALL_TYPES.map((tp) => (
                <button
                  key={tp}
                  type="button"
                  className={`pokedex-type-chip has-icon${typeFilter === tp ? " is-active" : ""}`}
                  style={{ "--type-accent": typeColor(tp) } as CSSProperties}
                  aria-pressed={typeFilter === tp}
                  onClick={() => setTypeFilter((current) => (current === tp ? null : tp))}
                >
                  <TypeIcon type={tp} size={14} />
                  <span>{typeName(tp)}</span>
                </button>
              ))}
            </div>

            <div className="pokedex-filter-controls">
              <label className="pokedex-filter-select">
                <span>{t("pokedex.generationLabel")}</span>
                <select
                  value={generation === null ? "" : String(generation)}
                  onChange={(e) => setGeneration(parsePokedexGeneration(e.target.value))}
                >
                  <option value="">{t("pokedex.allGenerations")}</option>
                  {POKEDEX_GENERATIONS.map((range) => (
                    <option key={range.id} value={range.id}>
                      {t("pokedex.generation", { roman: range.roman })}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className={`pokedex-favorites-toggle${favoritesOnly ? " is-active" : ""}`}
                aria-pressed={favoritesOnly}
                onClick={() => setFavoritesOnly((value) => !value)}
              >
                <StarIcon filled={favoritesOnly} size={15} />
                <span>{t("pokedex.favoritesOnly")}</span>
                <span className="pokedex-favorites-count">{favorites.length}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {filtered.length > 0 ? (
        <div className={`pokedex-grid${dense ? " is-dense" : ""}`}>
          {filtered.map((name) => {
            const p = catalog.pokemon[name];
            if (!p) return null;
            const bst = baseStatTotal(p.stats);
            const isFavorite = favoriteSet.has(name);
            const displayName = titleCase(name);
            return (
              <article
                key={name}
                className={`pokedex-card${dense ? " is-dense" : ""}${selected === name ? " is-selected" : ""}`}
                style={{ "--type-accent": typeColor(p.types[0] ?? "normal") } as CSSProperties}
              >
                <button
                  type="button"
                  className="pokedex-card__main"
                  aria-pressed={selected === name}
                  aria-label={displayName}
                  onClick={() => setSelected(name)}
                >
                  <span className="pokedex-card__top">
                    <span className="pokedex-card__dex">#{String(p.id).padStart(4, "0")}</span>
                    {!dense && <span className="pokedex-card__bst">BST {bst}</span>}
                  </span>
                  <span className="pokedex-card__art">
                    <img
                      src={getPokemonImage(name, dense ? "thumb" : "full")}
                      alt={name}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        const img = e.target as HTMLImageElement;
                        if (!dense && !img.dataset.fallback) {
                          img.dataset.fallback = "1";
                          img.src = getPokemonImage(name, "thumb");
                        } else {
                          img.style.visibility = "hidden";
                        }
                      }}
                    />
                  </span>
                  <span className="pokedex-card__name">{displayName}</span>
                  <span className="pokedex-card__types">
                    {p.types.map((tp) =>
                      dense ? (
                        <TypeIcon key={tp} type={tp} size={15} />
                      ) : (
                        <TypeBadge key={tp} type={tp} size={13} />
                      )
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  className={`pokedex-card__fav${isFavorite ? " is-active" : ""}`}
                  aria-pressed={isFavorite}
                  aria-label={t(isFavorite ? "pokedex.favoriteRemove" : "pokedex.favoriteAdd", {
                    name: displayName,
                  })}
                  title={t(isFavorite ? "pokedex.favoriteRemove" : "pokedex.favoriteAdd", {
                    name: displayName,
                  })}
                  onClick={() => toggleFavorite(name)}
                >
                  <StarIcon filled={isFavorite} size={dense ? 13 : 16} />
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="pokedex-empty">
          <span className="pokedex-empty__icon">
            <SearchIcon size={22} />
          </span>
          <strong>{t("pokedex.noMatch")}</strong>
          <button type="button" className="pokedex-empty__button" onClick={clearAllFilters}>
            {t("pokedex.clearFilter")}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="app pokedex-page pokedex-v2">
      <header className="pokedex-hero">
        <div className="pokedex-hero-copy">
          <div className="pokedex-kicker">
            <SparklesIcon size={13} />
            <span>{t("pokedex.kicker")}</span>
          </div>
          <h1>{t("pokedex.title")}</h1>
          <p>{t("pokedex.subtitle")}</p>
        </div>
        <div className="pokedex-hero-actions">
          <div className="pokedex-view-switch" role="group" aria-label={t("pokedex.layoutLabel")}>
            <button
              type="button"
              className={!dense ? "is-active" : ""}
              aria-pressed={!dense}
              onClick={() => setDense(false)}
            >
              <GridIcon size={15} />
              <span>{t("pokedex.looseGrid")}</span>
            </button>
            <button
              type="button"
              className={dense ? "is-active" : ""}
              aria-pressed={dense}
              onClick={() => setDense(true)}
            >
              <DenseGridIcon size={15} />
              <span>{t("pokedex.denseGrid")}</span>
            </button>
          </div>
          <button type="button" className="pokedex-back" onClick={onBack}>
            <ArrowLeftIcon size={15} />
            <span>{t("pokedex.backToTeam")}</span>
          </button>
        </div>
      </header>

      {wide ? (
        <div className="pokedex-split">
          {list}
          <aside className="pokedex-detail-pane" aria-label={t("pokedex.detailPane")}>
            {selected ? (
              <>
                <div className="pokedex-detail-pane-head">
                  <span>{t("pokedex.detailPane")}</span>
                  <button
                    type="button"
                    className="pokedex-detail-close"
                    onClick={() => setSelected(null)}
                    aria-label={t("pokedex.closeDetail")}
                  >
                    <CloseIcon size={15} />
                  </button>
                </div>
                <PokedexDetail
                  key={selected}
                  name={selected}
                  catalog={catalog}
                  onBack={() => setSelected(null)}
                  onBuild={onBuild}
                  embedded
                />
              </>
            ) : (
              <div className="pokedex-detail-empty">
                <span className="pokedex-detail-empty-mark">
                  <SearchIcon size={20} />
                </span>
                <strong>{t("pokedex.detailPaneEmptyTitle")}</strong>
                <p>{t("pokedex.detailPaneEmptyBody")}</p>
              </div>
            )}
          </aside>
        </div>
      ) : (
        list
      )}
    </div>
  );
}
