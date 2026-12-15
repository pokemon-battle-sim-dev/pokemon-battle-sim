import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog, PokemonProfile } from "../../types";
import { titleCase, typeName, moveClassName, typeMatchups, ALL_TYPES } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { StatBars } from "../StatBars";
import { TypeBadge } from "../TypeIcon";

export function PokedexDetail({
  name,
  catalog,
  onBack,
  onBuild,
}: {
  name: string;
  catalog: PokedexCatalog;
  onBack: () => void;
  onBuild: (species: string) => void;
}) {
  const { t } = useTranslation();
  const profile: PokemonProfile = catalog.pokemon[name];
  const [moveQuery, setMoveQuery] = useState("");
  const [moveType, setMoveType] = useState<string | null>(null);
  const [moveClass, setMoveClass] = useState<string | null>(null);

  const matchups = useMemo(
    () => typeMatchups(profile.types, catalog.type_chart),
    [profile.types, catalog.type_chart]
  );

  const moves = useMemo(() => {
    return (profile.move_names ?? [])
      .map((mn) => ({ name: mn, move: catalog.moves[mn] }))
      .filter(({ move }) => move)
      .filter(({ name: mn, move }) => {
        const q = moveQuery.trim().toLowerCase();
        if (q && !mn.includes(q)) return false;
        if (moveType && move.move_type !== moveType) return false;
        if (moveClass && move.damage_class !== moveClass) return false;
        return true;
      });
  }, [profile.move_names, catalog.moves, moveQuery, moveType, moveClass]);

  const heightM = (profile.height ?? 0) / 10;
  const weightKg = (profile.weight ?? 0) / 10;

  return (
    <div className="app">
      <button onClick={onBack}>{t("pokedex.backToDex")}</button>

      <div className="card" style={{ marginTop: 12 }}>
        <div className="detail-head">
          <img
            className="big"
            src={getPokemonImage(profile.name, "full")}
            alt={profile.name}
            onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
          />
          <div style={{ flex: 1 }}>
            <div className="muted" style={{ fontWeight: 800 }}>
              #{String(profile.id).padStart(3, "0")}
            </div>
            <h1 style={{ fontSize: "1.9rem", margin: "2px 0 6px" }}>{titleCase(profile.name)}</h1>
            <div>
              {profile.types.map((tp) => (
                <TypeBadge key={tp} type={tp} />
              ))}
            </div>
            <div className="muted" style={{ marginTop: 10 }}>
              {t("pokedex.heightWeight", {
                height: heightM.toFixed(1),
                weight: weightKg.toFixed(1),
                exp: profile.base_experience ?? "—",
              })}
            </div>
            <div className="muted">
              {t("common.ability")}：{profile.abilities.map(titleCase).join(" / ")}
              {profile.hidden_abilities.length > 0 && (
                <> · {t("common.hiddenAbility")}：{profile.hidden_abilities.map(titleCase).join(" / ")}</>
              )}
            </div>
            <button className="primary" style={{ marginTop: 14 }} onClick={() => onBuild(profile.name)}>
              {t("pokedex.buildThis")}
            </button>
          </div>
        </div>
      </div>

      <div className="two-col" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>{t("pokedex.baseStats")}</h3>
          <StatBars stats={profile.stats} />
        </div>
        <div className="card">
          <h3>{t("pokedex.typeMatchups")}</h3>
          <div className="muted">{t("pokedex.weakTo")}</div>
          <div className="matchup-group">
            {matchups.weak.map((tp) => (
              <TypeBadge key={tp} type={tp} />
            ))}
            {!matchups.weak.length && <span className="muted">{t("common.none")}</span>}
          </div>
          <div className="muted">{t("pokedex.resistantTo")}</div>
          <div className="matchup-group">
            {matchups.resistant.map((tp) => (
              <TypeBadge key={tp} type={tp} />
            ))}
            {!matchups.resistant.length && <span className="muted">{t("common.none")}</span>}
          </div>
          <div className="muted">{t("pokedex.immuneTo")}</div>
          <div className="matchup-group">
            {matchups.immune.map((tp) => (
              <TypeBadge key={tp} type={tp} />
            ))}
            {!matchups.immune.length && <span className="muted">{t("common.none")}</span>}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>{t("pokedex.learnableMoves", { count: moves.length })}</h3>
        <div className="filter-bar">
          <input
            placeholder={t("pokedex.searchMoves")}
            value={moveQuery}
            onChange={(e) => setMoveQuery(e.target.value)}
          />
          <select value={moveType ?? ""} onChange={(e) => setMoveType(e.target.value || null)}>
            <option value="">{t("pokedex.allTypes")}</option>
            {ALL_TYPES.map((tp) => (
              <option key={tp} value={tp}>{typeName(tp)}</option>
            ))}
          </select>
          <select value={moveClass ?? ""} onChange={(e) => setMoveClass(e.target.value || null)}>
            <option value="">{t("pokedex.allClasses")}</option>
            <option value="physical">{moveClassName("physical")}</option>
            <option value="special">{moveClassName("special")}</option>
            <option value="status">{moveClassName("status")}</option>
          </select>
        </div>
        <table className="move-table">
          <thead>
            <tr>
              <th>{t("pokedex.move")}</th>
              <th>{t("pokedex.type")}</th>
              <th>{t("pokedex.class")}</th>
              <th>{t("pokedex.power")}</th>
              <th>{t("pokedex.accuracy")}</th>
              <th>{t("pokedex.pp")}</th>
            </tr>
          </thead>
          <tbody>
            {moves.map(({ name: mn, move }) => (
              <tr key={mn}>
                <td style={{ fontWeight: 700 }}>{titleCase(mn)}</td>
                <td>
                  <TypeBadge type={move.move_type} />
                </td>
                <td>{moveClassName(move.damage_class)}</td>
                <td>{move.power || "—"}</td>
                <td>{move.accuracy}%</td>
                <td>{move.pp}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!moves.length && <div className="empty-state">{t("pokedex.noMoves")}</div>}
      </div>
    </div>
  );
}
