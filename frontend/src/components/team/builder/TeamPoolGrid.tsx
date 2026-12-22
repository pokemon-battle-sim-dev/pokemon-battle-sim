import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../../../types";
import { loadPoolGroups } from "../../../data/pokemonPool";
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
  const { t, i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [poolSource, setPoolSource] = useState<"all" | string>("all");
  const [poolGroups] = useState(() => loadPoolGroups());
  const [favorites, setFavorites] = useState<string[]>(() => loadPokedexFavorites());
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const atCapacity = teamLength >= MAX_TEAM_SIZE;

  useEffect(() => {
    savePokedexFavorites(favorites);
  }, [favorites]);

  const activePoolSet = useMemo(() => {
    if (poolSource === "all") return null;
    if (poolSource === "my-all") {
      return new Set(poolGroups.flatMap((g) => g.species));
    }
    const found = poolGroups.find((g) => g.id === poolSource);
    return found ? new Set(found.species) : null;
  }, [poolSource, poolGroups]);

  const shown = useMemo(() => {
    const base = filterAndSortSpecies(
      catalog,
      query,
      typeFilter === "all" ? null : typeFilter,
      "asc",
    );
    const afterDex = filterPokedexSpecies(base, catalog.pokemon, {
      generation: null,
      favoritesOnly,
      favorites: favoriteSet,
    });
    return activePoolSet ? afterDex.filter((sp) => activePoolSet.has(sp)) : afterDex;
  }, [catalog, query, typeFilter, favoritesOnly, favoriteSet, activePoolSet]);

  const hasActiveFilter =
    query.trim().length > 0 || typeFilter !== "all" || favoritesOnly || poolSource !== "all";
  const clearFilters = () => {
    setQuery("");
    setTypeFilter("all");
    setFavoritesOnly(false);
    setPoolSource("all");
  };

  return (
    <section className="tb-pool" aria-label={t("builderUi.pool.customize")}>
      <div className="tb-pool-toolbar">
        <label className="tb-pool-search">
          <span className="sr-only">{t("pokedex.searchPlaceholder")}</span>
          <SearchIcon size={15} aria-hidden="true" className="tb-pool-search__icon" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("pokedex.searchPlaceholder")}
            aria-label={t("pokedex.searchPlaceholder")}
            autoComplete="off"
            className="tb-pool-search__input"
          />
        </label>
        <label className="tb-pool-types">
          <span className="sr-only">{t("builderUi.pool.types")}</span>
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            aria-label={t("builderUi.pool.types")}
            className="tb-select"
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

      <div className="tb-pool-filters">
        <select
          aria-label={isZh ? "宝可梦池来源" : "Pool source"}
          value={poolSource}
          onChange={(e) => setPoolSource(e.target.value)}
          className="tb-select"
          style={{ maxWidth: 180 }}
        >
          <option value="all">{isZh ? "全部图鉴 (1025)" : "All Dex (1025)"}</option>
          <option value="my-all">{isZh ? "我的宝可梦池（全部）" : "My Pool (All)"}</option>
          {poolGroups.map((g) => (
            <option key={g.id} value={g.id}>
              {isZh ? `池: ${g.name}` : `Pool: ${g.name}`} ({g.species.length})
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-pressed={favoritesOnly}
          onClick={() => setFavoritesOnly((value) => !value)}
          className="tb-pool-toggle"
        >
          <StarIcon filled={favoritesOnly} size={14} />
          {t("builderUi.pool.favorites")}
        </button>
        {hasActiveFilter && (
          <button type="button" onClick={clearFilters} className="tb-pool-clear">
            {t("builderUi.pool.clearFilters")}
          </button>
        )}
        <span className="tb-pool-count" aria-live="polite">
          {t("builderUi.pool.count", { filtered: shown.length, total: catalog.names.length })}
        </span>
      </div>

      {atCapacity && (
        <p role="status" className="tb-pool-full">
          <span aria-hidden="true">
            <StarIcon size={13} />
          </span>
          {t("team.teamFull", { max: MAX_TEAM_SIZE })}
        </p>
      )}

      {shown.length === 0 ? (
        <div className="tb-pool-empty">
          <span className="tb-pool-empty__icon" aria-hidden="true">
            <SearchIcon size={19} />
          </span>
          <p>{t("builderUi.pool.empty")}</p>
          {hasActiveFilter && (
            <button type="button" onClick={clearFilters} className="tb-btn tb-btn--ghost">
              {t("builderUi.pool.clearFilters")}
            </button>
          )}
        </div>
      ) : (
        <div className="tb-pool-grid" role="list">
          {shown.map((name) => {
            const profile = catalog.pokemon[name];
            if (!profile) return null;
            const displayName = titleCase(name);
            const isFavorite = favoriteSet.has(name);
            return (
              <article key={name} role="listitem" className="tb-pool-tile">
                <div className="tb-pool-tile__top">
                  <span className="tb-pool-dex">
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
                    className="tb-pool-star"
                  >
                    <StarIcon filled={isFavorite} size={15} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenBuilder(name)}
                  aria-label={t("builderUi.pool.customizeAria", { name: displayName })}
                  title={t("builderUi.pool.customize")}
                  className="tb-pool-main"
                >
                  <span className="tb-pool-art">
                    <img
                      src={getPokemonImage(name, "thumb")}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      onError={(event) => {
                        (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
                      }}
                    />
                  </span>
                  <span className="tb-pool-name">{displayName}</span>
                  <span className="tb-pool-types">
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
                  className="tb-pool-add"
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
