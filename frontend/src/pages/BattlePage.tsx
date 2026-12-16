import { useTranslation } from "react-i18next";
import type { CSSProperties } from "react";
import { useBattle } from "../hooks/useBattle";
import { mergeActive } from "../utils/presentation";
import { getPokemonSprite } from "../utils/pokemonAssets";
import { typeColor } from "../utils/format";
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
  const { t } = useTranslation();
  const {
    state,
    presentation,
    events,
    recent,
    playing,
    loading,
    busy,
    error,
    activeEvent,
    doMove,
    doSwitch,
    setMode,
  } = useBattle(battleId);

  if (loading && !state) {
    return <div className="app"><div className="loading">{t("battle.entering")}</div></div>;
  }

  if (!state) {
    return (
      <div className="app">
        <div className="error-banner">
          {t("battle.loadFailed", { error: error ? `：${error}` : "" })}
        </div>
      </div>
    );
  }

  const finished = !playing && state.winner != null;
  const needsSwitch = !playing && state.needs_switch && !finished;

  const opponentMember = presentation
    ? mergeActive(state.opponent_active, state.opponent_team, presentation.opponent)
    : state.opponent_active;
  const playerMember = presentation
    ? mergeActive(state.player_active, state.player_team, presentation.player)
    : state.player_active;

  // Drive sprite FX from the event currently being replayed.
  const ev = activeEvent;
  const evSeq = ev ? ev.sequence : null;
  const hitOpponent = ev && ev.target === "opponent" && (ev.type === "damage" || ev.type === "status_damage");
  const hitPlayer = ev && ev.target === "player" && (ev.type === "damage" || ev.type === "status_damage");
  const faintOpponent = ev && ev.actor === "opponent" && ev.type === "faint";
  const faintPlayer = ev && ev.actor === "player" && ev.type === "faint";
  const switchInOpponent = !!ev && ev.type === "switch_in" && ev.actor === "opponent";
  const switchInPlayer = !!ev && ev.type === "switch_in" && ev.actor === "player";
  const shake = ev && (ev.type === "damage" || ev.type === "move_hit") ? evSeq : null;

  // Attack FX: resolve the move's damage class + type to pick a physical lunge,
  // a special energy blast, or a status wave, tinted by the move's type color.
  const attackMove = ev && ev.type === "move_hit" && ev.move
    ? (ev.actor === "player" ? playerMember : opponentMember).moves.find((m) => m.name === ev.move)
    : null;
  const attackClass = attackMove
    ? attackMove.damage_class === "special"
      ? "mon-attack-special"
      : attackMove.damage_class === "status"
        ? "mon-attack-status"
        : "mon-attack"
    : null;
  const attackColor = attackMove ? typeColor(attackMove.move_type) : null;
  const attackOpponent = !!ev && ev.actor === "opponent" && ev.type === "move_hit";
  const attackPlayer = !!ev && ev.actor === "player" && ev.type === "move_hit";

  return (
    <div className="app" id="battle">
      <BattleHeader mode={state.mode} onModeChange={setMode} onExit={onExit} />
      {error && <div className="error-banner">{error}</div>}

      {/* Match strip: single battle + weather/terrain + turn counter */}
      <div className="match-strip">
        <div className="match-kind">
          <span className="live-indicator"></span>
          <div>
            <b>Single Battle</b>
            <small>Trainer match · Gen 1</small>
          </div>
        </div>
        <div className="strip-divider"></div>
        <BattleEnvironment environment={state.environment} />
        <div className="turn-counter">
          <small>TURN</small>
          <b>{state.turn_count}</b>
        </div>
      </div>

      {/* Arena pro */}
      <section
        className={`arena-pro${shake != null ? " arena-shaking" : ""}`}
        aria-label="Battlefield"
        key={shake ?? "arena"}
      >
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

        {/* Enemy sprite + HUD */}
        <div
          className={`stage-mon stage-mon-enemy${opponentMember.fainted ? " fainted" : ""}${hitOpponent ? " mon-hit" : ""}${attackOpponent ? " " + (attackClass ?? "mon-attack") : ""}${faintOpponent ? " mon-faint" : ""}${switchInOpponent ? " mon-enter" : ""}`}
          key={evSeq ?? "e"}
          style={attackOpponent && attackColor ? ({ "--attack-color": attackColor } as CSSProperties) : undefined}
        >
          <div className="mon-aura aura-enemy"></div>
          <img
            src={getPokemonSprite(opponentMember.species, "front")}
            alt={opponentMember.species}
            onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
          />
        </div>
        <PokemonBattleCard member={opponentMember} side="opponent" />

        {/* Player sprite + HUD */}
        <div
          className={`stage-mon stage-mon-player${playerMember.fainted ? " fainted" : ""}${hitPlayer ? " mon-hit" : ""}${attackPlayer ? " " + (attackClass ?? "mon-attack") : ""}${faintPlayer ? " mon-faint" : ""}${switchInPlayer ? " mon-enter" : ""}`}
          key={evSeq ?? "p"}
          style={attackPlayer && attackColor ? ({ "--attack-color": attackColor } as CSSProperties) : undefined}
        >
          <div className="mon-aura aura-player"></div>
          <img
            src={getPokemonSprite(playerMember.species, "back")}
            alt={playerMember.species}
            onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
          />
        </div>
        <PokemonBattleCard member={playerMember} side="player" />

        <div className="arena-bottom-shade"></div>
      </section>

      <TurnInfo
        turnCount={state.turn_count}
        needsSwitch={needsSwitch}
        winner={playing ? null : state.winner}
      />

      {/* Lower: command panel + battle feed */}
      <div className="battle-lower">
        <div className="command-panel-pro">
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
        </div>

        <aside className="battle-feed-pro">
          <RecentBattle recent={recent} turn={state.turn_count} playing={playing} />
        </aside>
      </div>

      <BattleLog events={events} />
    </div>
  );
}
