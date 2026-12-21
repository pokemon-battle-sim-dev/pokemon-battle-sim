import type { CSSProperties, RefObject } from "react";
import { typeColor } from "../../utils/format";
import type { TeamMemberInfo } from "../../types";
import { PokemonAnimatedSprite } from "../PokemonAnimatedSprite";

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
  const accent = typeColor(member.types[0] ?? "normal");

  return (
    <div
      ref={spriteRef}
      className={`stage-mon ${isPlayer ? "stage-mon-player" : "stage-mon-enemy"}${fainted ? " fainted" : ""}`}
      style={{ "--type-accent": accent } as CSSProperties}
    >
      <div className={`mon-aura ${isPlayer ? "aura-player" : "aura-enemy"}`} />
      <PokemonAnimatedSprite
        key={`${member.species}:${facing}`}
        species={member.species}
        side={facing}
        alt={member.species}
        onFinalError={(event) => {
          event.currentTarget.style.visibility = "hidden";
        }}
      />
    </div>
  );
}
