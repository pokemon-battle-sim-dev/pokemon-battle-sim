// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useBattle } from "../hooks/useBattle";
import { mergeActive } from "../utils/presentation";
import { ActionSelector } from "../components/battle/ActionSelector";
import { BattleEnvironment } from "../components/battle/BattleEnvironment";
import { BattleHeader } from "../components/battle/BattleHeader";
import { BattleLog } from "../components/battle/BattleLog";
import { PokemonBattleCard } from "../components/battle/PokemonBattleCard";
import { RecentBattle } from "../components/battle/RecentBattle";
import { SwitchSelector } from "../components/battle/SwitchSelector";
import { TurnInfo } from "../components/battle/TurnInfo";

export function BattlePage({
  battleId,
  onExit,
}: {
  battleId: string;
  onExit: () => void;
}) {
  const {
    state,
    presentation,
    events,
    recent,
    playing,
    loading,
    busy,
    error,
    doMove,
    doSwitch,
    setMode,
  } = useBattle(battleId);

  if (loading && !state) {
    return <div className="app"><div className="loading">正在进入战斗…</div></div>;
  }

  if (!state) {
    return (
      <div className="app">
        <div className="error-banner">无法加载战斗状态{error ? `：${error}` : ""}</div>
      </div>
    );
  }

  const finished = state.winner != null;
  const needsSwitch = state.needs_switch && !finished;

  // Cards render the presentation state (per-event during normal playback);
  // it converges on the canonical state, which supplies the static fields.
  const opponentMember = presentation
    ? mergeActive(state.opponent_active, state.opponent_team, presentation.opponent)
    : state.opponent_active;
  const playerMember = presentation
    ? mergeActive(state.player_active, state.player_team, presentation.player)
    : state.player_active;

  return (
    <div className="app">
      <BattleHeader mode={state.mode} onModeChange={setMode} onExit={onExit} />
      {error && <div className="error-banner">{error}</div>}

      <BattleEnvironment environment={state.environment} />

      {/* Classic arena: opponent on the right, player on the left. */}
      <div className="arena">
        <PokemonBattleCard member={opponentMember} side="opponent" />
        <PokemonBattleCard member={playerMember} side="player" />
      </div>

      <TurnInfo
        turnCount={state.turn_count}
        needsSwitch={state.needs_switch}
        winner={state.winner}
      />

      {needsSwitch ? (
        <SwitchSelector
          team={state.player_team}
          activeIdx={state.player_idx}
          forced
          busy={busy}
          onSwitch={doSwitch}
        />
      ) : (
        !finished && (
          <ActionSelector
            state={state}
            busy={busy}
            onMove={doMove}
            onSwitch={doSwitch}
          />
        )
      )}

      <RecentBattle recent={recent} turn={state.turn_count} playing={playing} />
      <BattleLog events={events} />
    </div>
  );
}
