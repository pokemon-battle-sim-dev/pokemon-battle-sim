// Local battle demo (browser-first runtime proof of concept).
//
// Runs a single-player battle entirely in the browser using the slice-2 local
// engine — no FastAPI, no network. It exists to demonstrate that battle
// execution, state, and events can run client-side while the FastAPI backend
// remains available for the full multiplayer/cloud path.

import { useEffect, useMemo, useState } from "react";
import { createBattleEngine } from "../battle/engine/battleEngine";
import type { BattleSnapshot } from "../battle/runtime/contracts";
import type { BattleEvent, TeamEntryInput } from "../types";
import { getPokemonSprite } from "../utils/pokemonAssets";
import { createLocalStore } from "../data/localStore";
import { useTeamBuilder } from "../store/teamBuilder";

// A small built-in opponent pool: local, versioned "essential data" so a local
// battle can start offline without any backend build step.
const OPPONENT_POOL = [
  {
    name: "charmander",
    types: ["fire"],
    stats: { hp: 160, attack: 100, defense: 90, sp_attack: 120, sp_defense: 100, speed: 130 },
    moves: [
      { name: "ember", power: 40, moveType: "fire", damageClass: "special" },
      { name: "scratch", power: 40, moveType: "normal", damageClass: "physical" },
    ],
  },
  {
    name: "squirtle",
    types: ["water"],
    stats: { hp: 170, attack: 100, defense: 130, sp_attack: 100, sp_defense: 120, speed: 90 },
    moves: [
      { name: "water-gun", power: 40, moveType: "water", damageClass: "special" },
      { name: "tackle", power: 40, moveType: "normal", damageClass: "physical" },
    ],
  },
] as const;

function makePokemon(
  name: string,
  types: string[],
  stats: Record<string, number>,
  moves: Array<{ name: string; power: number; moveType: string; damageClass: string }>
): TeamEntryInput {
  return {
    id: crypto.randomUUID(),
    pokemon: {
      name,
      level: 50,
      types,
      ability: "none",
      stats,
      max_hp: stats.hp,
      current_hp: stats.hp,
      moves,
      nickname: null,
      nature: "hardy",
      base_stats: stats,
      weight: 60,
      sprite_url: null,
      status: null,
    } as never,
  };
}

function makeInitialSnapshot(playerTeam: TeamEntryInput[] = []): BattleSnapshot {
  const player = playerTeam[0] ?? makePokemon(
    "pikachu",
    ["electric"],
    { hp: 180, attack: 110, defense: 80, sp_attack: 100, sp_defense: 90, speed: 140 },
    [
      { name: "thunder-shock", power: 40, moveType: "electric", damageClass: "special" },
      { name: "quick-attack", power: 40, moveType: "normal", damageClass: "physical" },
    ]
  );
  const opp = OPPONENT_POOL[0];
  const opponent = makePokemon(opp.name, [...opp.types], { ...opp.stats }, [...opp.moves]);
  return {
    battle_id: `local-${crypto.randomUUID()}`,
    status: "waiting_for_action",
    mode: "normal",
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: [player],
    opponent_team: [opponent],
    events: [],
    last_sequence: -1,
  };
}

export function LocalBattlePage({ onExit }: { onExit: () => void }) {
  const { team } = useTeamBuilder();
  const engine = useMemo(() => createBattleEngine(1234), []);
  const store = useMemo(() => createLocalStore(), []);
  const [snapshot, setSnapshot] = useState<BattleSnapshot>(() => {
    const snap = makeInitialSnapshot(team);
    engine.load(snap);
    return snap;
  });

  const player = snapshot.player_team[0];
  const opponent = snapshot.opponent_team[0];

  // Persist the battle result locally once a winner is decided.
  useEffect(() => {
    if (snapshot.winner) {
      void store.saveResult({
        endedAt: Date.now(),
        winner: snapshot.winner,
        turnCount: snapshot.turn_count,
        snapshot,
      });
    }
  }, [snapshot.winner, snapshot, store]);

  const act = (moveIndex: number) => {
    const events = engine.execute({ kind: "move", moveIndex });
    setSnapshot(engine.snapshot());
    return events;
  };

  const reset = () => {
    const snap = makeInitialSnapshot(team);
    engine.load(snap);
    setSnapshot(snap);
  };

  const playerHp = snapshot.events.length
    ? (snapshot.events[snapshot.events.length - 1].hp_player ?? player.pokemon.max_hp)
    : (player.pokemon as unknown as { max_hp: number }).max_hp;
  const opponentHp = snapshot.events.length
    ? (snapshot.events[snapshot.events.length - 1].hp_opponent ?? opponent.pokemon.max_hp)
    : (opponent.pokemon as unknown as { max_hp: number }).max_hp;

  const finished = snapshot.winner != null;

  const lastEvents: BattleEvent[] = snapshot.events.filter((e) => e.turn === snapshot.turn_count);

  return (
    <div className="app" id="local-battle">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h2 style={{ fontSize: 15, fontWeight: 500 }}>Local battle demo (no backend)</h2>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="nav-btn nav-btn-secondary" onClick={reset}>Reset</button>
          <button className="nav-btn nav-btn-secondary" onClick={onExit}>Exit</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Opponent */}
        <div className="fighter-hud fighter-hud-enemy" style={{ textAlign: "center" }}>
          <img src={getPokemonSprite(opponent.pokemon.name as never, "front")} alt="" style={{ height: 120 }} onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
          <div style={{ fontSize: 13 }}>{String(opponent.pokemon.name)}</div>
          <div style={{ fontSize: 13 }}>HP {opponentHp} / {(opponent.pokemon as unknown as { max_hp: number }).max_hp}</div>
        </div>
        {/* Player */}
        <div className="fighter-hud fighter-hud-player" style={{ textAlign: "center" }}>
          <img src={getPokemonSprite(player.pokemon.name as never, "back")} alt="" style={{ height: 120 }} onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
          <div style={{ fontSize: 13 }}>{String(player.pokemon.name)}</div>
          <div style={{ fontSize: 13 }}>HP {playerHp} / {(player.pokemon as unknown as { max_hp: number }).max_hp}</div>
        </div>
      </div>

      {finished ? (
        <div className="banner" style={{ marginTop: 12, padding: 12, fontSize: 14 }}>
          Winner: <b>{snapshot.winner}</b> — <button className="nav-btn nav-btn-primary" onClick={reset}>Play again</button>
        </div>
      ) : (
        <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
          {((player.pokemon as unknown as { moves?: Array<{ name: string }> }).moves ?? []).map((m, i) => (
            <button key={m.name} className="nav-btn nav-btn-primary" onClick={() => act(i)}>
              {m.name}
            </button>
          ))}
        </div>
      )}

      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Battle log</div>
        {lastEvents.length === 0 && <div style={{ fontSize: 13, opacity: 0.6 }}>Choose a move to begin.</div>}
        {lastEvents.map((e) => (
          <div key={e.sequence} style={{ fontSize: 13, lineHeight: 1.6 }}>
            #{e.sequence} [{e.type}] {e.text}
          </div>
        ))}
      </div>
    </div>
  );
}
