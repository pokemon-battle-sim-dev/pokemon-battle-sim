// Browser-first deterministic battle engine.
//
// Combines `@pkmn/sim`-inspired modular state separation (Side / Combatant /
// Field / declarative move registry) with behavioral parity to the Python
// battle engine (`src/battle*.py`, `src/damage.py`, `src/effects.py`).
//
// Honors the `BattleEngine` contract (`../runtime/contracts.ts`) and emits
// ordered `BattleEvent`s with full presentation snapshots (`stat_*`,
// `status_*`, `volatile_status_*`, `substitute_hp_*`, transform-aware
// `species_*`), monotonic `sequence`, and explicit `waiting_for_switch` /
// `waiting_for_action` / `finished` lifecycle states.

import type { BattleEvent, BattleStateResponse, TeamEntryInput } from "../../types";
import type { BattleSnapshot, BattleEngine, PlayerCommand } from "../runtime/contracts";
import { calculateDamage, type EnginePokemon, type EngineMove } from "./damage";
import { pickAiMove, pickAiSwitch, type AiDifficulty } from "./ai";
import {
  DRAIN_HALF_MOVES,
  DRAIN_THREE_QUARTER_MOVES,
  HAZARD_MAX_LAYERS,
  PROTECT_MOVES,
  RECOIL_FRACTIONS,
  SOUND_MOVES,
  TERRAIN_MOVES,
  USER_HALF_HEAL_MOVES,
  WEATHER_MOVES,
  accuracyCheck,
  canActCheck,
  createStruggleMove,
  effectiveMovePriority,
  emptyField,
  isAilmentImmune,
  isGrounded,
  rollHitCount,
  type FieldState,
} from "./moveEffects";
import { createRng, type Rng } from "./rng";
import { stageMultiplier, typeEffectiveness } from "./typeChart";

type Side = "player" | "opponent";

interface TransformBackup {
  types: string[];
  ability: string;
  stats: EnginePokemon["stats"];
  moves: EngineMove[];
  statStages: Record<string, number>;
}

/** A single battle participant tracked persistently inside its team. */
interface Combatant {
  side: Side;
  id: string;
  pokemon: EnginePokemon;
  currentHp: number;
  substituteHp: number;
  moves: EngineMove[];
  transformedInto: string | null;
  transformBackup: TransformBackup | null;
  rawEntry: TeamEntryInput;
}

interface SideState {
  side: Side;
  party: Combatant[];
  activeIdx: number;
  hazards: Record<string, number>;
}

interface EngineState {
  battleId: string;
  status: BattleStateResponse["status"];
  mode: BattleStateResponse["mode"];
  turnCount: number;
  winner: BattleStateResponse["winner"];
  player: SideState;
  opponent: SideState;
  field: FieldState;
  nextSequence: number;
  events: BattleEvent[];
}

function activeOf(sideState: SideState): Combatant {
  return sideState.party[sideState.activeIdx] ?? sideState.party[0];
}

function otherSide(st: EngineState, side: Side): SideState {
  return side === "player" ? st.opponent : st.player;
}

function sideStateOf(st: EngineState, side: Side): SideState {
  return side === "player" ? st.player : st.opponent;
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

function cloneMove(m: EngineMove): EngineMove {
  return {
    ...m,
    statChanges: m.statChanges ? { ...m.statChanges } : undefined,
  };
}

function toCombatant(side: Side, entry: TeamEntryInput): Combatant {
  const raw = entry.pokemon as unknown as Record<string, unknown>;
  const stats = (raw.stats as Record<string, number>) ?? {
    hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100,
  };
  const maxHp = (raw.max_hp as number) ?? stats.hp ?? 100;
  const currentHp =
    typeof raw.current_hp === "number" ? Math.max(0, Math.min(maxHp, raw.current_hp)) : maxHp;
  const pokemon: EnginePokemon = {
    name: (raw.name as string) ?? "unknown",
    level: (raw.level as number) ?? 50,
    types: Array.isArray(raw.types) ? [...(raw.types as string[])] : ["normal"],
    ability: (raw.ability as string) ?? "none",
    stats: {
      hp: stats.hp ?? 100,
      attack: stats.attack ?? 100,
      defense: stats.defense ?? 100,
      sp_attack: stats.sp_attack ?? 100,
      sp_defense: stats.sp_defense ?? 100,
      speed: stats.speed ?? 100,
    },
    maxHp,
    statStages: { ...(raw.stat_stages as Record<string, number> | undefined) },
    status: (raw.status as string | null) ?? null,
    volatileStatuses: { ...(raw.volatile_statuses as Record<string, number> | undefined) },
  };
  const rawMoves = (raw.moves as Array<Record<string, unknown>> | undefined) ?? [];
  const moves: EngineMove[] = rawMoves.map((m) => {
    const pp = (m.pp as number) ?? 15;
    return {
      name: (m.name as string) ?? "tackle",
      power: (m.power as number | null) ?? 0,
      moveType: (m.move_type as string) ?? "normal",
      damageClass: (m.damage_class as "physical" | "special" | "status") ?? "physical",
      accuracy: typeof m.accuracy === "number" ? m.accuracy : 100,
      pp,
      currentPp: typeof m.current_pp === "number" ? m.current_pp : pp,
      priority: typeof m.priority === "number" ? m.priority : 0,
      effectChance: (m.effect_chance as number | null) ?? null,
      ailment: (m.ailment as string | null) ?? null,
      ailmentChance: (m.ailment_chance as number | null) ?? null,
      ailmentTarget: (m.ailment_target as string | null) ?? null,
      statChanges: (m.stat_changes as Record<string, number> | undefined)
        ? { ...(m.stat_changes as Record<string, number>) }
        : undefined,
      statChangeTarget: (m.stat_change_target as string | null) ?? null,
      minHits: typeof m.min_hits === "number" ? m.min_hits : 1,
      maxHits: typeof m.max_hits === "number" ? m.max_hits : 1,
    };
  });
  return {
    side,
    id: entry.id ?? `${side}-${pokemon.name}`,
    pokemon,
    currentHp,
    substituteHp: (raw.substitute_hp as number) ?? 0,
    moves: moves.length > 0 ? moves : [createStruggleMove()],
    transformedInto: (raw.transformed_into as string | null) ?? null,
    transformBackup: null,
    rawEntry: entry,
  };
}

function combatantToEntry(c: Combatant): TeamEntryInput {
  const base = c.rawEntry.pokemon as unknown as Record<string, unknown>;
  return {
    id: c.id,
    pokemon: {
      ...base,
      current_hp: c.currentHp,
      max_hp: c.pokemon.maxHp,
      status: c.pokemon.status,
      stat_stages: { ...c.pokemon.statStages },
      volatile_statuses: { ...c.pokemon.volatileStatuses },
      substitute_hp: c.substituteHp,
      transformed_into: c.transformedInto,
      moves: c.moves.map((m) => ({
        name: m.name,
        power: m.power ?? 0,
        accuracy: m.accuracy ?? 100,
        pp: m.pp ?? 15,
        current_pp: m.currentPp ?? m.pp ?? 15,
        move_type: m.moveType,
        damage_class: m.damageClass,
        effect_chance: m.effectChance ?? null,
        effect_entries: [],
        priority: m.priority ?? 0,
        ailment: m.ailment ?? null,
        stat_changes: m.statChanges ? { ...m.statChanges } : {},
      })),
    } as never,
  };
}

function effectiveSpeed(c: Combatant, field: FieldState): number {
  let speed = c.pokemon.stats.speed * stageMultiplier(c.pokemon.statStages["speed"] ?? 0);
  if (c.pokemon.status === "paralysis") speed *= 0.5;
  if (field.tailwind > 0) speed *= 2;
  return speed;
}

function aliveReserveIndices(sideState: SideState): number[] {
  const out: number[] = [];
  for (let i = 0; i < sideState.party.length; i += 1) {
    if (i !== sideState.activeIdx && sideState.party[i].currentHp > 0) out.push(i);
  }
  return out;
}

function chooseAiMove(ai: Combatant, foe: Combatant, field: FieldState, rng: Rng): EngineMove {
  const usable = ai.moves.filter((m) => (m.currentPp ?? m.pp ?? 1) > 0);
  if (usable.length === 0) return createStruggleMove();

  let bestScore = -Infinity;
  let best: EngineMove[] = [];
  for (const move of usable) {
    let score = 0;
    if (move.damageClass !== "status" && (move.power ?? 0) > 0) {
      const eff = typeEffectiveness(move.moveType, foe.pokemon.types, foe.pokemon.ability);
      if (eff === 0) {
        score = -10;
      } else {
        const stab = ai.pokemon.types.includes(move.moveType) ? 1.5 : 1.0;
        const est = (move.power ?? 0) * eff * stab * ((move.accuracy ?? 100) / 100);
        score = est;
      }
    } else if (USER_HALF_HEAL_MOVES.has(move.name) || move.name === "rest") {
      score = ai.currentHp < ai.pokemon.maxHp * 0.45 ? 110 : 5;
    } else if (move.ailment && !foe.pokemon.status && !isAilmentImmune(move.ailment, foe.pokemon, field)) {
      score = 65;
    } else if (move.statChanges && Object.keys(move.statChanges).length > 0) {
      score = 45;
    } else {
      score = 15;
    }
    if (score > bestScore) {
      bestScore = score;
      best = [move];
    } else if (score === bestScore) {
      best.push(move);
    }
  }
  return best[rng.nextInt(0, best.length - 1)] ?? usable[0];
}

function chooseAiSwitch(aiSide: SideState, foe: Combatant): number | null {
  const candidates = aliveReserveIndices(aiSide);
  if (candidates.length === 0) return null;
  let bestIdx = candidates[0];
  let bestScore = -Infinity;
  for (const idx of candidates) {
    const mon = aiSide.party[idx];
    let score = mon.currentHp / Math.max(1, mon.pokemon.maxHp) * 50;
    for (const move of mon.moves) {
      if (move.damageClass !== "status") {
        score += typeEffectiveness(move.moveType, foe.pokemon.types, foe.pokemon.ability) * 15;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

function serializeField(field: FieldState): Record<string, unknown> {
  const env: Record<string, unknown> = {};
  if (field.weather) env.weather = { ...field.weather };
  if (field.terrain) env.terrain = { ...field.terrain };
  if (field.trickRoom > 0) env["trick-room"] = field.trickRoom;
  if (field.wonderRoom > 0) env["wonder-room"] = field.wonderRoom;
  if (field.tailwind > 0) env.tailwind = field.tailwind;
  if (field.luckyChant > 0) env["lucky-chant"] = field.luckyChant;
  if (Object.keys(field.screens).length > 0) env.screens = { ...field.screens };
  return env;
}

function deserializeField(env?: Record<string, unknown>): FieldState {
  const field = emptyField();
  if (!env) return field;
  const weather = env.weather as { name?: string; turns?: number } | undefined;
  if (weather?.name && typeof weather.turns === "number" && weather.turns > 0) {
    field.weather = { name: weather.name, turns: weather.turns };
  }
  const terrain = env.terrain as { name?: string; turns?: number } | undefined;
  if (terrain?.name && typeof terrain.turns === "number" && terrain.turns > 0) {
    field.terrain = { name: terrain.name, turns: terrain.turns };
  }
  if (typeof env["trick-room"] === "number" && env["trick-room"] > 0) {
    field.trickRoom = env["trick-room"];
  }
  if (typeof env["wonder-room"] === "number" && env["wonder-room"] > 0) {
    field.wonderRoom = env["wonder-room"];
  }
  if (typeof env.tailwind === "number" && env.tailwind > 0) {
    field.tailwind = env.tailwind;
  }
  if (typeof env["lucky-chant"] === "number" && env["lucky-chant"] > 0) {
    field.luckyChant = env["lucky-chant"];
  }
  const screens = env.screens as Record<string, number> | undefined;
  if (screens && typeof screens === "object") {
    field.screens = { ...screens };
  }
  return field;
}

export function createBattleEngine(
  seed = 1,
  initialDifficulty: AiDifficulty = "normal"
): BattleEngine & {
  setAiDifficulty(d: AiDifficulty): void;
  setOpponentMovePicker(fn: ((snapshot: BattleSnapshot) => number | null) | null): void;
} {
  let state: EngineState | null = null;
  let aiDifficulty: AiDifficulty = initialDifficulty;
  let opponentMovePicker: ((snapshot: BattleSnapshot) => number | null) | null = null;
  const rng: Rng = createRng(seed);

  const snapshotToEngineState = (snap: BattleSnapshot): EngineState => {
    const pParty = snap.player_team.map((e) => toCombatant("player", e));
    const oParty = snap.opponent_team.map((e) => toCombatant("opponent", e));
    return {
      battleId: snap.battle_id,
      status: snap.status,
      mode: snap.mode,
      turnCount: snap.turn_count,
      winner: snap.winner,
      player: {
        side: "player",
        party: pParty,
        activeIdx: Math.max(0, Math.min(snap.player_idx, Math.max(0, pParty.length - 1))),
        hazards: {},
      },
      opponent: {
        side: "opponent",
        party: oParty,
        activeIdx: Math.max(0, Math.min(snap.opponent_idx, Math.max(0, oParty.length - 1))),
        hazards: {},
      },
      field: deserializeField(snap.environment),
      nextSequence: snap.last_sequence + 1,
      events: [...snap.events],
    };
  };

  const emit = (st: EngineState, partial: Partial<BattleEvent>): BattleEvent => {
    const p = activeOf(st.player);
    const o = activeOf(st.opponent);
    const ev = emptyEvent();
    Object.assign(ev, partial);
    ev.sequence = st.nextSequence++;
    ev.turn = st.turnCount;
    ev.hp_player = partial.hp_player ?? p.currentHp;
    ev.hp_opponent = partial.hp_opponent ?? o.currentHp;
    ev.max_hp_player = p.pokemon.maxHp;
    ev.max_hp_opponent = o.pokemon.maxHp;
    ev.name_player = p.pokemon.name;
    ev.name_opponent = o.pokemon.name;
    ev.species_player = p.transformedInto ?? p.pokemon.name;
    ev.species_opponent = o.transformedInto ?? o.pokemon.name;
    ev.stat_player = { ...p.pokemon.statStages };
    ev.stat_opponent = { ...o.pokemon.statStages };
    ev.status_player = p.pokemon.status;
    ev.status_opponent = o.pokemon.status;
    ev.volatile_status_player = { ...p.pokemon.volatileStatuses };
    ev.volatile_status_opponent = { ...o.pokemon.volatileStatuses };
    ev.substitute_hp_player = p.substituteHp;
    ev.substitute_hp_opponent = o.substituteHp;
    st.events.push(ev);
    return ev;
  };

  const applyStatChange = (
    st: EngineState,
    target: Combatant,
    stat: string,
    delta: number,
    moveName?: string
  ) => {
    if (delta === 0) return;
    if (target.pokemon.ability.toLowerCase() === "simple") delta *= 2;
    const oldVal = target.pokemon.statStages[stat] ?? 0;
    const nextVal = Math.max(-6, Math.min(6, oldVal + delta));
    if (nextVal === oldVal) return;
    target.pokemon.statStages[stat] = nextVal;
    const actual = nextVal - oldVal;
    emit(st, {
      type: "stat_change",
      target: target.side,
      move: moveName ?? null,
      stat,
      delta: actual,
      text: `${target.pokemon.name}'s ${stat.replace("_", " ")} ${actual > 0 ? "rose" : "fell"} (${oldVal} -> ${nextVal}).`,
    });
  };

  const restoreTransform = (c: Combatant) => {
    c.transformedInto = null;
    if (!c.transformBackup) return;
    const b = c.transformBackup;
    c.pokemon.types = [...b.types];
    c.pokemon.ability = b.ability;
    c.pokemon.stats = { ...b.stats };
    c.moves = b.moves.map(cloneMove);
    c.pokemon.statStages = { ...b.statStages };
    c.transformBackup = null;
  };

  const performTransform = (st: EngineState, attacker: Combatant, defender: Combatant) => {
    if (attacker.transformedInto || defender.transformedInto || defender.substituteHp > 0) {
      emit(st, {
        type: "move_failed",
        actor: attacker.side,
        move: "transform",
        text: `${attacker.pokemon.name}'s Transform failed!`,
      });
      return;
    }
    attacker.transformBackup = {
      types: [...attacker.pokemon.types],
      ability: attacker.pokemon.ability,
      stats: { ...attacker.pokemon.stats },
      moves: attacker.moves.map(cloneMove),
      statStages: { ...attacker.pokemon.statStages },
    };
    const ownHpStat = attacker.pokemon.stats.hp;
    attacker.pokemon.stats = { ...defender.pokemon.stats, hp: ownHpStat };
    attacker.pokemon.types = [...defender.pokemon.types];
    attacker.pokemon.ability = defender.pokemon.ability;
    attacker.pokemon.statStages = { ...defender.pokemon.statStages };
    attacker.moves = defender.moves.map((m) => ({ ...cloneMove(m), pp: 5, currentPp: 5 }));
    attacker.transformedInto = defender.transformedInto ?? defender.pokemon.name;
    emit(st, {
      type: "move_hit",
      actor: attacker.side,
      target: defender.side,
      move: "transform",
      text: `${attacker.pokemon.name} transformed into ${attacker.transformedInto}!`,
    });
  };

  const performSwitch = (st: EngineState, sideState: SideState, targetIdx: number) => {
    if (targetIdx < 0 || targetIdx >= sideState.party.length) return false;
    if (targetIdx === sideState.activeIdx) return false;
    const incoming = sideState.party[targetIdx];
    if (incoming.currentHp <= 0) return false;

    const outgoing = activeOf(sideState);
    emit(st, {
      type: "switch_out",
      actor: sideState.side,
      text: `Come back, ${outgoing.pokemon.name}!`,
    });
    restoreTransform(outgoing);
    outgoing.pokemon.statStages = {};
    outgoing.pokemon.volatileStatuses = {};
    outgoing.substituteHp = 0;

    sideState.activeIdx = targetIdx;
    emit(st, {
      type: "switch_in",
      actor: sideState.side,
      text: `Go! ${incoming.pokemon.name}!`,
    });

    // Entry hazards.
    const hazards = sideState.hazards;
    if ((hazards["spikes"] ?? 0) > 0 && isGrounded(incoming.pokemon)) {
      const layers = Math.min(3, hazards["spikes"]);
      const frac = layers === 1 ? 1 / 8 : layers === 2 ? 1 / 6 : 1 / 4;
      const dmg = Math.min(incoming.currentHp, Math.max(1, Math.floor(incoming.pokemon.maxHp * frac)));
      incoming.currentHp -= dmg;
      emit(st, {
        type: "damage",
        target: sideState.side,
        amount: dmg,
        text: `${incoming.pokemon.name} took ${dmg} damage from Spikes!`,
      });
    }
    if (incoming.currentHp > 0 && (hazards["stealth-rock"] ?? 0) > 0) {
      const eff = typeEffectiveness("rock", incoming.pokemon.types);
      const dmg = Math.min(incoming.currentHp, Math.max(1, Math.floor((incoming.pokemon.maxHp / 8) * eff)));
      incoming.currentHp -= dmg;
      emit(st, {
        type: "damage",
        target: sideState.side,
        amount: dmg,
        text: `${incoming.pokemon.name} took ${dmg} damage from Stealth Rock!`,
      });
    }
    if (incoming.currentHp > 0 && (hazards["sticky-web"] ?? 0) > 0 && isGrounded(incoming.pokemon)) {
      applyStatChange(st, incoming, "speed", -1, "sticky-web");
    }
    if (incoming.currentHp > 0 && (hazards["toxic-spikes"] ?? 0) > 0 && isGrounded(incoming.pokemon)) {
      if (incoming.pokemon.types.includes("poison")) {
        delete hazards["toxic-spikes"];
      } else if (!incoming.pokemon.status && !isAilmentImmune("poison", incoming.pokemon, st.field)) {
        incoming.pokemon.status = "poison";
        emit(st, {
          type: "status_apply",
          target: sideState.side,
          status: "poison",
          text: `${incoming.pokemon.name} was poisoned by Toxic Spikes!`,
        });
      }
    }

    // Entry abilities (Intimidate, Imposter).
    const foe = activeOf(otherSide(st, sideState.side));
    const ability = incoming.pokemon.ability.toLowerCase();
    if (incoming.currentHp > 0 && foe.currentHp > 0) {
      if (ability === "intimidate") {
        applyStatChange(st, foe, "attack", -1, "intimidate");
      } else if (ability === "imposter") {
        performTransform(st, incoming, foe);
      }
    }
    return true;
  };

  const applyAilment = (
    st: EngineState,
    target: Combatant,
    ailment: string,
    chance: number,
    moveName: string
  ) => {
    if (target.currentHp <= 0) return;
    if (["burn", "poison", "paralysis", "sleep", "freeze"].includes(ailment)) {
      if (target.pokemon.status) return;
    }
    if (isAilmentImmune(ailment, target.pokemon, st.field)) return;
    if (chance < 100 && rng.nextInt(1, 100) > chance) return;

    if (["burn", "poison", "paralysis", "sleep", "freeze"].includes(ailment)) {
      target.pokemon.status = ailment;
      if (ailment === "sleep") target.pokemon.volatileStatuses["sleep-turns"] = rng.nextInt(1, 3);
      emit(st, {
        type: "status_apply",
        target: target.side,
        move: moveName,
        status: ailment,
        text: `${target.pokemon.name} is now ${ailment}!`,
      });
    } else if (ailment === "confusion") {
      if ((target.pokemon.volatileStatuses["confusion"] ?? 0) > 0) return;
      target.pokemon.volatileStatuses["confusion"] = rng.nextInt(2, 5);
      emit(st, {
        type: "status_apply",
        target: target.side,
        move: moveName,
        status: "confusion",
        text: `${target.pokemon.name} became confused!`,
      });
    } else if (ailment === "flinch") {
      target.pokemon.volatileStatuses["flinch"] = 1;
    } else if (ailment === "trap") {
      target.pokemon.volatileStatuses["trap"] = rng.nextInt(4, 5);
    } else {
      target.pokemon.volatileStatuses[ailment] = 1;
      emit(st, {
        type: "status_apply",
        target: target.side,
        move: moveName,
        status: ailment,
        text: `${target.pokemon.name} was afflicted with ${ailment}!`,
      });
    }
  };

  const applyProtectRetaliation = (st: EngineState, attacker: Combatant, defender: Combatant, moveName: string) => {
    const v = defender.pokemon.volatileStatuses;
    if (v["spiky-shield"] > 0 && attacker.currentHp > 0) {
      const dmg = Math.min(attacker.currentHp, Math.max(1, Math.floor(attacker.pokemon.maxHp / 8)));
      attacker.currentHp -= dmg;
      emit(st, {
        type: "damage",
        target: attacker.side,
        amount: dmg,
        text: `${attacker.pokemon.name} was hurt by Spiky Shield!`,
      });
    } else if (v["kings-shield"] > 0) {
      applyStatChange(st, attacker, "attack", -1, moveName);
    } else if (v["obstruct"] > 0) {
      applyStatChange(st, attacker, "defense", -2, moveName);
    } else if (v["silk-trap"] > 0) {
      applyStatChange(st, attacker, "speed", -1, moveName);
    } else if (v["baneful-bunker"] > 0) {
      applyAilment(st, attacker, "poison", 100, "baneful-bunker");
    } else if (v["burning-bulwark"] > 0) {
      applyAilment(st, attacker, "burn", 100, "burning-bulwark");
    }
  };

  const resolveMove = (st: EngineState, attacker: Combatant, defender: Combatant, move: EngineMove) => {
    if (attacker.currentHp <= 0 || defender.currentHp <= 0) return;

    if (move.name !== "rage") {
      delete attacker.pokemon.volatileStatuses["rage"];
    }

    const act = canActCheck(attacker.pokemon, rng);
    if (act.message) {
      emit(st, {
        type: "move_failed",
        actor: attacker.side,
        move: move.name,
        text: act.message,
      });
    }
    if (act.selfDamage) {
      attacker.currentHp = Math.max(0, attacker.currentHp - act.selfDamage);
      emit(st, {
        type: "damage",
        target: attacker.side,
        amount: act.selfDamage,
        text: `${attacker.pokemon.name} took ${act.selfDamage} confusion damage!`,
      });
      if (attacker.currentHp <= 0) {
        emit(st, { type: "faint", actor: attacker.side, text: `${attacker.pokemon.name} fainted!` });
      }
      return;
    }
    if (!act.canAct) return;

    // Deduct PP (except Struggle).
    if (move.name !== "struggle" && typeof move.currentPp === "number" && move.currentPp > 0) {
      move.currentPp -= 1;
    }

    // Taunt blocks status moves.
    if ((attacker.pokemon.volatileStatuses["taunt"] ?? 0) > 0 && move.damageClass === "status") {
      emit(st, {
        type: "move_failed",
        actor: attacker.side,
        move: move.name,
        text: `${attacker.pokemon.name} can't use status moves while taunted!`,
      });
      return;
    }

    // Soundproof blocks targeted sound moves.
    if (
      defender.pokemon.ability.toLowerCase() === "soundproof" &&
      SOUND_MOVES.has(move.name) &&
      !["heal-bell", "howl", "clangorous-soul"].includes(move.name)
    ) {
      emit(st, {
        type: "move_failed",
        actor: attacker.side,
        move: move.name,
        text: `${defender.pokemon.name}'s Soundproof blocked ${move.name}!`,
      });
      return;
    }

    // Protect check (Feint breaks protection).
    if ((defender.pokemon.volatileStatuses["protected"] ?? 0) > 0 && move.damageClass !== "status") {
      if (move.name === "feint") {
        delete defender.pokemon.volatileStatuses["protected"];
        for (const key of PROTECT_MOVES) delete defender.pokemon.volatileStatuses[key];
      } else {
        emit(st, {
          type: "move_failed",
          actor: attacker.side,
          move: move.name,
          text: `${defender.pokemon.name} protected itself!`,
        });
        applyProtectRetaliation(st, attacker, defender, move.name);
        if (attacker.currentHp <= 0) {
          emit(st, { type: "faint", actor: attacker.side, text: `${attacker.pokemon.name} fainted!` });
        }
        return;
      }
    }

    if (!accuracyCheck(move, attacker.pokemon, defender.pokemon, st.field, rng)) {
      emit(st, {
        type: "move_miss",
        actor: attacker.side,
        target: defender.side,
        move: move.name,
        text: `${attacker.pokemon.name}'s ${move.name} missed!`,
      });
      return;
    }

    // Transform.
    if (move.name === "transform") {
      performTransform(st, attacker, defender);
      return;
    }

    // Status moves.
    if (move.damageClass === "status") {
      emit(st, {
        type: "move_hit",
        actor: attacker.side,
        target: defender.side,
        move: move.name,
        text: `${attacker.pokemon.name} used ${move.name}!`,
      });
      if (PROTECT_MOVES.has(move.name)) {
        attacker.pokemon.volatileStatuses["protected"] = 1;
        attacker.pokemon.volatileStatuses[move.name] = 1;
        return;
      }
      if (move.name === "endure") {
        attacker.pokemon.volatileStatuses["endure"] = 1;
        return;
      }
      if (move.name === "substitute") {
        const cost = Math.max(1, Math.floor(attacker.pokemon.maxHp / 4));
        if (attacker.substituteHp === 0 && attacker.currentHp > cost) {
          attacker.currentHp -= cost;
          attacker.substituteHp = cost;
          emit(st, {
            type: "field_change",
            actor: attacker.side,
            status: "substitute",
            text: `${attacker.pokemon.name} put in a substitute!`,
          });
        }
        return;
      }
      if (move.name === "rest") {
        attacker.currentHp = attacker.pokemon.maxHp;
        attacker.pokemon.status = "sleep";
        attacker.pokemon.volatileStatuses["sleep-turns"] = 2;
        emit(st, {
          type: "heal",
          target: attacker.side,
          amount: attacker.pokemon.maxHp,
          text: `${attacker.pokemon.name} went to sleep and restored HP!`,
        });
        return;
      }
      if (USER_HALF_HEAL_MOVES.has(move.name)) {
        const w = st.field.weather?.name;
        let ratio = 0.5;
        if (move.name === "shore-up" && w === "sandstorm") ratio = 2 / 3;
        else if (["synthesis", "moonlight", "morning-sun"].includes(move.name)) {
          ratio = w === "sun" ? 2 / 3 : w && ["rain", "sandstorm", "hail", "snow"].includes(w) ? 0.25 : 0.5;
        }
        const restored = Math.min(Math.max(1, Math.floor(attacker.pokemon.maxHp * ratio)), attacker.pokemon.maxHp - attacker.currentHp);
        attacker.currentHp += restored;
        emit(st, {
          type: "heal",
          target: attacker.side,
          move: move.name,
          amount: restored,
          text: `${attacker.pokemon.name} restored ${restored} HP!`,
        });
        return;
      }
      if (WEATHER_MOVES[move.name]) {
        st.field.weather = { name: WEATHER_MOVES[move.name], turns: 5 };
        emit(st, { type: "weather_change", status: WEATHER_MOVES[move.name], text: `Weather changed to ${WEATHER_MOVES[move.name]}!` });
        return;
      }
      if (TERRAIN_MOVES[move.name]) {
        st.field.terrain = { name: TERRAIN_MOVES[move.name], turns: 5 };
        emit(st, { type: "field_change", status: `${TERRAIN_MOVES[move.name]}-terrain`, text: `${TERRAIN_MOVES[move.name]} Terrain began!` });
        return;
      }
      if (move.name === "reflect" || move.name === "light-screen" || move.name === "aurora-veil") {
        if (move.name === "aurora-veil" && !["hail", "snow"].includes(st.field.weather?.name ?? "")) {
          emit(st, { type: "move_failed", actor: attacker.side, move: move.name, text: "Aurora Veil failed!" });
          return;
        }
        st.field.screens[move.name] = 5;
        emit(st, { type: "field_change", status: move.name, text: `${move.name} raised!` });
        return;
      }
      if (move.name === "tailwind") {
        st.field.tailwind = 4;
        return;
      }
      if (move.name === "trick-room") {
        st.field.trickRoom = st.field.trickRoom > 0 ? 0 : 5;
        return;
      }
      if (move.name === "defog") {
        const foeSide = otherSide(st, attacker.side);
        foeSide.hazards = {};
        st.field.screens = {};
        applyStatChange(st, defender, "evasion", -1, move.name);
        return;
      }
      if (HAZARD_MAX_LAYERS[move.name] !== undefined) {
        const foeSide = otherSide(st, attacker.side);
        const cur = foeSide.hazards[move.name] ?? 0;
        if (cur < HAZARD_MAX_LAYERS[move.name]) {
          foeSide.hazards[move.name] = cur + 1;
          emit(st, { type: "field_change", target: foeSide.side, status: move.name, text: `${move.name} scattered!` });
        }
        return;
      }
      if (move.name === "leech-seed" && !defender.pokemon.types.includes("grass")) {
        defender.pokemon.volatileStatuses["leech-seed"] = 1;
        return;
      }
      if (move.name === "thunder-wave") {
        applyAilment(st, defender, "paralysis", 100, move.name);
        return;
      }
      if (move.name === "will-o-wisp") {
        applyAilment(st, defender, "burn", 100, move.name);
        return;
      }
      if (move.name === "toxic" || move.name === "poison-powder") {
        applyAilment(st, defender, "poison", 100, move.name);
        return;
      }
      if (move.name === "charge") {
        attacker.pokemon.volatileStatuses["charged"] = 2;
        return;
      }
      if (move.name === "taunt") {
        defender.pokemon.volatileStatuses["taunt"] = 3;
        return;
      }
      if (move.statChanges) {
        for (const [stat, delta] of Object.entries(move.statChanges)) {
          const target =
            move.statChangeTarget === "user"
              ? attacker
              : move.statChangeTarget === "target"
                ? defender
                : delta > 0
                  ? attacker
                  : defender;
          applyStatChange(st, target, stat, delta, move.name);
        }
      }
      if (move.ailment) {
        const chance = move.ailmentChance && move.ailmentChance > 0 ? move.ailmentChance : 100;
        applyAilment(st, defender, move.ailment, chance, move.name);
      }
      return;
    }

    // Damaging moves.
    emit(st, {
      type: "move_hit",
      actor: attacker.side,
      target: defender.side,
      move: move.name,
      text: `${attacker.pokemon.name} used ${move.name}!`,
    });

    const hits = rollHitCount(move, rng);
    let totalDamage = 0;
    let bodyDamage = 0;
    let subAbsorbedAny = false;
    const bypassSub =
      attacker.pokemon.ability.toLowerCase() === "infiltrator" || SOUND_MOVES.has(move.name);

    for (let h = 0; h < hits; h += 1) {
      if (defender.currentHp <= 0) break;
      const raw = calculateDamage({
        attacker: attacker.pokemon,
        defender: defender.pokemon,
        move,
        attackerCurrentHp: attacker.currentHp,
        defenderCurrentHp: defender.currentHp,
        rng,
        field: st.field,
      });
      if (defender.substituteHp > 0 && !bypassSub) {
        subAbsorbedAny = true;
        const absorbed = Math.min(raw, defender.substituteHp);
        defender.substituteHp -= absorbed;
        totalDamage += absorbed;
        emit(st, {
          type: "damage",
          actor: attacker.side,
          target: defender.side,
          move: move.name,
          amount: 0,
          text: `${defender.pokemon.name}'s substitute took the hit!`,
        });
      } else {
        let dmg = Math.min(defender.currentHp, raw);
        if ((defender.pokemon.volatileStatuses["endure"] ?? 0) > 0 && dmg >= defender.currentHp) {
          dmg = Math.max(0, defender.currentHp - 1);
        }
        defender.currentHp -= dmg;
        totalDamage += dmg;
        bodyDamage += dmg;
        emit(st, {
          type: "damage",
          actor: attacker.side,
          target: defender.side,
          move: move.name,
          amount: dmg,
          text: `${defender.pokemon.name} took ${dmg} damage!`,
        });
      }
    }

    if (move.moveType === "electric") delete attacker.pokemon.volatileStatuses["charged"];
    if (bodyDamage > 0 && (defender.pokemon.volatileStatuses["rage"] ?? 0) > 0 && defender.currentHp > 0) {
      applyStatChange(st, defender, "attack", 1, move.name);
    }
    if (move.name === "rage" && totalDamage > 0) {
      attacker.pokemon.volatileStatuses["rage"] = 1;
    }

    // Drain healing.
    if (totalDamage > 0 && (DRAIN_HALF_MOVES.has(move.name) || DRAIN_THREE_QUARTER_MOVES.has(move.name))) {
      const ratio = DRAIN_THREE_QUARTER_MOVES.has(move.name) ? 0.75 : 0.5;
      const heal = Math.min(Math.max(1, Math.floor(totalDamage * ratio)), attacker.pokemon.maxHp - attacker.currentHp);
      if (heal > 0) {
        attacker.currentHp += heal;
        emit(st, {
          type: "heal",
          target: attacker.side,
          move: move.name,
          amount: heal,
          text: `${attacker.pokemon.name} drained ${heal} HP!`,
        });
      }
    }

    // Recoil damage.
    const recoilFrac = RECOIL_FRACTIONS[move.name];
    if (totalDamage > 0 && recoilFrac) {
      const recoil = Math.min(attacker.currentHp, Math.max(1, Math.floor(totalDamage * recoilFrac)));
      attacker.currentHp -= recoil;
      emit(st, {
        type: "damage",
        target: attacker.side,
        move: move.name,
        amount: recoil,
        text: `${attacker.pokemon.name} took ${recoil} recoil damage!`,
      });
    }

    // Rapid Spin clears user hazards/bindings.
    if (move.name === "rapid-spin" && totalDamage > 0 && attacker.currentHp > 0) {
      sideStateOf(st, attacker.side).hazards = {};
      delete attacker.pokemon.volatileStatuses["leech-seed"];
      delete attacker.pokemon.volatileStatuses["trap"];
    }

    // Secondary effects blocked by Substitute unless self-targeting.
    if (totalDamage > 0 && !subAbsorbedAny && defender.currentHp > 0) {
      if (move.name === "syrup-bomb") {
        defender.pokemon.volatileStatuses["syrup-bomb"] = 3;
      }
      if (move.ailment && move.ailmentTarget !== "user") {
        const chance = move.ailmentChance ?? move.effectChance ?? 0;
        if (chance > 0) applyAilment(st, defender, move.ailment, chance, move.name);
      }
      if (move.statChanges && move.statChangeTarget !== "user") {
        const chance = move.effectChance ?? 100;
        if (chance >= 100 || rng.nextInt(1, 100) <= chance) {
          for (const [stat, delta] of Object.entries(move.statChanges)) {
            applyStatChange(st, defender, stat, delta, move.name);
          }
        }
      }
    }
    if (totalDamage > 0 && move.statChanges && move.statChangeTarget === "user") {
      for (const [stat, delta] of Object.entries(move.statChanges)) {
        applyStatChange(st, attacker, stat, delta, move.name);
      }
    }

    if (defender.currentHp <= 0) {
      emit(st, { type: "faint", actor: defender.side, text: `${defender.pokemon.name} fainted!` });
    }
    if (attacker.currentHp <= 0) {
      emit(st, { type: "faint", actor: attacker.side, text: `${attacker.pokemon.name} fainted!` });
    }
  };

  const applyEndOfTurn = (st: EngineState) => {
    for (const sideState of [st.player, st.opponent]) {
      const c = activeOf(sideState);
      if (c.currentHp <= 0) continue;
      if (c.pokemon.status === "burn") {
        const dmg = Math.min(c.currentHp, Math.max(1, Math.floor(c.pokemon.maxHp / 16)));
        c.currentHp -= dmg;
        emit(st, { type: "status_damage", target: c.side, status: "burn", amount: dmg, text: `${c.pokemon.name} is hurt by burn (${dmg}).` });
      } else if (c.pokemon.status === "poison") {
        const dmg = Math.min(c.currentHp, Math.max(1, Math.floor(c.pokemon.maxHp / 8)));
        c.currentHp -= dmg;
        emit(st, { type: "status_damage", target: c.side, status: "poison", amount: dmg, text: `${c.pokemon.name} is hurt by poison (${dmg}).` });
      }
      if (c.currentHp > 0 && (c.pokemon.volatileStatuses["leech-seed"] ?? 0) > 0) {
        const foe = activeOf(otherSide(st, c.side));
        const dmg = Math.min(c.currentHp, Math.max(1, Math.floor(c.pokemon.maxHp / 8)));
        c.currentHp -= dmg;
        emit(st, { type: "status_damage", target: c.side, status: "leech-seed", amount: dmg, text: `${c.pokemon.name} lost ${dmg} HP to Leech Seed.` });
        const heal = Math.min(dmg, foe.pokemon.maxHp - foe.currentHp);
        if (heal > 0) {
          foe.currentHp += heal;
          emit(st, { type: "heal", target: foe.side, amount: heal, text: `${foe.pokemon.name} absorbed ${heal} HP.` });
        }
      }
      if (c.currentHp > 0 && (c.pokemon.volatileStatuses["syrup-bomb"] ?? 0) > 0) {
        applyStatChange(st, c, "speed", -1, "syrup-bomb");
        c.pokemon.volatileStatuses["syrup-bomb"] -= 1;
        if (c.pokemon.volatileStatuses["syrup-bomb"] <= 0) delete c.pokemon.volatileStatuses["syrup-bomb"];
      }
      if (c.currentHp > 0 && st.field.weather?.name === "sandstorm" && !c.pokemon.types.some((t) => ["rock", "ground", "steel"].includes(t))) {
        const dmg = Math.min(c.currentHp, Math.max(1, Math.floor(c.pokemon.maxHp / 16)));
        c.currentHp -= dmg;
        emit(st, { type: "status_damage", target: c.side, status: "sandstorm", amount: dmg, text: `${c.pokemon.name} was buffeted by sandstorm (${dmg}).` });
      } else if (c.currentHp > 0 && st.field.weather?.name === "hail" && !c.pokemon.types.includes("ice")) {
        const dmg = Math.min(c.currentHp, Math.max(1, Math.floor(c.pokemon.maxHp / 16)));
        c.currentHp -= dmg;
        emit(st, { type: "status_damage", target: c.side, status: "hail", amount: dmg, text: `${c.pokemon.name} was hurt by hail (${dmg}).` });
      }
      if (c.currentHp > 0 && st.field.terrain?.name === "grassy" && isGrounded(c.pokemon)) {
        const heal = Math.min(Math.max(1, Math.floor(c.pokemon.maxHp / 16)), c.pokemon.maxHp - c.currentHp);
        if (heal > 0) {
          c.currentHp += heal;
          emit(st, { type: "heal", target: c.side, amount: heal, text: `${c.pokemon.name} restored ${heal} HP from Grassy Terrain.` });
        }
      }
      if (c.currentHp <= 0) {
        emit(st, { type: "faint", actor: c.side, text: `${c.pokemon.name} fainted!` });
      }
      delete c.pokemon.volatileStatuses["protected"];
      for (const key of PROTECT_MOVES) delete c.pokemon.volatileStatuses[key];
      delete c.pokemon.volatileStatuses["endure"];
      delete c.pokemon.volatileStatuses["flinch"];
      for (const key of ["taunt", "charged"]) {
        if ((c.pokemon.volatileStatuses[key] ?? 0) > 0) {
          c.pokemon.volatileStatuses[key] -= 1;
          if (c.pokemon.volatileStatuses[key] <= 0) delete c.pokemon.volatileStatuses[key];
        }
      }
    }

    if (st.field.weather) {
      st.field.weather.turns -= 1;
      if (st.field.weather.turns <= 0) st.field.weather = null;
    }
    if (st.field.terrain) {
      st.field.terrain.turns -= 1;
      if (st.field.terrain.turns <= 0) st.field.terrain = null;
    }
    if (st.field.tailwind > 0) st.field.tailwind -= 1;
    if (st.field.trickRoom > 0) st.field.trickRoom -= 1;
    if (st.field.wonderRoom > 0) st.field.wonderRoom -= 1;
    if (st.field.luckyChant > 0) st.field.luckyChant -= 1;
    for (const k of Object.keys(st.field.screens)) {
      st.field.screens[k] -= 1;
      if (st.field.screens[k] <= 0) delete st.field.screens[k];
    }
  };

  const checkPostTurnOutcome = (st: EngineState): boolean => {
    const pActive = activeOf(st.player);
    const oActive = activeOf(st.opponent);
    const pAlive = aliveReserveIndices(st.player);
    const oAlive = aliveReserveIndices(st.opponent);

    if (oActive.currentHp <= 0) {
      if (oAlive.length === 0) {
        st.winner = "player";
        st.status = "finished";
        emit(st, { type: "battle_end", text: `${pActive.pokemon.name} wins!` });
        return true;
      }
      const nextOpp = pickAiSwitch(
        aliveReserveIndices(st.opponent).map((idx) => ({
          index: idx,
          view: st.opponent.party[idx],
        })),
        pActive,
        aiDifficulty
      );
      if (nextOpp !== null) performSwitch(st, st.opponent, nextOpp);
    }

    if (pActive.currentHp <= 0) {
      if (pAlive.length === 0) {
        st.winner = "opponent";
        st.status = "finished";
        emit(st, { type: "battle_end", text: `${activeOf(st.opponent).pokemon.name} wins!` });
        return true;
      }
      st.status = "waiting_for_switch";
      emit(st, { type: "turn_end", text: `Choose a Pokémon to send out!` });
      return true;
    }

    st.status = "waiting_for_action";
    return false;
  };

  const execute = (command: PlayerCommand): BattleEvent[] => {
    if (!state) return [];
    if (state.winner || state.status === "finished") return [];
    const st = state;

    if (command.kind === "switch") {
      if (st.status === "waiting_for_switch") {
        if (!performSwitch(st, st.player, command.targetIndex)) return [];
        st.status = "waiting_for_action";
        return [...st.events];
      }
      // Manual switch consumes the player's turn; opponent still acts.
      st.turnCount += 1;
      if (!performSwitch(st, st.player, command.targetIndex)) {
        st.turnCount -= 1;
        return [];
      }
      const oppActive = activeOf(st.opponent);
      const pActive = activeOf(st.player);
      const oppMove = pickAiMove(
        oppActive,
        pActive,
        st.field,
        st.player.hazards,
        aiDifficulty,
        rng
      );
      resolveMove(st, oppActive, pActive, oppMove);
      if (!checkPostTurnOutcome(st)) {
        applyEndOfTurn(st);
        if (!checkPostTurnOutcome(st)) {
          emit(st, { type: "turn_end", text: `Turn ${st.turnCount} ended.` });
        }
      }
      return [...st.events];
    }

    // Move command is illegal while forced to switch.
    if (st.status === "waiting_for_switch") return [];

    st.turnCount += 1;
    const pActive = activeOf(st.player);
    const oActive = activeOf(st.opponent);
    const usablePlayer = pActive.moves.filter((m) => (m.currentPp ?? m.pp ?? 1) > 0);
    const playerMove =
      usablePlayer.length === 0
        ? createStruggleMove()
        : (pActive.moves[command.moveIndex] && (pActive.moves[command.moveIndex].currentPp ?? pActive.moves[command.moveIndex].pp ?? 1) > 0)
          ? pActive.moves[command.moveIndex]
          : usablePlayer[0];
    const pickOpponent = (): EngineMove => {
      if (aiDifficulty === "mcts" && opponentMovePicker) {
        const chosenIdx = opponentMovePicker({
          battle_id: st.battleId,
          status: st.status,
          mode: st.mode,
          turn_count: st.turnCount,
          winner: st.winner,
          player_idx: st.player.activeIdx,
          opponent_idx: st.opponent.activeIdx,
          player_team: st.player.party.map(combatantToEntry),
          opponent_team: st.opponent.party.map(combatantToEntry),
          events: [],
          last_sequence: st.nextSequence - 1,
        });
        if (chosenIdx !== null && oActive.moves[chosenIdx] && (oActive.moves[chosenIdx].currentPp ?? oActive.moves[chosenIdx].pp ?? 1) > 0) {
          return oActive.moves[chosenIdx];
        }
      }
      return pickAiMove(
        oActive,
        pActive,
        st.field,
        st.player.hazards,
        aiDifficulty === "mcts" ? "expert" : aiDifficulty,
        rng
      );
    };
    const opponentMove = pickOpponent();

    const pPri = effectiveMovePriority(playerMove, pActive.pokemon, st.field);
    const oPri = effectiveMovePriority(opponentMove, oActive.pokemon, st.field);
    let playerFirst: boolean;
    if (pPri !== oPri) {
      playerFirst = pPri > oPri;
    } else {
      const pSpd = effectiveSpeed(pActive, st.field);
      const oSpd = effectiveSpeed(oActive, st.field);
      playerFirst = st.field.trickRoom > 0 ? pSpd <= oSpd : pSpd >= oSpd;
    }

    if (playerFirst) {
      resolveMove(st, pActive, oActive, playerMove);
      if (activeOf(st.player).currentHp > 0 && activeOf(st.opponent).currentHp > 0) {
        resolveMove(st, activeOf(st.opponent), activeOf(st.player), opponentMove);
      }
    } else {
      resolveMove(st, oActive, pActive, opponentMove);
      if (activeOf(st.player).currentHp > 0 && activeOf(st.opponent).currentHp > 0) {
        resolveMove(st, activeOf(st.player), activeOf(st.opponent), playerMove);
      }
    }

    if (!checkPostTurnOutcome(st)) {
      applyEndOfTurn(st);
      if (!checkPostTurnOutcome(st)) {
        emit(st, { type: "turn_end", text: `Turn ${st.turnCount} ended.` });
      }
    }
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
        player_idx: state.player.activeIdx,
        opponent_idx: state.opponent.activeIdx,
        player_team: state.player.party.map(combatantToEntry),
        opponent_team: state.opponent.party.map(combatantToEntry),
        events: [...state.events],
        last_sequence: state.nextSequence - 1,
        environment: serializeField(state.field),
      };
    },
    restore(snapshot: BattleSnapshot): void {
      state = snapshotToEngineState(snapshot);
    },
    setAiDifficulty(d: AiDifficulty): void {
      aiDifficulty = d;
    },
    setOpponentMovePicker(fn: ((snapshot: BattleSnapshot) => number | null) | null): void {
      opponentMovePicker = fn;
    },
  };
}
