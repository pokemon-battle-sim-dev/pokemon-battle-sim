import { useState, type CSSProperties } from "react";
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
import { TypeIcon } from "../components/TypeIcon";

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
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [dense, setDense] = useState(false);

  if (selected) {
    return (
      <PokedexDetail
        name={selected}
        catalog={catalog}
        onBack={() => setSelected(null)}
        onBuild={onBuild}
      />
    );
  }

  const filtered = filterAndSortSpecies(catalog, query, typeFilter, sortOrder);

  return (
    <div className="app">
      <div className="topbar">
        <h1>{t("pokedex.title")}</h1>
        <div className="row">
          <button onClick={() => setDense((v) => !v)}>
            {dense ? t("pokedex.looseGrid") : t("pokedex.denseGrid")}
          </button>
          <button onClick={onBack}>{t("pokedex.backToTeam")}</button>
        </div>
      </div>

      <div className="filter-bar">
        <input
          placeholder={t("pokedex.searchPlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={typeFilter ?? ""} onChange={(e) => setTypeFilter(e.target.value || null)}>
          <option value="">{t("pokedex.allTypes")}</option>
          {ALL_TYPES.map((tp) => (
            <option key={tp} value={tp}>{typeName(tp)}</option>
          ))}
        </select>
        <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}>
          <option value="asc">{t("pokedex.asc")}</option>
          <option value="desc">{t("pokedex.desc")}</option>
        </select>
        <div className="muted" style={{ alignSelf: "center" }}>
          {t("pokedex.count", { filtered: filtered.length, total: catalog.names.length })}
        </div>
      </div>

      <div
        className="species-grid"
        style={{
          maxHeight: "none",
          gridTemplateColumns: dense
            ? "repeat(auto-fill, minmax(66px, 1fr))"
            : "repeat(auto-fill, minmax(110px, 1fr))",
        }}
      >
        {filtered.map((name) => {
          const p = catalog.pokemon[name];
          return (
            <div
              key={name}
              className="species-cell"
              style={{ "--type-accent": typeColor(p.types[0] ?? "") } as CSSProperties}
              onClick={() => setSelected(name)}
            >
              <div className="dex">#{String(p.id).padStart(3, "0")}</div>
              <img
                src={getPokemonImage(name, "thumb")}
                alt={name}
                onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
              />
              <div className="name">{titleCase(name)}</div>
              <div style={{ display: "flex", gap: 3, justifyContent: "center" }}>
                {p.types.map((tp) => (
                  <TypeIcon key={tp} type={tp} size={15} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {!filtered.length && (
        <div className="empty-state" style={{ marginTop: 14 }}>
          {t("pokedex.noMatch")}
          <button onClick={() => { setQuery(""); setTypeFilter(null); }} style={{ marginLeft: 8 }}>
            {t("pokedex.clearFilter")}
          </button>
        </div>
      )}
    </div>
  );
}
