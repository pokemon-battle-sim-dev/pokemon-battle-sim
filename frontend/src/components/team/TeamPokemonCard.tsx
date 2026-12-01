// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useState } from "react";
import type { BuiltPokemon } from "../../types";
import { titleCase, typeColor } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { StatBars } from "../StatBars";

export interface TeamPokemonCardProps {
  id: string;
  pokemon: BuiltPokemon;
  dexId?: number;
  actions?: { key: string; label: string; cls?: string; onClick: () => void }[];
  defaultDetail?: boolean;
}

export function TeamPokemonCard({
  pokemon,
  actions,
  defaultDetail,
}: TeamPokemonCardProps) {
  const [showDetail, setShowDetail] = useState(!!defaultDetail);
  const displayName = pokemon.nickname
    ? `${pokemon.nickname}（${titleCase(pokemon.name)}）`
    : titleCase(pokemon.name);

  return (
    <div className="pokemon-card">
      <img
        className="thumb"
        src={getPokemonImage(pokemon.name, "thumb")}
        alt={pokemon.name}
        onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
      />
      <div className="info">
        <div style={{ fontWeight: 700 }}>
          {displayName} · Lv.{pokemon.level}
        </div>
        <div style={{ margin: "3px 0" }}>
          {pokemon.types.map((t) => (
            <span key={t} className="type-chip" style={{ background: typeColor(t) }}>
              {titleCase(t)}
            </span>
          ))}
        </div>
        <div className="muted">
          特性：{titleCase(pokemon.ability)} · 性格：{pokemon.nature}
        </div>
        <div className="muted">
          招式：{pokemon.moves.map((m) => titleCase(m.name)).join(" / ")}
        </div>
        <button
          className="muted"
          style={{ padding: 0, background: "none", border: "none", fontSize: "0.78rem" }}
          onClick={() => setShowDetail((v) => !v)}
        >
          {showDetail ? "收起详情 ▲" : "查看详情 ▼"}
        </button>

        {showDetail && (
          <div className="pokemon-detail">
            <StatBars stats={pokemon.stats} />
            <div className="muted" style={{ marginTop: 8 }}>
              招式：{" "}
              {pokemon.moves.map((m) => (
                <span key={m.name} style={{ marginRight: 8 }}>
                  {titleCase(m.name)}（{m.current_pp}/{m.pp}）
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {actions && actions.length > 0 && (
        <div className="actions">
          {actions.map((a) => (
            <button
              key={a.key}
              className={a.cls}
              onClick={a.onClick}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
