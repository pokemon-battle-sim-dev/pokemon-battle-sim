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
import { getPokemonImage } from "../utils/pokemonAssets";
import { PokedexDetail } from "../components/pokedex/PokedexDetail";
import { TypeBadge, TypeIcon } from "../components/TypeIcon";
import { ArrowLeftIcon, CloseIcon, DenseGridIcon, GridIcon, SearchIcon } from "../components/Icons";

type ExtendedSort = SortOrder | "bst";

function baseStatTotal(stats: Record<string, number> | undefined): number {
  if (!stats) return 0;
  return Object.values(stats).reduce((sum, v) => sum + Number(v || 0), 0);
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

  const filtered = useMemo(() => {
    const base = filterAndSortSpecies(
      catalog,
      query,
      typeFilter,
      sortOrder === "desc" ? "desc" : "asc"
    );
    if (sortOrder === "bst") {
      return [...base].sort(
        (a, b) => baseStatTotal(catalog.pokemon[b]?.stats) - baseStatTotal(catalog.pokemon[a]?.stats)
      );
    }
    return base;
  }, [catalog, query, typeFilter, sortOrder]);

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
      <div className="filter-bar">
        <div className="search-input-wrap">
          <SearchIcon size={15} />
          <input
            placeholder={t("pokedex.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as ExtendedSort)}
        >
          <option value="asc">{t("pokedex.asc")}</option>
          <option value="desc">{t("pokedex.desc")}</option>
          <option value="bst">{t("pokedex.bstDesc")}</option>
        </select>
        <div className="count">
          {t("pokedex.count", { filtered: filtered.length, total: catalog.names.length })}
        </div>
      </div>

      <div className="type-filter-pills" role="group" aria-label={t("common.types")}>
        <button
          type="button"
          className={`type-filter-pill${typeFilter === null ? " active" : ""}`}
          onClick={() => setTypeFilter(null)}
        >
          {t("pokedex.allTypes")}
        </button>
        {ALL_TYPES.map((tp) => (
          <button
            key={tp}
            type="button"
            className={`type-filter-pill${typeFilter === tp ? " active" : ""}`}
            onClick={() => setTypeFilter((cur) => (cur === tp ? null : tp))}
          >
            <TypeIcon type={tp} size={15} />
            <span>{typeName(tp)}</span>
          </button>
        ))}
      </div>

      <div className={`species-grid${dense ? " dense" : ""}`}>
        {filtered.map((name) => {
          const p = catalog.pokemon[name];
          const bst = baseStatTotal(p.stats);
          return (
            <div
              key={name}
              className={`species-cell${selected === name ? " is-selected" : ""}`}
              style={{ "--type-accent": typeColor(p.types[0] ?? "normal") } as CSSProperties}
              onClick={() => setSelected(name)}
              role="button"
              tabIndex={0}
              aria-pressed={selected === name}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelected(name);
                }
              }}
            >
              <div className="species-cell-top">
                <span className="dex">#{String(p.id).padStart(3, "0")}</span>
                {!dense && <span className="bst-tag">BST {bst}</span>}
              </div>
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
              <div className="name">{titleCase(name)}</div>
              <div className="species-types-row">
                {p.types.map((tp) =>
                  dense ? (
                    <TypeIcon key={tp} type={tp} size={15} />
                  ) : (
                    <TypeBadge key={tp} type={tp} size={14} />
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>

      {!filtered.length && (
        <div className="empty-state" style={{ marginTop: 16 }}>
          {t("pokedex.noMatch")}
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            onClick={() => {
              setQuery("");
              setTypeFilter(null);
            }}
            style={{ marginLeft: 10, padding: "6px 12px" }}
          >
            {t("pokedex.clearFilter")}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="app pokedex-page">
      <div className="page-heading">
        <div>
          <div className="nav-kicker">{t("pokedex.kicker")}</div>
          <h1>{t("pokedex.title")}</h1>
        </div>
        <div className="heading-actions">
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            onClick={() => setDense((v) => !v)}
          >
            {dense ? <GridIcon size={15} /> : <DenseGridIcon size={15} />}
            <span>{dense ? t("pokedex.looseGrid") : t("pokedex.denseGrid")}</span>
          </button>
          <button type="button" className="nav-btn nav-btn-quiet" onClick={onBack}>
            <ArrowLeftIcon size={15} />
            <span>{t("pokedex.backToTeam")}</span>
          </button>
        </div>
      </div>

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
