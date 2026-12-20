// Pure snapshot/combatant/field conversion & speed helpers extracted from `battleEngine.ts`.

import type { TeamEntryInput } from "../../types";
import type { EngineMove, EnginePokemon } from "./damage";
import { createStruggleMove, emptyField, type FieldState } from "./moveEffects";
import { stageMultiplier } from "./typeChart";
import type { Combatant, Side, SideState } from "./engineTypes";

export function toCombatant(side: Side, entry: TeamEntryInput): Combatant {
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

export function combatantToEntry(c: Combatant): TeamEntryInput {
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

export function effectiveSpeed(c: Combatant, field: FieldState): number {
  let speed = c.pokemon.stats.speed * stageMultiplier(c.pokemon.statStages["speed"] ?? 0);
  if (c.pokemon.status === "paralysis") speed *= 0.5;
  if (field.tailwind > 0) speed *= 2;
  return speed;
}

export function aliveReserveIndices(sideState: SideState): number[] {
  const out: number[] = [];
  for (let i = 0; i < sideState.party.length; i += 1) {
    if (i !== sideState.activeIdx && sideState.party[i].currentHp > 0) out.push(i);
  }
  return out;
}

export function serializeField(field: FieldState): Record<string, unknown> {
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

export function deserializeField(env?: Record<string, unknown>): FieldState {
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
