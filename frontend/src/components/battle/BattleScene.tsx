import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { BattleEvent, TeamMemberInfo } from "../../types";
import { PokemonSprite } from "./PokemonSprite";
import { PokemonBattleCard } from "./PokemonBattleCard";

export function BattleScene({
  opponentMember,
  playerMember,
  opponentTeam,
  playerTeam,
  weather,
  activeEvent,
  enemySpriteRef,
  playerSpriteRef,
  arenaRef,
}: {
  opponentMember: TeamMemberInfo;
  playerMember: TeamMemberInfo;
  opponentTeam?: TeamMemberInfo[];
  playerTeam?: TeamMemberInfo[];
  weather?: string | null;
  activeEvent?: BattleEvent | null;
  enemySpriteRef: RefObject<HTMLDivElement>;
  playerSpriteRef: RefObject<HTMLDivElement>;
  arenaRef: RefObject<HTMLElement>;
}) {
  const { t } = useTranslation();

  const weatherCls = weather ? ` weather-${weather}` : "";
  const showCallout =
    activeEvent &&
    (activeEvent.type === "damage" ||
      activeEvent.type === "status_damage" ||
      activeEvent.type === "heal") &&
    activeEvent.amount != null &&
    activeEvent.amount > 0;
  const calloutSide =
    activeEvent?.type === "heal"
      ? activeEvent.target === "player"
        ? "player"
        : "enemy"
      : activeEvent?.target === "player"
        ? "player"
        : "enemy";

  return (
    <section ref={arenaRef} className={`arena-pro${weatherCls}`} aria-label="Battlefield">
      <div className="arena-sky-glow glow-left" aria-hidden="true" />
      <div className="arena-sky-glow glow-right" aria-hidden="true" />
      <div className="arena-vignette" aria-hidden="true" />
      <div className="arena-divider" aria-hidden="true">
        <span>VS</span>
      </div>
      <div className="arena-platform-pro platform-enemy-pro" aria-hidden="true" />
      <div className="arena-platform-pro platform-player-pro" aria-hidden="true" />

      <div className="arena-side-label enemy-label">
        <span className="side-dot enemy-dot" aria-hidden="true" />
        <span>{t("battle.opponentSide")}</span>
      </div>
      <div className="arena-side-label player-label">
        <span className="side-dot player-dot" aria-hidden="true" />
        <span>{t("battle.playerSide")}</span>
      </div>

      <PokemonSprite member={opponentMember} side="opponent" spriteRef={enemySpriteRef} />
      <PokemonBattleCard
        member={opponentMember}
        side="opponent"
        team={opponentTeam}
        activeName={opponentMember.name}
      />

      <PokemonSprite member={playerMember} side="player" spriteRef={playerSpriteRef} />
      <PokemonBattleCard
        member={playerMember}
        side="player"
        team={playerTeam}
        activeName={playerMember.name}
      />

      {showCallout && activeEvent && (
        <div
          key={activeEvent.sequence}
          className={`battle-callout ${activeEvent.type === "heal" ? "heal" : "damage"} ${calloutSide}`}
        >
          {activeEvent.type === "heal" ? `+${activeEvent.amount}` : `-${activeEvent.amount}`}
        </div>
      )}

      <div className="arena-bottom-shade" aria-hidden="true" />
    </section>
  );
}
