// PokemonSprite (Layer C — presentation): a single stage sprite.
//
// Renders one Pokémon's `.stage-mon` container (aura + image) inside the arena.
// The container ref is passed in so the animation layer can drive WAAPI effects
// on it directly, while element identity stays stable across events.

import type { RefObject } from "react";
import { getPokemonSprite } from "../../utils/pokemonAssets";
import type { TeamMemberInfo } from "../../types";

export function PokemonSprite({
  member,
  side,
  spriteRef,
}: {
  member: TeamMemberInfo;
  side: "player" | "opponent";
  spriteRef: RefObject<HTMLDivElement>;
}) {
  const isPlayer = side === "player";
  const facing = isPlayer ? "back" : "front";
  const fainted = member.current_hp <= 0;

  return (
    <div
      ref={spriteRef}
      className={`stage-mon ${isPlayer ? "stage-mon-player" : "stage-mon-enemy"}${fainted ? " fainted" : ""}`}
    >
      <div className={`mon-aura ${isPlayer ? "aura-player" : "aura-enemy"}`}></div>
      <img
        src={getPokemonSprite(member.species, facing)}
        alt={member.species}
        onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
      />
    </div>
  );
}
