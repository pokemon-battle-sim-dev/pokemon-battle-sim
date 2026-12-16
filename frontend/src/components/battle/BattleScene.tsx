// BattleScene (Layer C — presentation): the arena + both combatants.
//
// A pure presentation component: it renders the battlefield, sprites, and HUD
// cards but owns no battle state and no playback logic. The sprite/arena refs
// are passed down so the animation layer (in BattlePage) can drive effects.

import type { RefObject } from "react";
import type { TeamMemberInfo } from "../../types";
import { PokemonSprite } from "./PokemonSprite";
import { PokemonBattleCard } from "./PokemonBattleCard";

export function BattleScene({
  opponentMember,
  playerMember,
  enemySpriteRef,
  playerSpriteRef,
  arenaRef,
}: {
  opponentMember: TeamMemberInfo;
  playerMember: TeamMemberInfo;
  enemySpriteRef: RefObject<HTMLDivElement>;
  playerSpriteRef: RefObject<HTMLDivElement>;
  arenaRef: RefObject<HTMLElement>;
}) {
  return (
    <section ref={arenaRef} className="arena-pro" aria-label="Battlefield">
      <div className="arena-sky-glow glow-left"></div>
      <div className="arena-sky-glow glow-right"></div>
      <div className="arena-vignette"></div>
      <div className="arena-divider"><span>VS</span></div>
      <div className="arena-platform-pro platform-enemy-pro"></div>
      <div className="arena-platform-pro platform-player-pro"></div>

      <div className="arena-side-label enemy-label">
        <span className="side-dot enemy-dot"></span> OPPONENT
      </div>
      <div className="arena-side-label player-label">
        <span className="side-dot player-dot"></span> YOUR TEAM
      </div>

      <PokemonSprite member={opponentMember} side="opponent" spriteRef={enemySpriteRef} />
      <PokemonBattleCard member={opponentMember} side="opponent" />

      <PokemonSprite member={playerMember} side="player" spriteRef={playerSpriteRef} />
      <PokemonBattleCard member={playerMember} side="player" />

      <div className="arena-bottom-shade"></div>
    </section>
  );
}
