import { useTranslation } from "react-i18next";
import { useEffect, useRef } from "react";
import { useBattle } from "../hooks/useBattle";
import { useBattleAnimations } from "../hooks/useBattleAnimations";
import { mergeActive } from "../utils/presentation";
import { getPokemonSprite } from "../utils/pokemonAssets";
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

  // All hooks must run unconditionally (React Rules of Hooks), so the sprite
  // refs, animation glue and shake effect live here — before any early return.
  const enemySpriteRef = useRef<HTMLDivElement>(null);
  const playerSpriteRef = useRef<HTMLDivElement>(null);
  const arenaRef = useRef<HTMLElement>(null);

  const opponentMember = presentation && state
    ? mergeActive(state.opponent_active, state.opponent_team, presentation.opponent)
    : state?.opponent_active;
  const playerMember = presentation && state
    ? mergeActive(state.player_active, state.player_team, presentation.player)
    : state?.player_active;

  useBattleAnimations(
    activeEvent,
    { enemy: enemySpriteRef, player: playerSpriteRef },
    {
      player: playerMember?.moves ?? [],
      opponent: opponentMember?.moves ?? [],
    }
  );

  // Screen shake on damaging events, driven by the arena ref + WAAPI.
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
      { duration: 400, easing: "ease" }
    );
  }, [activeEvent]);

  if (loading && !state) {
    return <div className="app"><div className="loading">{t("battle.entering")}</div></div>;
  }

  if (!state || !playerMember || !opponentMember) {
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
      <section ref={arenaRef} className="arena-pro" aria-label="Battlefield">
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
          ref={enemySpriteRef}
          className={`stage-mon stage-mon-enemy${opponentMember.fainted ? " fainted" : ""}`}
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
          ref={playerSpriteRef}
          className={`stage-mon stage-mon-player${playerMember.fainted ? " fainted" : ""}`}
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
