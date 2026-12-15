import { useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon } from "../../types";
import { titleCase, typeColor, typeName } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";

export interface TeamPokemonCardProps {
  id: string;
  pokemon: BuiltPokemon;
  dexId?: number;
  actions?: { key: string; label: string; cls?: string; onClick: () => void }[];
  defaultDetail?: boolean;
}

/**
 * A Pokémon card in the unified-preview "mon-card" design: sprite panel on the
 * left, name + level + type badges + ability/moves meta on the right, with tiny
 * edit/remove tool icons. Stats detail is collapsible.
 */
export function TeamPokemonCard({
  pokemon,
  actions,
  defaultDetail,
}: TeamPokemonCardProps) {
  const { t } = useTranslation();
  const [showDetail, setShowDetail] = useState(!!defaultDetail);
  const displayName = pokemon.nickname
    ? `${pokemon.nickname}（${titleCase(pokemon.name)}）`
    : titleCase(pokemon.name);
  const accent = typeColor(pokemon.types[0] ?? "");

  return (
    <div
      className="mon-card"
      style={{ "--mon-accent": accent } as CSSProperties}
    >
      <div className="mon-art">
        <img
          src={getPokemonImage(pokemon.name, "thumb")}
          alt={pokemon.name}
          onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
        />
      </div>

      {actions && actions.length > 0 && (
        <div className="card-tools">
          {actions.map((a, i) => (
            <button
              key={a.key}
              className="tiny-icon"
              title={a.label}
              aria-label={a.label}
              onClick={a.onClick}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              {a.key === "edit" ? "✎" : a.key === "remove" ? "×" : i === 0 ? "✎" : "···"}
            </button>
          ))}
        </div>
      )}

      <div className="mon-head">
        <span className="mon-name">{displayName}</span>
        <span className="level">Lv.{pokemon.level}</span>
      </div>

      <div className="type-row">
        {pokemon.types.map((tp) => (
          <span key={tp} className={`nav-type ${tp}`}>{typeName(tp)}</span>
        ))}
      </div>

      <div className="mon-meta">
        <b>{titleCase(pokemon.ability)}</b> · {pokemon.nature}
        <br />
        {pokemon.moves.slice(0, 3).map((m) => titleCase(m.name)).join(" / ")}
        {pokemon.moves.length > 3 ? "…" : ""}
      </div>

      {showDetail && (
        <div className="mon-meta" style={{ marginTop: 6 }}>
          {pokemon.moves.map((m) => `${titleCase(m.name)} ${m.current_pp}/${m.pp}`).join(" · ")}
        </div>
      )}

      {/* toggle detail via the card itself if no explicit actions overlap */}
      <button
        className="mon-meta"
        style={{ display: "block", background: "none", border: "none", padding: 0, cursor: "pointer", marginTop: 4, color: "#eac45f" }}
        onClick={() => setShowDetail((v) => !v)}
      >
        {showDetail ? t("team.collapseDetails") : t("team.viewDetails")}
      </button>
    </div>
  );
}
