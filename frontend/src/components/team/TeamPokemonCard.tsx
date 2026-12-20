import { useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon } from "../../types";
import type { IndividualRating } from "../../utils/teamRating";
import { statName, titleCase, typeColor, typeName } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { ChevronDownIcon, ChevronUpIcon, CopyIcon, PencilIcon, PlusIcon, TrashIcon } from "../Icons";

export interface TeamPokemonCardAction {
  key: string;
  label: string;
  cls?: string;
  disabled?: boolean;
  onClick: () => void;
}

export interface TeamPokemonCardProps {
  id: string;
  pokemon: BuiltPokemon;
  slotIndex?: number;
  individualRating?: IndividualRating;
  actions?: TeamPokemonCardAction[];
  defaultDetail?: boolean;
}

/**
 * Tactical Pokémon roster card: type-tinted radial wash, high-res artwork,
 * lead/slot indicator, individual rating badge (IV-sensitive), type badges,
 * 2x2 move chips with type dots, and collapsible stat breakdown.
 */
export function TeamPokemonCard({
  pokemon,
  slotIndex,
  individualRating,
  actions,
  defaultDetail,
}: TeamPokemonCardProps) {
  const { t } = useTranslation();
  const [showDetail, setShowDetail] = useState(!!defaultDetail);
  const displayName = pokemon.nickname
    ? `${pokemon.nickname} (${titleCase(pokemon.name)})`
    : titleCase(pokemon.name);
  const accent = typeColor(pokemon.types[0] ?? "normal");

  const renderActionIcon = (key: string) => {
    if (key === "add") return <PlusIcon size={14} />;
    if (key === "copy") return <CopyIcon size={13} />;
    if (key === "save") {
      return (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
          <polyline points="17 21 17 13 7 13 7 21" />
          <polyline points="7 3 7 8 15 8" />
        </svg>
      );
    }
    if (key === "edit") return <PencilIcon size={13} />;
    return <TrashIcon size={13} />;
  };

  return (
    <div
      className="mon-card"
      style={{ "--mon-accent": accent } as CSSProperties}
    >
      {actions && actions.length > 0 && (
        <div className="card-tools">
          {actions.map((a) => (
            <button
              key={a.key}
              type="button"
              className={`tiny-icon${a.key === "add" ? " add-btn" : a.cls === "danger" ? " danger-btn" : ""}`}
              title={a.label}
              aria-label={a.label}
              disabled={a.disabled}
              onClick={a.onClick}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              {renderActionIcon(a.key)}
            </button>
          ))}
        </div>
      )}

      {/* Artwork on top, centered */}
      <div className="mon-art">
        <img
          src={getPokemonImage(pokemon.name, "full")}
          alt={pokemon.name}
          onError={(e) => {
            const img = e.target as HTMLImageElement;
            if (!img.dataset.fallback) {
              img.dataset.fallback = "1";
              img.src = getPokemonImage(pokemon.name, "thumb");
            } else {
              img.style.visibility = "hidden";
            }
          }}
        />
      </div>

      {/* Name → ability → nature → level, stacked under the artwork */}
      <span className="mon-name" title={displayName}>{displayName}</span>
      <div className="mon-submeta">
        <b>{titleCase(pokemon.ability)}</b>
      </div>
      <div className="mon-submeta">{pokemon.nature}</div>
      <div
        className="mon-slot-row"
        style={{ paddingRight: actions?.length ? actions.length * 30 + 4 : 0 }}
      >
        {slotIndex != null && (
          <span className={`slot-pill${slotIndex === 0 ? " lead" : ""}`}>
            {slotIndex === 0 ? t("team.lead") : t("team.slot", { num: slotIndex + 1 })}
          </span>
        )}
        <span className="slot-pill">Lv.{pokemon.level}</span>
        {individualRating && (
          <span
            className={`mon-rating-pill tier-${individualRating.tier.toLowerCase()}`}
            title={`Base/Stats ${individualRating.statScore} · IV Δ ${individualRating.ivBonus >= 0 ? "+" : ""}${individualRating.ivBonus} · Moves ${individualRating.moveScore} · Type ${individualRating.typeScore}`}
          >
            {individualRating.tier} · {individualRating.score}
          </span>
        )}
      </div>

      <div className="type-row">
        {pokemon.types.map((tp) => (
          <span key={tp} className={`nav-type ${tp}`}>
            {typeName(tp)}
          </span>
        ))}
      </div>

      <div className="mon-moves-grid">
        {pokemon.moves.slice(0, 4).map((m) => (
          <div key={m.name} className="mon-move-pill" title={titleCase(m.name)}>
            <span
              className="mon-move-dot"
              style={{ background: typeColor(m.move_type) }}
              aria-hidden="true"
            />
            <span>{titleCase(m.name)}</span>
          </div>
        ))}
      </div>

      {showDetail && (
        <div className="mon-stats-mini">
          <span>{statName("hp")}: <b>{pokemon.max_hp}</b></span>
          <span>{statName("attack")}: <b>{pokemon.stats.attack}</b></span>
          <span>{statName("defense")}: <b>{pokemon.stats.defense}</b></span>
          <span>{statName("sp_attack")}: <b>{pokemon.stats.sp_attack}</b></span>
          <span>{statName("sp_defense")}: <b>{pokemon.stats.sp_defense}</b></span>
          <span>{statName("speed")}: <b>{pokemon.stats.speed}</b></span>
        </div>
      )}

      <button
        type="button"
        className="mon-detail-toggle"
        onClick={() => setShowDetail((v) => !v)}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        {showDetail ? <ChevronUpIcon size={14} /> : <ChevronDownIcon size={14} />}
        <span>{showDetail ? t("team.collapseDetails") : t("team.viewDetails")}</span>
      </button>
    </div>
  );
}
