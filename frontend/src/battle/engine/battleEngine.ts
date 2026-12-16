// Minimal browser battle engine — slice 2 (attack → damage → faint → win).
//
// Implements the BattleEngine contract (see ../runtime/contracts.ts) with the
// simplest correct turn rules: the player's move and the opponent's reply are
// resolved in speed order, damage is computed via the slice-1 calculateDamage,
// and ordered BattleEvent objects are produced following the backend's event
// field semantics (move_hit/damage use `actor`/`target`, faint uses `actor`).
//
// This slice deliberately leaves out status conditions, abilities beyond the
// damage boost, switching, and special moves — those arrive in later slices.
// The Python engine remains the behavioral reference.

import type { BattleEvent, BattleStateResponse, TeamEntryInput } from "../../types";
import type { BattleSnapshot, BattleEngine, PlayerCommand } from "../runtime/contracts";
import { calculateDamage, type EnginePokemon, type EngineMove } from "./damage";
import { createRng, type Rng } from "./rng";

/** A battle participant (player or opponent), trackable within the engine. */
interface Combatant {
  side: "player" | "opponent";
  id: string;
  pokemon: EnginePokemon;
  currentHp: number;
  moves: EngineMove[];
}

interface EngineState {
  battleId: string;
  status: BattleStateResponse["status"];
  mode: BattleStateResponse["mode"];
  turnCount: number;
  winner: BattleStateResponse["winner"];
  player: Combatant;
  opponent: Combatant;
  playerTeam: TeamEntryInput[];
  opponentTeam: TeamEntryInput[];
  nextSequence: number;
  events: BattleEvent[];
}

function emptyEvent(): BattleEvent {
  return {
    type: "",
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: "",
    hp_player: null,
    hp_opponent: null,
    max_hp_player: null,
    max_hp_opponent: null,
    name_player: null,
    name_opponent: null,
    species_player: null,
    species_opponent: null,
    stat_player: null,
    stat_opponent: null,
    status_player: null,
    status_opponent: null,
    volatile_status_player: null,
    volatile_status_opponent: null,
    substitute_hp_player: null,
    substitute_hp_opponent: null,
    sequence: 0,
    turn: 0,
  };
}

/** Build the minimal Combatant pair from a snapshot's team entries (first slot). */
function toCombatant(side: "player" | "opponent", entry: TeamEntryInput | undefined): Combatant {
  const raw = entry?.pokemon as unknown as Record<string, unknown> | undefined;
  const stats = (raw?.stats as Record<string, number>) ?? {
    hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100,
  };
  const pokemon: EnginePokemon = {
    name: (raw?.name as string) ?? "unknown",
    level: (raw?.level as number) ?? 50,
    types: (raw?.types as string[]) ?? ["normal"],
    ability: (raw?.ability as string) ?? "none",
    stats: {
      hp: stats.hp ?? 100,
      attack: stats.attack ?? 100,
      defense: stats.defense ?? 100,
      sp_attack: stats.sp_attack ?? 100,
      sp_defense: stats.sp_defense ?? 100,
      speed: stats.speed ?? 100,
    },
    maxHp: (raw?.max_hp as number) ?? stats.hp ?? 100,
    statStages: {},
    status: null,
    volatileStatuses: {},
  };
  const rawMoves = (raw?.moves as Array<Record<string, unknown>> | undefined) ?? [];
  const moves: EngineMove[] = rawMoves.map((m) => ({
    name: (m.name as string) ?? "struggle",
    power: (m.power as number) ?? 0,
    moveType: (m.move_type as string) ?? "normal",
    damageClass: (m.damage_class as "physical" | "special" | "status") ?? "physical",
  }));
  return { side, id: entry?.id ?? "", pokemon, currentHp: pokemon.maxHp, moves };
}

export function createBattleEngine(seed = 1): BattleEngine {
  let state: EngineState | null = null;
  const rng: Rng = createRng(seed);

  const snapshotToEngineState = (snap: BattleSnapshot): EngineState => {
    const player = toCombatant("player", snap.player_team[0]);
    const opponent = toCombatant("opponent", snap.opponent_team[0]);
    return {
      battleId: snap.battle_id,
      status: snap.status,
      mode: snap.mode,
      turnCount: snap.turn_count,
      winner: snap.winner,
      player,
      opponent,
      playerTeam: [...snap.player_team],
      opponentTeam: [...snap.opponent_team],
      nextSequence: snap.last_sequence + 1,
      events: [...snap.events],
    };
  };

  const emit = (
    st: EngineState,
    partial: Partial<BattleEvent>
  ): BattleEvent => {
    const p = st.player;
    const o = st.opponent;
    const ev = emptyEvent();
    Object.assign(ev, partial);
    // Fill the presentation snapshot from the current combatant state.
    ev.sequence = st.nextSequence++;
    ev.turn = st.turnCount;
    ev.hp_player = p.currentHp;
    ev.hp_opponent = o.currentHp;
    ev.max_hp_player = p.pokemon.maxHp;
    ev.max_hp_opponent = o.pokemon.maxHp;
    ev.name_player = p.pokemon.name;
    ev.name_opponent = o.pokemon.name;
    ev.species_player = p.pokemon.name;
    ev.species_opponent = o.pokemon.name;
    ev.status_player = p.pokemon.status;
    ev.status_opponent = o.pokemon.status;
    if (partial.hp_player === undefined) ev.hp_player = p.currentHp;
    if (partial.hp_opponent === undefined) ev.hp_opponent = o.currentHp;
    st.events.push(ev);
    return ev;
  };

  /** Resolve one attacker's damaging hit against the defender. */
  const attack = (st: EngineState, attacker: Combatant, defender: Combatant, move: EngineMove) => {
    if (move.damageClass === "status") {
      emit(st, {
        type: "move_hit",
        actor: attacker.side,
        target: defender.side,
        move: move.name,
        text: `${attacker.pokemon.name} used ${move.name}!`,
      });
      return;
    }
    emit(st, {
      type: "move_hit",
      actor: attacker.side,
      target: defender.side,
      move: move.name,
      text: `${attacker.pokemon.name} used ${move.name}!`,
    });
    const damage = calculateDamage({
      attacker: attacker.pokemon,
      defender: defender.pokemon,
      move,
      attackerCurrentHp: attacker.currentHp,
      rng,
    });
    defender.currentHp = Math.max(0, defender.currentHp - damage);
    emit(st, {
      type: "damage",
      actor: attacker.side,
      target: defender.side,
      move: move.name,
      amount: damage,
      text: `${defender.pokemon.name} took ${damage} damage!`,
    });
    if (defender.currentHp <= 0) {
      emit(st, {
        type: "faint",
        actor: defender.side,
        text: `${defender.pokemon.name} fainted!`,
      });
    }
  };

  const execute = (command: PlayerCommand): BattleEvent[] => {
    if (!state) return [];
    if (state.winner || state.status === "finished") return [];
    // Slice 2 resolves a move; switch commands are not yet supported.
    if (command.kind !== "move") return [];
    const st = state;
    st.turnCount += 1;

    // Resolve in speed order (deterministic; ties favor the player).
    const playerFirst =
      st.player.pokemon.stats.speed >= st.opponent.pokemon.stats.speed;

    const first = playerFirst ? st.player : st.opponent;
    const second = playerFirst ? st.opponent : st.player;

    // First attacker's move.
    const playerMove = st.player.moves[command.moveIndex] ?? st.player.moves[0];
    const opponentMove = st.opponent.moves[0];

    const firstMove = playerFirst ? playerMove : opponentMove;
    attack(st, first, playerFirst ? st.opponent : st.player, firstMove);

    if (st.opponent.currentHp <= 0) {
      st.winner = "player";
      st.status = "finished";
      emit(st, { type: "battle_end", text: `${st.player.pokemon.name} wins!` });
      return [...st.events];
    }

    attack(st, second, playerFirst ? st.player : st.opponent, playerFirst ? opponentMove : playerMove);

    if (st.player.currentHp <= 0) {
      st.winner = "opponent";
      st.status = "finished";
      emit(st, { type: "battle_end", text: `${st.opponent.pokemon.name} wins!` });
      return [...st.events];
    }

    emit(st, { type: "turn_end", text: `Turn ${st.turnCount} ended.` });
    return [...st.events];
  };

  return {
    load(snapshot: BattleSnapshot): void {
      state = snapshotToEngineState(snapshot);
    },
    execute,
    snapshot(): BattleSnapshot {
      if (!state) throw new Error("engine not loaded");
      return {
        battle_id: state.battleId,
        status: state.status,
        mode: state.mode,
        turn_count: state.turnCount,
        winner: state.winner,
        player_idx: 0,
        opponent_idx: 0,
        player_team: [...state.playerTeam],
        opponent_team: [...state.opponentTeam],
        events: [...state.events],
        last_sequence: state.nextSequence - 1,
      };
    },
    restore(snapshot: BattleSnapshot): void {
      state = snapshotToEngineState(snapshot);
    },
  };
}
