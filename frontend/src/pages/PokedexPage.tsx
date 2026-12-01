// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useState } from "react";
import type { PokedexCatalog } from "../types";
import {
  titleCase,
  typeColor,
  ALL_TYPES,
  filterAndSortSpecies,
  type SortOrder,
} from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { PokedexDetail } from "../components/pokedex/PokedexDetail";

export function PokedexPage({
  catalog,
  onBack,
  onBuild,
}: {
  catalog: PokedexCatalog;
  onBack: () => void;
  onBuild: (species: string) => void;
}) {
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
        <h1>📖 宝可梦图鉴</h1>
        <div className="row">
          <button onClick={() => setDense((v) => !v)}>{dense ? "宽松网格" : "紧凑网格"}</button>
          <button onClick={onBack}>← 返回队伍设置</button>
        </div>
      </div>

      <div className="filter-bar">
        <input
          placeholder="搜索名称或编号…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={typeFilter ?? ""} onChange={(e) => setTypeFilter(e.target.value || null)}>
          <option value="">全部属性</option>
          {ALL_TYPES.map((t) => (
            <option key={t} value={t}>{titleCase(t)}</option>
          ))}
        </select>
        <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}>
          <option value="asc">编号升序</option>
          <option value="desc">编号降序</option>
        </select>
        <div className="muted" style={{ alignSelf: "center" }}>
          共 {filtered.length} / {catalog.names.length} 只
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
            <div key={name} className="species-cell" onClick={() => setSelected(name)}>
              <div className="dex">#{String(p.id).padStart(3, "0")}</div>
              <img
                src={getPokemonImage(name, "thumb")}
                alt={name}
                onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
              />
              <div className="name">{titleCase(name)}</div>
              <div>
                {p.types.map((t) => (
                  <span key={t} className="type-chip" style={{ background: typeColor(t), fontSize: "0.58rem", padding: "1px 6px" }}>
                    {titleCase(t)}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {!filtered.length && (
        <div className="empty-state" style={{ marginTop: 14 }}>
          没有找到匹配的宝可梦，试试其他关键词或属性。
          <button onClick={() => { setQuery(""); setTypeFilter(null); }} style={{ marginLeft: 8 }}>
            清空筛选
          </button>
        </div>
      )}
    </div>
  );
}
