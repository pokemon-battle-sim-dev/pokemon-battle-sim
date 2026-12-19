// Local battle arena (browser-first deterministic runtime).
//
// Shares the exact same BattleHeader, BattleEnvironment, BattleScene,
// ActionSelector, RecentBattle, BattleLog, playback controller, and WAAPI
// animation runtime as the FastAPI-backed BattlePage — executing turn rules
// locally in TypeScript with zero network dependency.

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createBattleEngine } from "../battle/engine/battleEngine";
import type { AiDifficulty } from "../battle/engine/ai";
import { analyzePositionMcts } from "../battle/engine/mcts";
import { buildDefaultOpponentTeam } from "../battle/engine/teamSetup";
import type { BattleSnapshot } from "../battle/runtime/contracts";
import type {
  BattleEvent,
  BattleStateResponse,
  MoveInfo,
  TeamEntryInput,
  TeamMemberInfo,
} from "../types";
import { createLocalStore } from "../data/localStore";
import { useTeamBuilder } from "../store/teamBuilder";
import { useBattlePlayback } from "../hooks/useBattlePlayback";
import { useBattleAnimations } from "../hooks/useBattleAnimations";
import { initialPresentation, mergeActive } from "../utils/presentation";
import { titleCase } from "../utils/format";
import { BattleHeader } from "../components/battle/BattleHeader";
import { BattleEnvironment } from "../components/battle/BattleEnvironment";
import { BattleScene } from "../components/battle/BattleScene";
import { BattleSummaryPanel } from "../components/battle/BattleSummaryPanel";
import { TurnInfo } from "../components/battle/TurnInfo";
import { ActionSelector } from "../components/battle/ActionSelector";
import { SwitchSelector } from "../components/battle/SwitchSelector";
import { RecentBattle } from "../components/battle/RecentBattle";
import { BattleLog } from "../components/battle/BattleLog";

interface LocalMoveSpec {
  name: string;
  power: number;
  move_type: string;
  damage_class: "physical" | "special" | "status";
  accuracy: number;
  pp: number;
}

interface LocalPreset {
  name: string;
  types: string[];
  ability: string;
  stats: { hp: number; attack: number; defense: number; sp_attack: number; sp_defense: number; speed: number };
  moves: LocalMoveSpec[];
}

const OPPONENT_PRESETS: LocalPreset[] = [
  {
    name: "charizard",
    types: ["fire", "flying"],
    ability: "blaze",
    stats: { hp: 165, attack: 105, defense: 98, sp_attack: 132, sp_defense: 105, speed: 120 },
    moves: [
      { name: "flamethrower", power: 90, move_type: "fire", damage_class: "special", accuracy: 100, pp: 15 },
      { name: "air-slash", power: 75, move_type: "flying", damage_class: "special", accuracy: 95, pp: 15 },
    ],
  },
  {
    name: "squirtle",
    types: ["water"],
    ability: "torrent",
    stats: { hp: 170, attack: 90, defense: 120, sp_attack: 105, sp_defense: 118, speed: 85 },
    moves: [
      { name: "water-pulse", power: 60, move_type: "water", damage_class: "special", accuracy: 100, pp: 20 },
      { name: "tackle", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 35 },
    ],
  },
  {
    name: "bulbasaur",
    types: ["grass", "poison"],
    ability: "overgrow",
    stats: { hp: 172, attack: 95, defense: 95, sp_attack: 118, sp_defense: 115, speed: 88 },
    moves: [
      { name: "razor-leaf", power: 55, move_type: "grass", damage_class: "physical", accuracy: 95, pp: 25 },
      { name: "sludge", power: 65, move_type: "poison", damage_class: "special", accuracy: 100, pp: 20 },
    ],
  },
  {
    name: "gengar",
    types: ["ghost", "poison"],
    ability: "levitate",
    stats: { hp: 155, attack: 85, defense: 82, sp_attack: 145, sp_defense: 98, speed: 128 },
    moves: [
      { name: "shadow-ball", power: 80, move_type: "ghost", damage_class: "special", accuracy: 100, pp: 15 },
      { name: "sludge-bomb", power: 90, move_type: "poison", damage_class: "special", accuracy: 100, pp: 10 },
    ],
  },
];

const DEFAULT_PLAYER: LocalPreset = {
  name: "pikachu",
  types: ["electric"],
  ability: "static",
  stats: { hp: 162, attack: 112, defense: 82, sp_attack: 118, sp_defense: 95, speed: 138 },
  moves: [
    { name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15 },
    { name: "quick-attack", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 30 },
    { name: "iron-tail", power: 100, move_type: "steel", damage_class: "physical", accuracy: 75, pp: 15 },
    { name: "thunder-wave", power: 0, move_type: "electric", damage_class: "status", accuracy: 90, pp: 20 },
  ],
};

function makeTeamEntry(preset: LocalPreset): TeamEntryInput {
  return {
    id: crypto.randomUUID(),
    pokemon: {
      name: preset.name,
      level: 50,
      types: [...preset.types],
      ability: preset.ability,
      stats: { ...preset.stats },
      max_hp: preset.stats.hp,
      current_hp: preset.stats.hp,
      moves: preset.moves.map((m) => ({
        name: m.name,
        power: m.power,
        accuracy: m.accuracy,
        pp: m.pp,
        current_pp: m.pp,
        move_type: m.move_type,
        damage_class: m.damage_class,
        effect_chance: null,
        effect_entries: [],
        priority: m.name === "quick-attack" ? 1 : 0,
      })),
      nickname: null,
      nature: "hardy",
      base_stats: { ...preset.stats },
      weight: 60,
      sprite_url: null,
      status: null,
    },
  };
}

function makeInitialSnapshot(
  playerTeam: TeamEntryInput[],
  customOpponentTeam: TeamEntryInput[],
  opponentPresetIdx: number,
  mode: "fast" | "normal"
): BattleSnapshot {
  const playerEntries =
    playerTeam.length > 0
      ? playerTeam
      : [
          makeTeamEntry(DEFAULT_PLAYER),
          makeTeamEntry(OPPONENT_PRESETS[2]),
          makeTeamEntry(OPPONENT_PRESETS[1]),
        ];
  const opponentEntries = buildDefaultOpponentTeam(
    playerEntries,
    OPPONENT_PRESETS,
    opponentPresetIdx,
    customOpponentTeam,
    makeTeamEntry
  );
  return {
    battle_id: `local-${crypto.randomUUID()}`,
    status: "waiting_for_action",
    mode,
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: playerEntries,
    opponent_team: opponentEntries,
    events: [],
    last_sequence: -1,
    environment: {},
  };
}

function toMemberInfo(entry: TeamEntryInput, override?: Partial<TeamMemberInfo>): TeamMemberInfo {
  const p = entry.pokemon;
  const currentHp = override?.current_hp ?? p.current_hp ?? p.max_hp;
  const moves: MoveInfo[] = (p.moves ?? []).map((m) => ({
    name: m.name,
    current_pp: m.current_pp ?? m.pp ?? 15,
    pp: m.pp ?? 15,
    move_type: m.move_type ?? "normal",
    power: m.power ?? 0,
    accuracy: m.accuracy ?? 100,
    damage_class: m.damage_class ?? "physical",
    effect_chance: m.effect_chance ?? null,
    effect_entries: m.effect_entries ?? [],
    priority: m.priority ?? 0,
    ailment: m.ailment ?? null,
    ailment_chance: null,
    stat_changes: m.stat_changes ?? {},
  }));
  const transformedInto = override?.transformed_into ?? (p as unknown as { transformed_into?: string | null }).transformed_into ?? null;
  return {
    id: entry.id,
    name: p.name,
    species: override?.species ?? transformedInto ?? p.name,
    transformed_into: transformedInto,
    level: p.level ?? 50,
    ability: p.ability ?? "none",
    current_hp: currentHp,
    max_hp: p.max_hp,
    fainted: currentHp <= 0,
    status: override?.status ?? p.status ?? null,
    types: p.types ?? ["normal"],
    stat_stages: override?.stat_stages ?? (p as unknown as { stat_stages?: Record<string, number> }).stat_stages ?? {},
    substitute_hp: override?.substitute_hp ?? (p as unknown as { substitute_hp?: number }).substitute_hp ?? 0,
    volatile_statuses: override?.volatile_statuses ?? (p as unknown as { volatile_statuses?: Record<string, number> }).volatile_statuses ?? {},
    moves,
  };
}

function buildStateResponse(snapshot: BattleSnapshot, mode: "fast" | "normal"): BattleStateResponse {
  const last = snapshot.events[snapshot.events.length - 1];
  const playerTeam = snapshot.player_team.map((entry, idx) =>
    idx === snapshot.player_idx
      ? toMemberInfo(entry, {
          current_hp: last?.hp_player ?? entry.pokemon.current_hp ?? entry.pokemon.max_hp,
          species: last?.species_player ?? undefined,
          status: last?.status_player ?? entry.pokemon.status ?? null,
          stat_stages: last?.stat_player ?? undefined,
          volatile_statuses: last?.volatile_status_player ?? undefined,
          substitute_hp: last?.substitute_hp_player ?? undefined,
        })
      : toMemberInfo(entry)
  );
  const opponentTeam = snapshot.opponent_team.map((entry, idx) =>
    idx === snapshot.opponent_idx
      ? toMemberInfo(entry, {
          current_hp: last?.hp_opponent ?? entry.pokemon.current_hp ?? entry.pokemon.max_hp,
          species: last?.species_opponent ?? undefined,
          status: last?.status_opponent ?? entry.pokemon.status ?? null,
          stat_stages: last?.stat_opponent ?? undefined,
          volatile_statuses: last?.volatile_status_opponent ?? undefined,
          substitute_hp: last?.substitute_hp_opponent ?? undefined,
        })
      : toMemberInfo(entry)
  );
  const playerActive = playerTeam[snapshot.player_idx] ?? playerTeam[0];
  const opponentActive = opponentTeam[snapshot.opponent_idx] ?? opponentTeam[0];
  const needsSwitch = snapshot.status === "waiting_for_switch";
  const hasAliveReserve = playerTeam.some((m, i) => i !== snapshot.player_idx && !m.fainted);

  return {
    battle_id: snapshot.battle_id,
    status: snapshot.status,
    mode,
    turn_count: snapshot.turn_count,
    winner: snapshot.winner,
    player_idx: snapshot.player_idx,
    opponent_idx: snapshot.opponent_idx,
    needs_switch: needsSwitch,
    available_actions: {
      move: !snapshot.winner && !needsSwitch,
      switch: !snapshot.winner && hasAliveReserve,
      needs_switch: needsSwitch,
      finished: Boolean(snapshot.winner),
    },
    environment: snapshot.environment ?? {},
    player_team: playerTeam,
    opponent_team: opponentTeam,
    player_active: playerActive,
    opponent_active: opponentActive,
  };
}

export function LocalBattlePage({
  typeChart,
  onExit,
}: {
  typeChart?: Record<string, Record<string, number>>;
  onExit: () => void;
}) {
  const { t } = useTranslation();
  const { team, opponentTeam: customOpponentTeam } = useTeamBuilder();
  const engine = useMemo(() => createBattleEngine(1234), []);
  const store = useMemo(() => createLocalStore(), []);

  const [opponentIdx, setOpponentIdx] = useState(0);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>("normal");
  const [coachMode, setCoachMode] = useState(false);
  const [mode, setMode] = useState<"fast" | "normal">("normal");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    engine.setOpponentMovePicker((snap) =>
      analyzePositionMcts(snap, {
        perspective: "opponent",
        iterations: 48,
        maxDepth: 2,
        seed: 2026 + snap.turn_count * 31,
      }).bestMoveIndex
    );
  }, [engine]);

  const handleDifficultyChange = (next: AiDifficulty) => {
    setAiDifficulty(next);
    engine.setAiDifficulty(next);
  };

  const [snapshot, setSnapshot] = useState<BattleSnapshot>(() => {
    const snap = makeInitialSnapshot(team, customOpponentTeam, 0, "normal");
    engine.load(snap);
    return snap;
  });

  const {
    recent,
    playing,
    activeEvent,
    presentation,
    beginTurn,
    flush,
    reset: resetPlayback,
    syncPresentation,
  } = useBattlePlayback();

  const enemySpriteRef = useRef<HTMLDivElement>(null);
  const playerSpriteRef = useRef<HTMLDivElement>(null);
  const arenaRef = useRef<HTMLElement>(null);

  const state = useMemo(() => buildStateResponse(snapshot, mode), [snapshot, mode]);

  useEffect(() => {
    syncPresentation(initialPresentation(state));
  }, [state, syncPresentation]);

  const opponentMember = presentation
    ? mergeActive(state.opponent_active, state.opponent_team, presentation.opponent)
    : state.opponent_active;
  const playerMember = presentation
    ? mergeActive(state.player_active, state.player_team, presentation.player)
    : state.player_active;

  useBattleAnimations(
    activeEvent,
    { enemy: enemySpriteRef, player: playerSpriteRef },
    {
      player: playerMember.moves,
      opponent: opponentMember.moves,
    }
  );

  const prevShakeSeq = useRef<number | null>(null);
  useEffect(() => {
    const ev = activeEvent;
    if (!ev || (ev.type !== "damage" && ev.type !== "move_hit")) return;
    if (prevShakeSeq.current === ev.sequence) return;
    prevShakeSeq.current = ev.sequence;
    const el = arenaRef.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    el.animate(
      [
        { transform: "translate(0, 0)" },
        { transform: "translate(-4px, 2px)", offset: 0.2 },
        { transform: "translate(4px, -2px)", offset: 0.4 },
        { transform: "translate(-3px, -2px)", offset: 0.6 },
        { transform: "translate(3px, 2px)", offset: 0.8 },
        { transform: "translate(0, 0)" },
      ],
      { duration: 380, easing: "ease" }
    );
  }, [activeEvent]);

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
    if (busy || snapshot.winner || snapshot.status === "waiting_for_switch") return;
    const prevCount = snapshot.events.length;
    const base = initialPresentation(state);
    const allEvents: BattleEvent[] = engine.execute({ kind: "move", moveIndex });
    const turnEvents = allEvents.slice(prevCount);
    const nextSnap = engine.snapshot();
    setSnapshot(nextSnap);

    if (mode === "normal" && turnEvents.length > 0) {
      setBusy(true);
      beginTurn(turnEvents, "normal", base, () => {
        setBusy(false);
      });
    } else if (turnEvents.length > 0) {
      beginTurn(turnEvents, "fast", base);
    }
  };

  const switchTo = (targetIndex: number) => {
    if (busy || snapshot.winner) return;
    const prevCount = snapshot.events.length;
    const base = initialPresentation(state);
    const allEvents: BattleEvent[] = engine.execute({ kind: "switch", targetIndex });
    const turnEvents = allEvents.slice(prevCount);
    if (turnEvents.length === 0) return;
    const nextSnap = engine.snapshot();
    setSnapshot(nextSnap);

    if (mode === "normal") {
      setBusy(true);
      beginTurn(turnEvents, "normal", base, () => {
        setBusy(false);
      });
    } else {
      beginTurn(turnEvents, "fast", base);
    }
  };

  const resetWithOpponent = (nextOppIdx: number) => {
    resetPlayback();
    setBusy(false);
    setOpponentIdx(nextOppIdx);
    const snap = makeInitialSnapshot(team, customOpponentTeam, nextOppIdx, mode);
    engine.load(snap);
    setSnapshot(snap);
  };

  const handleModeChange = (nextMode: "fast" | "normal") => {
    if (nextMode === "fast" && playing) {
      flush();
      setBusy(false);
    }
    setMode(nextMode);
  };

  const finished = !playing && snapshot.winner != null;
  const needsSwitch = !playing && state.needs_switch && !finished;
  const weatherObj = state.environment?.weather as { name?: string } | undefined;
  const coachAnalysis = useMemo(() => {
    if (!coachMode || snapshot.winner || snapshot.status === "waiting_for_switch") return null;
    return analyzePositionMcts(snapshot, {
      perspective: "player",
      iterations: 64,
      maxDepth: 3,
      seed: 1000 + snapshot.turn_count * 17,
    });
  }, [coachMode, snapshot]);
  const playerWinPct = coachAnalysis ? Math.round(coachAnalysis.currentWinRate * 100) : 50;

  return (
    <div className="app" id="local-battle">
      <BattleHeader
        mode={mode}
        isLocal
        onModeChange={handleModeChange}
        onReset={() => resetWithOpponent(opponentIdx)}
        onExit={onExit}
      />

      <div className="match-strip">
        <div className="match-kind">
          <span className="live-indicator" aria-hidden="true" />
          <div>
            <b>{t("battle.singleMatch")}</b>
            <small>{t("battle.localMatchMeta")}</small>
          </div>
        </div>
        <div className="strip-divider" aria-hidden="true" />
        <BattleEnvironment environment={state.environment} />

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto", flexWrap: "wrap" }}>
          <label className="muted" style={{ fontSize: "0.78rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span>AI:</span>
            <select
              value={aiDifficulty}
              onChange={(e) => handleDifficultyChange(e.target.value as AiDifficulty)}
              style={{ padding: "5px 10px", fontSize: "0.8rem" }}
            >
              <option value="easy">Easy</option>
              <option value="normal">Normal</option>
              <option value="hard">Hard</option>
              <option value="expert">Expert</option>
              <option value="mcts">MCTS</option>
            </select>
          </label>
          <button
            type="button"
            className={`nav-btn ${coachMode ? "nav-btn-primary" : "nav-btn-secondary"}`}
            style={{ padding: "5px 10px", fontSize: "0.78rem" }}
            onClick={() => setCoachMode((v) => !v)}
          >
            {coachMode ? "MCTS Coach: ON" : "MCTS Coach"}
          </button>
          <label className="muted" style={{ fontSize: "0.78rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span>{t("battle.localOpponentPick")}:</span>
            <select
              value={opponentIdx}
              onChange={(e) => resetWithOpponent(Number(e.target.value))}
              style={{ padding: "5px 10px", fontSize: "0.8rem" }}
            >
              {OPPONENT_PRESETS.map((op, i) => (
                <option key={op.name} value={i}>
                  {titleCase(op.name)}
                </option>
              ))}
            </select>
          </label>
          <div className="turn-counter" style={{ marginLeft: 0 }}>
            <small>{t("battle.turnBadge")}</small>
            <b>{snapshot.turn_count}</b>
          </div>
        </div>
      </div>

      {coachAnalysis && (
        <div className="coach-winrate-bar" role="status" aria-live="polite">
          <span className="coach-side player">YOU {playerWinPct}%</span>
          <div className="coach-track">
            <div className="coach-fill" style={{ width: `${playerWinPct}%` }} />
          </div>
          <span className="coach-side opp">FOE {100 - playerWinPct}%</span>
        </div>
      )}

      <BattleScene
        opponentMember={opponentMember}
        playerMember={playerMember}
        opponentTeam={state.opponent_team}
        playerTeam={state.player_team}
        weather={weatherObj?.name}
        activeEvent={activeEvent}
        enemySpriteRef={enemySpriteRef}
        playerSpriteRef={playerSpriteRef}
        arenaRef={arenaRef}
      />

      <TurnInfo
        turnCount={snapshot.turn_count}
        needsSwitch={needsSwitch}
        winner={playing ? null : snapshot.winner}
        onPlayAgain={() => resetWithOpponent(opponentIdx)}
        onReturn={onExit}
      />

      {finished && snapshot.winner ? (
        <BattleSummaryPanel
          winner={snapshot.winner}
          turnCount={snapshot.turn_count}
          events={snapshot.events}
          playerTeam={state.player_team}
          opponentTeam={state.opponent_team}
          onPlayAgain={() => resetWithOpponent(opponentIdx)}
          onReturn={onExit}
        />
      ) : (
        <div className="battle-lower">
          <div className="command-panel-pro">
            {needsSwitch ? (
              <SwitchSelector
                team={state.player_team}
                activeIdx={state.player_idx}
                forced
                busy={busy}
                onSwitch={switchTo}
              />
            ) : (
              <ActionSelector
                state={state}
                busy={busy}
                typeChart={typeChart}
                coachEvals={coachAnalysis?.evaluations}
                bestMoveIndex={coachAnalysis?.bestMoveIndex}
                canSwitch={state.available_actions.switch}
                onMove={act}
                onSwitch={switchTo}
              />
            )}
          </div>

          <aside className="battle-feed-pro">
            <RecentBattle recent={recent} turn={snapshot.turn_count} playing={playing} />
          </aside>
        </div>
      )}

      <BattleLog events={snapshot.events} />
    </div>
  );
}
