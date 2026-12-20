import { useTranslation } from "react-i18next";
import { type CSSProperties } from "react";
import { hpColor, titleCase, typeColor, typeName } from "../../utils/format";
import { StatusChips } from "../StatusChips";
import { StatStages } from "./StatStages";
import type { TeamMemberInfo } from "../../types";

/**
 * Tactical fighter HUD card: trainer role mark, species, level, party pokéball
 * status dots, type badges, ability, dynamic HP bar, status chips, and active
 * stat stage modifiers.
 */
export function PokemonBattleCard({
  member,
  side,
  team,
  activeName,
  opponentTag,
}: {
  member: TeamMemberInfo;
  side: "player" | "opponent";
  team?: TeamMemberInfo[];
  activeName?: string;
  opponentTag?: string;
}) {
  const { t } = useTranslation();
  const isOpponent = side === "opponent";
  const curHp = Math.max(0, member.current_hp);
  const maxHp = Math.max(1, member.max_hp);
  const ratio = Math.max(0, Math.min(1, curHp / maxHp));
  const fainted = curHp <= 0;
  const low = !fainted && ratio <= 0.2;
  const warn = !fainted && ratio <= 0.5 && ratio > 0.2;
  const isTransformed = !!member.species && member.species !== member.name;

  const accent = typeColor(member.types[0] ?? "normal");
  const fillBg = fainted
    ? "var(--color-muted)"
    : hpColor(curHp, maxHp);

  const footerTone = fainted || low ? "danger" : warn ? "warn" : "";
  const footerLabel = fainted
    ? t("battle.faintedShort")
    : low
      ? t("battle.statusCritical")
      : warn
        ? t("battle.statusLowHp")
        : t("battle.statusHealthy");

  return (
    <div
      className={`fighter-hud ${isOpponent ? "fighter-hud-enemy" : "fighter-hud-player"}${fainted ? " fainted" : ""}`}
      style={{ "--type-accent": accent } as CSSProperties}
    >
      <div className="hud-top">
        <div className="hud-name">
          <span className={`trainer-mark ${isOpponent ? "trainer-enemy" : "trainer-player"}`}>
            {isOpponent ? (opponentTag ?? "NPC") : "YOU"}
          </span>
          <div>
            <strong>{titleCase(member.name)}</strong>
            <small>{isOpponent ? t("battle.opponentRole") : t("battle.playerRole")}</small>
          </div>
        </div>
        <span className="level-pill">Lv. {member.level}</span>
      </div>

      {team && team.length > 0 && (
        <div className="hud-party-dots" aria-label="Party status">
          {team.map((tm, idx) => {
            const isFainted = tm.fainted || tm.current_hp <= 0;
            const isActive = activeName ? tm.name === activeName && !isFainted : idx === 0 && !isFainted;
            return (
              <span
                key={tm.id ?? `${tm.name}-${idx}`}
                className={`party-ball${isActive ? " active" : ""}${isFainted ? " fainted" : ""}`}
                title={titleCase(tm.name)}
              />
            );
          })}
        </div>
      )}

      <div className="hud-types">
        {member.types.map((tp) => (
          <span key={tp} className={`nav-type ${tp}`}>
            {typeName(tp)}
          </span>
        ))}
        <span className="ability-label">{titleCase(member.ability)}</span>
      </div>

      <div className="hud-hp">
        <div>
          <span>HP</span>
          <b>
            {curHp} <i>/ {maxHp}</i>
          </b>
        </div>
        <div className="hp-track-pro">
          <span
            className={`hp-fill-pro${low ? " low" : ""}`}
            style={{
              width: `${ratio * 100}%`,
              background: fillBg,
            }}
          />
        </div>
      </div>

      <StatusChips
        status={member.status}
        volatileStatuses={member.volatile_statuses}
        substituteHp={member.substitute_hp}
      />

      {isOpponent ? (
        <div className={`hud-foot ${footerTone}`}>
          <span className="healthy-mark" />
          <span>{footerLabel}</span>
          <span className="hud-foot-right tabular">{Math.round(ratio * 100)}% HP</span>
        </div>
      ) : (
        <StatStages stages={member.stat_stages} />
      )}

      {isTransformed && (
        <div className="transform-badge">
          {t("battle.transformed", { target: titleCase(member.species) })}
        </div>
      )}
    </div>
  );
}
