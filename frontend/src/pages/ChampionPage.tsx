import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createBattleEngine, type AiDifficulty } from "../battle/engine/battleEngine";
import type { BattleSnapshot, TeamMemberSnapshot } from "../battle/runtime/contracts";
import { BattleArenaShell } from "../components/battle/BattleArenaShell";
import { BattleSummaryPanel } from "../components/battle/BattleSummaryPanel";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  LayersIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
} from "../components/Icons";
import { SavedTeamPicker } from "../components/team/SavedTeamPicker";
import { useBattleAnimations } from "../hooks/useBattleAnimations";
import { useBattlePlayback } from "../hooks/useBattlePlayback";
import { useAccount } from "../store/account";
import { useTeamBuilder } from "../store/teamBuilder";
import type {
  BattleEvent,
  BattleStateResponse,
  PokedexCatalog,
  PokemonBattleData,
  TeamEntryInput,
} from "../types";
import { titleCase } from "../utils/format";
import { clampLevel, DEFAULT_BUILD_LEVEL } from "../utils/levelData";
import { offlineBuildStandardPokemon } from "../utils/offlineBuilder";
import { getPokemonSprite } from "../utils/pokemonAssets";
import { initialPresentation, mergeActive } from "../utils/presentation";

const CLEARS_STORAGE_KEY = "pbs.championClears.v1";

export interface ChampionProfile {
  id: string;
  nameEn: string;
  nameZh: string;
  regionEn: string;
  regionZh: string;
  titleEn: string;
  titleZh: string;
  ai: AiDifficulty;
  species: string[];
  accent: string;
}

export const LEAGUE_CHAMPIONS: ChampionProfile[] = [
  {
    id: "cynthia",
    nameEn: "Cynthia",
    nameZh: "竹兰",
    regionEn: "Sinnoh",
    regionZh: "神奥",
    titleEn: "Mythic Ace",
    titleZh: "神奥冠军",
    ai: "normal",
    species: ["garchomp", "lucario", "milotic", "togekiss", "roserade", "spiritomb"],
    accent: "var(--color-info)",
  },
  {
    id: "lance",
    nameEn: "Lance",
    nameZh: "渡",
    regionEn: "Johto",
    regionZh: "城都",
    titleEn: "Dragon Master",
    titleZh: "龙之大师",
    ai: "normal",
    species: ["dragonite", "gyarados", "aerodactyl", "charizard", "kingdra", "tyranitar"],
    accent: "var(--color-danger)",
  },
  {
    id: "steven",
    nameEn: "Steven Stone",
    nameZh: "大吾",
    regionEn: "Hoenn",
    regionZh: "丰缘",
    titleEn: "Steel Tactician",
    titleZh: "丰缘冠军",
    ai: "hard",
    species: ["metagross", "aggron", "skarmory", "claydol", "armaldo", "cradily"],
    accent: "var(--color-primary)",
  },
  {
    id: "red",
    nameEn: "Red",
    nameZh: "赤红",
    regionEn: "Kanto",
    regionZh: "关都",
    titleEn: "Mt. Silver Legend",
    titleZh: "白银山传说",
    ai: "hard",
    species: ["pikachu", "charizard", "blastoise", "venusaur", "snorlax", "lapras"],
    accent: "var(--color-accent)",
  },
  {
    id: "leon",
    nameEn: "Leon",
    nameZh: "丹帝",
    regionEn: "Galar",
    regionZh: "伽勒尔",
    titleEn: "Undefeated Monarch",
    titleZh: "不败王者",
    ai: "mcts",
    species: ["charizard", "dragapult", "aegislash", "rillaboom", "cinderace", "haxorus"],
    accent: "var(--color-success)",
  },
];

function loadClearedChampions(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(CLEARS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveClearedChampions(ids: string[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CLEARS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors.
  }
}

function toMember(entry: TeamEntryInput): TeamMemberSnapshot {
  return {
    id: entry.id,
    pokemon: entry.pokemon,
    current_hp: entry.pokemon.stats.hp,
    max_hp: entry.pokemon.stats.hp,
    status: "healthy",
    fainted: false,
    moves: entry.pokemon.moves.map((m) => ({ ...m })),
  };
}

function buildChampionSquad(
  champion: ChampionProfile,
  playerTeam: TeamEntryInput[],
  catalog: PokedexCatalog
): TeamEntryInput[] {
  const size = Math.max(1, Math.min(6, playerTeam.length || 3));
  const avgLevel = playerTeam.length
    ? clampLevel(
        Math.round(
          playerTeam.reduce((sum, e) => sum + (e.pokemon.level || DEFAULT_BUILD_LEVEL), 0) /
            playerTeam.length
        )
      )
    : DEFAULT_BUILD_LEVEL;
  return champion.species.slice(0, size).map((sp, i) => {
    const built: PokemonBattleData = offlineBuildStandardPokemon(catalog, sp, avgLevel);
    return {
      id: `champ-${champion.id}-${i}`,
      pokemon: built,
    };
  });
}

function toBattleStateResponse(
  snap: BattleSnapshot,
  mode: "fast" | "normal"
): BattleStateResponse {
  const toView = (m: TeamMemberSnapshot) => ({
    id: m.id,
    name: m.pokemon.name,
    nickname: m.pokemon.nickname ?? m.pokemon.name,
    level: m.pokemon.level,
    types: m.pokemon.types,
    ability: m.pokemon.ability,
    nature: m.pokemon.nature,
    stats: m.pokemon.stats,
    current_hp: m.current_hp,
    max_hp: m.max_hp,
    status: m.status,
    fainted: m.fainted,
    moves: m.moves.map((mv, i) => ({
      index: i,
      name: mv.name,
      move_type: mv.move_type,
      category: mv.category,
      power: mv.power,
      accuracy: mv.accuracy,
      pp: mv.pp,
      max_pp: mv.max_pp,
      priority: mv.priority,
    })),
  });
  const player_team = snap.player_team.map(toView);
  const opponent_team = snap.opponent_team.map(toView);
  return {
    battle_id: snap.battle_id,
    mode,
    status: snap.winner ? "finished" : "active",
    turn_count: snap.turn_count,
    winner: snap.winner,
    awaiting_switch: snap.awaiting_switch,
    player_active_index: snap.player_idx,
    opponent_active_index: snap.opponent_idx,
    player_active: player_team[snap.player_idx] ?? player_team[0],
    opponent_active: opponent_team[snap.opponent_idx] ?? opponent_team[0],
    player_team,
    opponent_team,
  };
}

function ChampionBattleView({
  champion,
  playerTeam,
  catalog,
  onExit,
  onCleared,
}: {
  champion: ChampionProfile;
  playerTeam: TeamEntryInput[];
  catalog: PokedexCatalog;
  onExit: () => void;
  onCleared: (championId: string) => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const { recordBattle } = useAccount();

  const [attempt, setAttempt] = useState(0);
  const engine = useMemo(
    () => createBattleEngine(Date.now() ^ (attempt + 1), champion.ai),
    [champion.ai, attempt]
  );
  const [mode, setMode] = useState<"fast" | "normal">("normal");
  const [busy, setBusy] = useState(false);
  const settledRef = useRef(false);

  const [snapshot, setSnapshot] = useState<BattleSnapshot>(() => {
    const oppEntries = buildChampionSquad(champion, playerTeam, catalog);
    const snap: BattleSnapshot = {
      battle_id: `champ-${champion.id}-${Date.now()}`,
      mode: "normal",
      turn_count: 0,
      winner: null,
      awaiting_switch: false,
      player_idx: 0,
      opponent_idx: 0,
      player_team: playerTeam.map(toMember),
      opponent_team: oppEntries.map(toMember),
      events: [],
      next_sequence: 0,
    };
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
  const state = useMemo(() => toBattleStateResponse(snapshot, mode), [snapshot, mode]);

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
    { player: playerMember.moves, opponent: opponentMember.moves }
  );

  const finished = !playing && snapshot.winner != null;
  useEffect(() => {
    if (!finished || settledRef.current) return;
    settledRef.current = true;
    if (snapshot.winner === "player") {
      onCleared(champion.id);
    }
    void recordBattle({
      mode: "local",
      winner: snapshot.winner === "player" ? "player" : "opponent",
      turns: snapshot.turn_count,
      playerTeamNames: snapshot.player_team.map((e) => e.pokemon.name),
      opponentTeamNames: snapshot.opponent_team.map((e) => e.pokemon.name),
      aiDifficulty: champion.ai,
      summary: {
        winner: snapshot.winner === "player" ? "player" : "opponent",
        turnCount: snapshot.turn_count,
        events: snapshot.events,
        playerTeam: state.player_team,
        opponentTeam: state.opponent_team,
        aiBadge: isZh ? `冠军 · ${champion.nameZh}` : `Champion · ${champion.nameEn}`,
      },
    });
  }, [finished, snapshot, state, champion, isZh, onCleared, recordBattle]);

  const handleMove = (moveIndex: number) => {
    if (busy || playing || snapshot.winner) return;
    setBusy(true);
    try {
      const res = engine.submitMove(moveIndex);
      setSnapshot(res.snapshot);
      beginTurn(res.events, mode);
    } finally {
      setBusy(false);
    }
  };

  const handleSwitch = (targetIndex: number) => {
    if (busy || playing || snapshot.winner) return;
    setBusy(true);
    try {
      const res = engine.submitSwitch(targetIndex);
      setSnapshot(res.snapshot);
      beginTurn(res.events, mode);
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = () => {
    settledRef.current = false;
    resetPlayback();
    const oppEntries = buildChampionSquad(champion, playerTeam, catalog);
    const snap: BattleSnapshot = {
      battle_id: `champ-${champion.id}-${Date.now()}`,
      mode,
      turn_count: 0,
      winner: null,
      awaiting_switch: false,
      player_idx: 0,
      opponent_idx: 0,
      player_team: playerTeam.map(toMember),
      opponent_team: oppEntries.map(toMember),
      events: [],
      next_sequence: 0,
    };
    engine.load(snap);
    setSnapshot(snap);
    setAttempt((n) => n + 1);
  };

  return (
    <div className="app flex flex-col gap-4 pb-20 lg:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg hover:bg-surface-hover"
        >
          <ArrowLeftIcon size={14} />
          <span>{isZh ? "返回冠军列表" : "Back to Champions"}</span>
        </button>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-semibold text-accent">
          <TrophyIcon size={13} />
          <span>
            {isZh
              ? `${champion.regionZh}冠军 · ${champion.nameZh}`
              : `${champion.regionEn} Champion · ${champion.nameEn}`}
          </span>
        </span>
      </div>

      {finished ? (
        <BattleSummaryPanel
          winner={snapshot.winner === "player" ? "player" : "opponent"}
          turnCount={snapshot.turn_count}
          events={snapshot.events as BattleEvent[]}
          playerTeam={state.player_team}
          opponentTeam={state.opponent_team}
          aiBadge={isZh ? `冠军 · ${champion.nameZh}` : `Champion · ${champion.nameEn}`}
          isLocal
          onPlayAgain={handleRetry}
          onReturn={onExit}
          returnLabel={isZh ? "返回冠军殿堂" : "Back to Champions"}
        />
      ) : (
        <BattleArenaShell
          state={state}
          playerMember={playerMember}
          opponentMember={opponentMember}
          events={recent}
          playing={playing}
          activeEvent={activeEvent}
          mode={mode}
          busy={busy}
          aiLabel={isZh ? `冠军 ${champion.nameZh}` : `Champion ${champion.nameEn}`}
          enemySpriteRef={enemySpriteRef}
          playerSpriteRef={playerSpriteRef}
          onMove={handleMove}
          onSwitch={handleSwitch}
          onToggleMode={() => {
            const next = mode === "normal" ? "fast" : "normal";
            setMode(next);
            if (next === "fast") flush();
          }}
          onForfeit={onExit}
        />
      )}
    </div>
  );
}

export function ChampionPage({
  catalog = null,
  onGoTeam,
}: {
  catalog?: PokedexCatalog | null;
  onGoTeam?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const { team, teamName, linkedTeamId, replaceTeam } = useTeamBuilder();
  const { account } = useAccount();

  const [cleared, setCleared] = useState<string[]>(() => loadClearedChampions());
  const [activeChampion, setActiveChampion] = useState<ChampionProfile | null>(null);

  const handleCleared = (id: string) => {
    setCleared((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveClearedChampions(next);
      return next;
    });
  };

  if (activeChampion && catalog && team.length > 0) {
    return (
      <ChampionBattleView
        champion={activeChampion}
        playerTeam={team}
        catalog={catalog}
        onExit={() => setActiveChampion(null)}
        onCleared={handleCleared}
      />
    );
  }

  return (
    <div className="app flex flex-col gap-5 pb-24 lg:pb-8" data-testid="champion-challenge-page">
      <header className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/10 px-3 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-accent">
              <TrophyIcon size={13} />
              <span>{isZh ? "冠军殿堂 · 已开放" : "Champion Gauntlet · Open"}</span>
            </div>
            <h1 className="m-0 mt-2.5 font-heading text-2xl font-semibold text-fg sm:text-3xl">
              {t("nav.champion")}
            </h1>
            <p className="m-0 mt-1.5 max-w-2xl text-sm text-fg-secondary">
              {isZh
                ? "迎战五大地区联盟冠军！系统会根据你当前出战队伍的数量与平均等级自动匹配冠军阵容，支持桌面与移动端离线即刻开战。"
                : "Challenge five iconic League Champions! Opponent squad size and level scale automatically to your active lineup — playable offline on desktop and mobile."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg">
              <SparklesIcon size={13} className="text-accent" />
              <span>
                {isZh
                  ? `已击败 ${cleared.length} / ${LEAGUE_CHAMPIONS.length} 位冠军`
                  : `${cleared.length} / ${LEAGUE_CHAMPIONS.length} Champions Cleared`}
              </span>
            </span>
            {onGoTeam && (
              <button
                type="button"
                onClick={onGoTeam}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-fg hover:bg-surface-hover"
              >
                <LayersIcon size={14} />
                <span>{isZh ? "调整队伍" : "Edit Squad"}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Player Squad Selection */}
      <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 font-heading text-base font-semibold text-fg">
              {isZh ? "选择出战队伍" : "Your Challenger Squad"}
            </h2>
            <p className="m-0 mt-0.5 text-xs text-fg-secondary">
              {team.length > 0
                ? isZh
                  ? `当前：${teamName}（${team.length} 只宝可梦）`
                  : `Active: ${teamName} (${team.length} Pokémon)`
                : isZh
                  ? "请先组建或加载至少 1 只宝可梦再发起冠军挑战。"
                  : "Build or load at least 1 Pokémon before challenging a Champion."}
            </p>
          </div>
        </div>

        {team.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {team.map((entry) => (
              <div
                key={entry.id}
                className="inline-flex items-center gap-2 rounded-2xl border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-fg"
              >
                <img
                  src={getPokemonSprite(entry.pokemon.name, "front")}
                  alt={entry.pokemon.name}
                  className="h-7 w-7 object-contain"
                />
                <span>{titleCase(entry.pokemon.nickname || entry.pokemon.name)}</span>
                <span className="text-[11px] text-fg-secondary">Lv.{entry.pokemon.level}</span>
              </div>
            ))}
          </div>
        )}

        {account?.savedTeams?.length ? (
          <div className="mt-4">
            <SavedTeamPicker
              savedTeams={account.savedTeams}
              activeTeamId={linkedTeamId}
              onSelect={(saved) => replaceTeam(saved.entries, "player", saved.name, saved.id)}
            />
          </div>
        ) : null}
      </section>

      {/* Champion Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {LEAGUE_CHAMPIONS.map((champ) => {
          const isCleared = cleared.includes(champ.id);
          const previewCount = Math.max(1, Math.min(6, team.length || 3));
          const previewSpecies = champ.species.slice(0, previewCount);
          const canBattle = Boolean(catalog && team.length > 0);
          return (
            <article
              key={champ.id}
              data-champion-id={champ.id}
              className="flex flex-col justify-between gap-4 rounded-3xl border border-border bg-surface-raised p-5 shadow-md transition hover:border-primary/40"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-fg-secondary">
                      {isZh ? champ.regionZh : champ.regionEn} · AI {champ.ai.toUpperCase()}
                    </span>
                    <h3 className="m-0 mt-1 font-heading text-xl font-semibold text-fg">
                      {isZh ? champ.nameZh : champ.nameEn}
                    </h3>
                    <p className="m-0 mt-0.5 text-xs text-fg-secondary">
                      {isZh ? champ.titleZh : champ.titleEn}
                    </p>
                  </div>
                  {isCleared && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success/15 px-2.5 py-0.5 text-[11px] font-semibold text-success">
                      <CheckIcon size={12} />
                      <span>{isZh ? "已通关" : "Cleared"}</span>
                    </span>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {previewSpecies.map((sp) => (
                    <div
                      key={sp}
                      className="flex items-center gap-1 rounded-xl border border-border bg-surface px-2 py-1 text-xs text-fg"
                    >
                      <img
                        src={getPokemonSprite(sp, "front")}
                        alt={sp}
                        className="h-6 w-6 object-contain"
                      />
                      <span>{titleCase(sp)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={!canBattle}
                onClick={() => setActiveChampion(champ)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <SwordsIcon size={15} />
                <span>
                  {isZh ? `挑战 ${champ.nameZh}` : `Challenge ${champ.nameEn}`}
                </span>
                <ArrowRightIcon size={14} />
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
