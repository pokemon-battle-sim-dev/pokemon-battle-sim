import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { titleCase, typeColor, typeName } from "../../utils/format";
import { StatusChips } from "../StatusChips";
import { StatStages } from "./StatStages";
import type { TeamMemberInfo } from "../../types";

/**
 * The fighter HUD card (unified-preview "fighter-hud"): trainer mark, name,
 * level, type badges, ability, HP bar, status chips and stat stages. Rendered
 * as an overlay inside the arena. The sprite itself lives in a sibling
 * `.stage-mon` element (managed by BattlePage) so the transform morph effect
 * still triggers via a data-attribute hint.
 */
export function PokemonBattleCard({
  member,
  side,
}: {
  member: TeamMemberInfo;
  side: "player" | "opponent";
}) {
  const { t } = useTranslation();
  const isOpponent = side === "opponent";
  const fainted = member.current_hp <= 0;
  const isTransformed = !!member.species && member.species !== member.name;

  // Morph effect: flash when the species key changes (e.g. Ditto -> target).
  const [morphing, setMorphing] = useState(false);
  const prevSpecies = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevSpecies.current;
    const curr = member.species ?? null;
    prevSpecies.current = curr;
    if (prev !== null && curr !== null && prev !== curr && curr !== member.name) {
      setMorphing(true);
      const id = setTimeout(() => setMorphing(false), 900);
      return () => clearTimeout(id);
    }
  }, [member.species, member.name]);

  const accent = typeColor(member.types[0] ?? "");

  return (
    <div
      className={`fighter-hud ${isOpponent ? "fighter-hud-enemy" : "fighter-hud-player"}${fainted ? " fainted" : ""}`}
      data-morphing={morphing ? "true" : undefined}
      style={{ "--type-accent": accent } as CSSProperties}
    >
      <div className="hud-top">
        <div className="hud-name">
          <span className={`trainer-mark ${isOpponent ? "trainer-enemy" : "trainer-player"}`}>
            {isOpponent ? "NPC" : "YOU"}
          </span>
          <div>
            <strong>{titleCase(member.name)}</strong>
            <small>{isOpponent ? "Wild opponent" : "Your active Pokémon"}</small>
          </div>
        </div>
        <span className="level-pill">Lv. {member.level}</span>
      </div>

      <div className="hud-types">
        {member.types.map((tp) => (
          <span key={tp} className={`nav-type ${tp}`}>{typeName(tp)}</span>
        ))}
        <span className="ability-label">{titleCase(member.ability)}</span>
      </div>

      <div className="hud-hp">
        <div>
          <span>HP</span>
          <b>{Math.max(0, member.current_hp)} <i>/ {member.max_hp}</i></b>
        </div>
        <div className="hp-track-pro">
          <span
            className="hp-fill-pro"
            style={{
              width: `${Math.max(0, Math.min(100, (member.current_hp / Math.max(1, member.max_hp)) * 100))}%`,
              background: member.current_hp <= 0 ? "#8b95a1" : undefined,
            }}
          ></span>
        </div>
      </div>

      <StatusChips
        status={member.status}
        volatileStatuses={member.volatile_statuses}
        substituteHp={member.substitute_hp}
      />

      {isOpponent ? (
        !fainted && (
          <div className="hud-foot">
            <span className="healthy-mark"></span> HEALTHY
            <span className="hud-foot-right">STATUS NORMAL</span>
          </div>
        )
      ) : (
        <StatStages stages={member.stat_stages} />
      )}

      {isTransformed && (
        <div className="transform-badge" style={{ marginTop: 8 }}>
          {t("battle.transformed", { target: titleCase(member.species) })}
        </div>
      )}
    </div>
  );
}
