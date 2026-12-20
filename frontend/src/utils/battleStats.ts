// Pure post-battle stats aggregator driven strictly by the ordered BattleEvent stream.
// Works identically for both Online (FastAPI) and Local (browser-first) battles
// without recomputing any game rules.

import type { BattleEvent, TeamMemberInfo } from "../types";

export interface PokemonBattleStats {
  key: string;
  side: "player" | "opponent";
  name: string;
  species: string;
  maxHp: number;
  currentHp: number;
  fainted: boolean;
  damageDealt: number;
  damageTaken: number;
  maxHit: number;
  maxHitMove: string | null;
  kos: number;
}

export interface BattleSummaryStats {
  player: PokemonBattleStats[];
  opponent: PokemonBattleStats[];
  mvpKey: string | null;
  playerMvpKey: string | null;
  opponentMvpKey: string | null;
  totalTurns: number;
}

function pickMvp(list: PokemonBattleStats[]): PokemonBattleStats | null {
  let best: PokemonBattleStats | null = null;
  for (const s of list) {
    if (s.damageDealt <= 0 && s.kos <= 0) continue;
    if (
      !best ||
      s.damageDealt > best.damageDealt ||
      (s.damageDealt === best.damageDealt && s.kos > best.kos) ||
      (s.damageDealt === best.damageDealt && s.kos === best.kos && s.maxHit > best.maxHit)
    ) {
      best = s;
    }
  }
  return best;
}

function makeStats(side: "player" | "opponent", m: TeamMemberInfo, idx: number): PokemonBattleStats {
  return {
    key: `${side}:${m.id ?? `${m.name}-${idx}`}`,
    side,
    name: m.name,
    species: m.species ?? m.name,
    maxHp: m.max_hp,
    currentHp: m.current_hp,
    fainted: m.fainted || m.current_hp <= 0,
    damageDealt: 0,
    damageTaken: 0,
    maxHit: 0,
    maxHitMove: null,
    kos: 0,
  };
}

export function computeBattleSummary(
  events: BattleEvent[],
  playerTeam: TeamMemberInfo[],
  opponentTeam: TeamMemberInfo[]
): BattleSummaryStats {
  const player = playerTeam.map((m, i) => makeStats("player", m, i));
  const opponent = opponentTeam.map((m, i) => makeStats("opponent", m, i));

  const findByName = (list: PokemonBattleStats[], name: string | null | undefined): PokemonBattleStats | undefined => {
    if (!name) return list[0];
    return list.find((s) => s.name === name) ?? list[0];
  };

  let lastPlayerDamager: PokemonBattleStats | undefined;
  let lastOpponentDamager: PokemonBattleStats | undefined;
  let maxTurn = 0;

  for (const ev of events) {
    if (ev.turn > maxTurn) maxTurn = ev.turn;
    const amount = typeof ev.amount === "number" && ev.amount > 0 ? ev.amount : 0;

    if (ev.type === "damage" && amount > 0) {
      if (ev.actor === "player" && ev.target === "opponent") {
        const atk = findByName(player, ev.name_player);
        const def = findByName(opponent, ev.name_opponent);
        if (atk) {
          atk.damageDealt += amount;
          if (amount > atk.maxHit) {
            atk.maxHit = amount;
            atk.maxHitMove = ev.move ?? null;
          }
          lastPlayerDamager = atk;
        }
        if (def) def.damageTaken += amount;
      } else if (ev.actor === "opponent" && ev.target === "player") {
        const atk = findByName(opponent, ev.name_opponent);
        const def = findByName(player, ev.name_player);
        if (atk) {
          atk.damageDealt += amount;
          if (amount > atk.maxHit) {
            atk.maxHit = amount;
            atk.maxHitMove = ev.move ?? null;
          }
          lastOpponentDamager = atk;
        }
        if (def) def.damageTaken += amount;
      } else if (ev.target === "player") {
        const def = findByName(player, ev.name_player);
        if (def) def.damageTaken += amount;
      } else if (ev.target === "opponent") {
        const def = findByName(opponent, ev.name_opponent);
        if (def) def.damageTaken += amount;
      }
    } else if (ev.type === "status_damage" && amount > 0) {
      if (ev.target === "player") {
        const def = findByName(player, ev.name_player);
        if (def) def.damageTaken += amount;
      } else if (ev.target === "opponent") {
        const def = findByName(opponent, ev.name_opponent);
        if (def) def.damageTaken += amount;
      }
    } else if (ev.type === "faint") {
      if (ev.actor === "opponent" && lastPlayerDamager) {
        lastPlayerDamager.kos += 1;
      } else if (ev.actor === "player" && lastOpponentDamager) {
        lastOpponentDamager.kos += 1;
      }
    }
  }

  const mvp = pickMvp([...player, ...opponent]);
  const playerMvp = pickMvp(player);
  const opponentMvp = pickMvp(opponent);

  return {
    player,
    opponent,
    mvpKey: mvp?.key ?? null,
    playerMvpKey: playerMvp?.key ?? null,
    opponentMvpKey: opponentMvp?.key ?? null,
    totalTurns: maxTurn,
  };
}
