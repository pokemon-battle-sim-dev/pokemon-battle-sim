// Dedicated Battle Arena Pre-Battle Lobby (Desktop & Mobile responsive).
//
// Owns battle-mode selection (Local TS vs Online FastAPI), AI difficulty,
// opponent squad generation/customization, and launching the battle — cleanly
// separated from the Team Builder.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { AiDifficulty } from "../battle/engine/ai";
import { offlineBuildRandomPokemon } from "../utils/offlineBuilder";
import { generateScoredRandomAdditions } from "../utils/randomTeam";
import {
  generateOpponentByTier,
  ratePokemon,
  rateSquadWithDistribution,
  type OpponentTeamTier,
} from "../utils/teamRating";
import { titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../types";
import { useAccount } from "../store/account";
import { MAX_TEAM_SIZE, useTeamBuilder, type TeamSide } from "../store/teamBuilder";
import type { PlayMode } from "../components/team/ModeEntryPanel";
import { AiSquadDialog } from "../components/team/builder/AiSquadDialog";
import { OpponentDifficultyStepPage } from "../components/team/wizard/OpponentDifficultyStepPage";
import { SquadBuilderStepPage } from "../components/team/wizard/SquadBuilderStepPage";
import { PokemonBuilder } from "../components/team/PokemonBuilder";
import { SavedTeamPicker } from "../components/team/SavedTeamPicker";
import { TypeIcon } from "../components/TypeIcon";
import {
  AlertIcon,
  ArrowRightIcon,
  LayersIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  SwordsIcon,
} from "../components/Icons";

const AI_OPTIONS: { id: AiDifficulty; descEn: string; descZh: string }[] = [
  { id: "easy", descEn: "Relaxed picks", descZh: "轻松上手" },
  { id: "normal", descEn: "Balanced tactics", descZh: "均衡战术" },
  { id: "hard", descEn: "Type & KO aware", descZh: "属性与斩杀" },
  { id: "expert", descEn: "Predicts switches", descZh: "联防预判" },
  { id: "mcts", descEn: "PUCT tree search", descZh: "MCTS 搜索" },
];

const OPPONENT_TIERS: { id: Exclude<OpponentTeamTier, "custom">; key: string }[] = [
  { id: "underdog", key: "mode.oppUnderdog" },
  { id: "balanced-match", key: "mode.oppBalanced" },
  { id: "ace-carry", key: "mode.oppAce" },
  { id: "elite", key: "mode.oppElite" },
];

export function BattleLobbyPage({
  catalog,
  backendOnline = true,
  onRetryCatalog,
  onGoTeam,
  onStartBattle,
  onLocalBattle,
}: {
  catalog: PokedexCatalog | null;
  backendOnline?: boolean;
  onRetryCatalog?: () => void;
  onGoTeam: () => void;
  onStartBattle: (battleId: string) => void;
  onLocalBattle: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const { account } = useAccount();
  const {
    team,
    opponentTeam,
    teamName,
    opponentTeamName,
    linkedTeamId,
    linkedOpponentTeamId,
    aiDifficulty,
    setAiDifficulty,
    setTeamName,
    setLinkedTeam,
    builder,
    addToTeam,
    updateTeamEntry,
    duplicateTeamEntry,
    removeTeamEntry,
    reorderTeam,
    replaceTeam,
    clearTeam,
    openNewBuilder,
    openEditor,
    closeBuilder,
  } = useTeamBuilder();

  const [playMode, setPlayMode] = useState<PlayMode>("pve-local");
  const [opponentTier, setOpponentTier] = useState<OpponentTeamTier>("balanced-match");
  const [showCustomOpp, setShowCustomOpp] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [starterBusy, setStarterBusy] = useState(false);
  const [oppBusy, setOppBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (builder.open && builder.side === "opponent") {
      setAiDialogOpen(true);
      setShowCustomOpp(true);
    }
  }, [builder.open, builder.side]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [notice]);

  const savedTeams = account?.savedTeams ?? [];

  const playerRating = useMemo(
    () => (catalog && team.length ? rateSquadWithDistribution(team, catalog.type_chart) : null),
    [catalog, team]
  );

  const opponentRating = useMemo(
    () =>
      catalog && opponentTeam.length
        ? rateSquadWithDistribution(opponentTeam, catalog.type_chart)
        : null,
    [catalog, opponentTeam]
  );

  const generateTieredOpponent = (tier: Exclude<OpponentTeamTier, "custom">) => {
    if (!catalog) return;
    setOppBusy(true);
    setError(null);
    try {
      const res = generateOpponentByTier(tier, team, catalog);
      replaceTeam(res.entries, "opponent");
      setOpponentTier(tier);
      setNotice(
        isZh
          ? `已生成对手队伍（综合评分 ${res.rating.overallScore}）`
          : `Generated opponent squad (score ${res.rating.overallScore})`
      );
    } finally {
      setOppBusy(false);
    }
  };

  const generateStarterForSide = async (side: TeamSide) => {
    if (!catalog) return;
    const list = side === "opponent" ? opponentTeam : team;
    if (list.length >= MAX_TEAM_SIZE) return;
    setStarterBusy(true);
    try {
      const result = await generateScoredRandomAdditions({
        count: Math.min(3, MAX_TEAM_SIZE - list.length),
        existing: list,
        catalog,
        buildOne: async (species) => offlineBuildRandomPokemon(catalog, species),
      });
      if (result.added.length > 0) {
        replaceTeam([...list, ...result.added].slice(0, MAX_TEAM_SIZE), side);
      }
    } finally {
      setStarterBusy(false);
    }
  };

  const quickAddOpponent = (species: string) => {
    if (!catalog || opponentTeam.length >= MAX_TEAM_SIZE) return;
    const randomized = offlineBuildRandomPokemon(catalog, species);
    addToTeam(randomized, "opponent");
    const ind = ratePokemon(randomized, catalog.type_chart);
    setNotice(`${titleCase(species)} (${ind.tier} · ${ind.score}) added to opponent squad.`);
  };

  const onBuiltOpponent = (pokemon: BuiltPokemon) => {
    if (builder.editTarget) {
      updateTeamEntry(builder.editTarget.entryId, pokemon, builder.editTarget.side);
    } else {
      addToTeam(pokemon, builder.side);
    }
    closeBuilder();
  };

  const syncOpponentTeam = (
    opp: TeamEntryInput[],
    playerSquad: TeamEntryInput[],
    tier: OpponentTeamTier
  ): TeamEntryInput[] => {
    if (!catalog || playerSquad.length === 0) return opp;
    const targetLen = playerSquad.length;
    if (tier !== "custom") {
      if (opp.length === targetLen) return opp;
      const res = generateOpponentByTier(tier, playerSquad, catalog);
      replaceTeam(res.entries, "opponent");
      return res.entries;
    }
    if (opp.length === 0) {
      const res = generateOpponentByTier("balanced-match", playerSquad, catalog);
      replaceTeam(res.entries, "opponent");
      return res.entries;
    }
    if (opp.length > targetLen) {
      const trimmed = opp.slice(0, targetLen);
      replaceTeam(trimmed, "opponent");
      return trimmed;
    }
    if (opp.length < targetLen) {
      const extra = generateOpponentByTier("balanced-match", playerSquad, catalog).entries;
      const combined = [...opp, ...extra].slice(0, targetLen);
      replaceTeam(combined, "opponent");
      return combined;
    }
    return opp;
  };

  useEffect(() => {
    if (!catalog || team.length === 0 || opponentTier === "custom") return;
    if (opponentTeam.length > 0 && opponentTeam.length !== team.length) {
      const res = generateOpponentByTier(opponentTier, team, catalog);
      replaceTeam(res.entries, "opponent");
    }
  }, [catalog, team, opponentTeam.length, opponentTier, replaceTeam]);

  const launchBattle = async () => {
    setError(null);
    if (playMode === "pve-online") {
      if (!team.length) {
        setError(t("team.needOne"));
        return;
      }
      setBusy(true);
      try {
        const opp = syncOpponentTeam(opponentTeam, team, opponentTier);
        if (!backendOnline) {
          await api.initializeCache().catch(() => undefined);
        }
        const created = await api.createBattle({
          player_team: team,
          opponent_team: opp,
          mode: "normal",
        });
        onStartBattle(created.battle_id);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (team.length > 0 && catalog) {
      syncOpponentTeam(opponentTeam, team, opponentTier);
    }
    onLocalBattle();
  };

  const startDisabled = playMode === "pve-online" && (team.length === 0 || busy);

  return (
    <div className="app flex flex-col gap-5 pb-24 lg:pb-8">
      {/* Header Banner */}
      <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-primary-text">
              <SwordsIcon size={13} />
              <span>{isZh ? "对战竞技场" : "Battle Arena"}</span>
            </div>
            <h2 className="m-0 mt-2.5 font-heading text-2xl font-semibold text-fg sm:text-3xl">
              {isZh ? "选择对战规则与双方阵容" : "Configure Match & Enter Arena"}
            </h2>
            <p className="m-0 mt-1.5 text-sm text-fg-secondary">
              {isZh
                ? "在进入战斗前自由设定本地/在线模式、AI 智能等级与对手阵容。"
                : "Choose Local or Online PvE, AI difficulty, and opponent lineup before starting combat."}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onGoTeam}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover sm:w-auto"
            >
              <LayersIcon size={15} />
              <span>{isZh ? "前往组队编辑器" : "Edit Squad in Builder"}</span>
            </button>
            <button
              type="button"
              disabled={startDisabled}
              onClick={() => void launchBattle()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-md transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <SwordsIcon size={16} />
              <span>
                {busy
                  ? t("team.generating")
                  : playMode === "pve-online"
                    ? t("mode.startOnline")
                    : t("mode.startLocal")}
              </span>
              <ArrowRightIcon size={15} />
            </button>
          </div>
        </div>
      </section>

      {notice && (
        <div
          role="status"
          className="rounded-2xl border border-primary/30 bg-primary-soft px-4 py-2.5 text-sm font-medium text-primary-text"
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-2.5 text-sm font-medium text-danger"
        >
          <AlertIcon size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Main 2-column Desktop / Stacked Mobile Grid */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        {/* Left: Mode, AI Difficulty & Opponent Setup */}
        <div className="flex flex-col gap-5">
          {/* 1. Battle Mode */}
          <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
            <h3 className="m-0 font-heading text-base font-semibold text-fg">
              {t("builderUi.bar.mode")}
            </h3>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2" role="group" aria-label={t("builderUi.bar.mode")}>
              <button
                type="button"
                aria-pressed={playMode === "pve-local"}
                onClick={() => setPlayMode("pve-local")}
                className={`flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-all ${
                  playMode === "pve-local"
                    ? "border-primary bg-primary/10 text-fg shadow-sm"
                    : "border-border bg-surface text-fg-secondary hover:bg-surface-hover"
                }`}
              >
                <strong className="text-sm font-semibold text-fg">{t("builderUi.mode.local")}</strong>
                <small className="text-xs text-fg-secondary">
                  {isZh ? "浏览器纯离线 TypeScript 引擎，零延迟开打" : "Offline browser TS engine, instant turns"}
                </small>
              </button>

              <button
                type="button"
                aria-pressed={playMode === "pve-online"}
                onClick={() => setPlayMode("pve-online")}
                className={`flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-all ${
                  playMode === "pve-online"
                    ? "border-primary bg-primary/10 text-fg shadow-sm"
                    : "border-border bg-surface text-fg-secondary hover:bg-surface-hover"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <strong className="text-sm font-semibold text-fg">{t("builderUi.mode.online")}</strong>
                  <span
                    className={`rounded-full px-2 py-0.5 text-2xs font-bold ${
                      backendOnline
                        ? "bg-success/15 text-success"
                        : "bg-warning/15 text-warning"
                    }`}
                  >
                    {backendOnline ? (isZh ? "在线就绪" : "Ready") : isZh ? "待连接" : "Offline"}
                  </span>
                </div>
                <small className="text-xs text-fg-secondary">
                  {backendOnline
                    ? isZh
                      ? "连接 FastAPI 权威后端"
                      : "Server-authoritative FastAPI battle"
                    : isZh
                      ? "点击开始时将自动尝试连接后端"
                      : "Will connect to FastAPI on launch"}
                </small>
              </button>
            </div>
          </section>

          {/* 2. AI Difficulty */}
          <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
            <h3 className="m-0 font-heading text-base font-semibold text-fg">
              {t("builderUi.bar.ai")}
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {AI_OPTIONS.map((opt) => {
                const active = aiDifficulty === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setAiDifficulty(opt.id)}
                    className={`flex flex-col items-start gap-0.5 rounded-2xl border px-3 py-2.5 text-left transition-all ${
                      active
                        ? "border-primary bg-primary/10 text-fg shadow-sm"
                        : "border-border bg-surface text-fg-secondary hover:bg-surface-hover"
                    }`}
                  >
                    <strong className="text-xs font-bold uppercase tracking-wide text-fg">
                      {opt.id === "mcts" ? "MCTS" : titleCase(opt.id)}
                    </strong>
                    <small className="text-2xs text-fg-secondary">
                      {isZh ? opt.descZh : opt.descEn}
                    </small>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Opponent Squad Tier & Customize */}
          <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 font-heading text-base font-semibold text-fg">
                {t("builderUi.bar.opponent")}
              </h3>
              <div className="flex flex-wrap gap-2">
                {catalog && (
                  <button
                    type="button"
                    disabled={oppBusy}
                    onClick={() =>
                      generateTieredOpponent(
                        opponentTier === "custom" ? "balanced-match" : opponentTier
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg hover:bg-surface-hover"
                  >
                    <RefreshIcon size={13} />
                    <span>{isZh ? "重新随机" : "Reroll"}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={!catalog || oppBusy}
                  onClick={() => {
                    setShowCustomOpp(true);
                    setOpponentTier("custom");
                    setAiDialogOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg hover:bg-surface-hover"
                >
                  <SparklesIcon size={13} />
                  <span>{t("builderUi.bar.customizeOpponent")}</span>
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {OPPONENT_TIERS.map((tier) => {
                const active = opponentTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    disabled={!catalog || oppBusy}
                    aria-pressed={active}
                    onClick={() => generateTieredOpponent(tier.id)}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-all ${
                      active
                        ? "border-primary bg-primary/10 text-fg"
                        : "border-border bg-surface text-fg-secondary hover:bg-surface-hover"
                    }`}
                  >
                    {t(tier.key)}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: Active Player Squad & Opponent Preview */}
        <div className="flex flex-col gap-5">
          <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldIcon size={16} className="text-primary-text" />
                <h3 className="m-0 font-heading text-base font-semibold text-fg">
                  {teamName || (isZh ? "我方出战队伍" : "Your Active Squad")}
                </h3>
              </div>
              <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-semibold text-fg-secondary">
                {team.length}/{MAX_TEAM_SIZE}
                {playerRating ? ` · ${playerRating.overallScore} pts` : ""}
              </span>
            </div>

            <SavedTeamPicker
              teams={savedTeams}
              selectedId={linkedTeamId}
              onSelect={(chosen) => {
                replaceTeam(
                  chosen.entries.slice(0, MAX_TEAM_SIZE).map((entry) => ({
                    id: crypto.randomUUID(),
                    pokemon: structuredClone(entry.pokemon),
                  })),
                  "player"
                );
                setLinkedTeam(chosen.id, chosen.name, "player");
              }}
            />

            {team.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-dashed border-border p-4 text-xs text-fg-secondary">
                {playMode === "pve-local"
                  ? isZh
                    ? "当前尚未组队：点击「开始本地对战」将自动派出默认先发阵容，也可前往组队页自选。"
                    : "No custom squad yet: Local Battle will deploy a default starter trio, or build your own in Team Builder."
                  : isZh
                    ? "在线对战至少需要 1 只宝可梦，请先前往组队页添加。"
                    : "Online PvE requires at least 1 Pokémon. Add one in Team Builder."}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {team.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-2"
                  >
                    <img
                      src={getPokemonImage(entry.pokemon.name, "thumb")}
                      alt={entry.pokemon.name}
                      className="h-10 w-10 shrink-0 object-contain"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-fg">
                        {titleCase(entry.pokemon.name)}
                      </div>
                      <div className="flex items-center gap-1 text-2xs text-fg-secondary">
                        <span>Lv.{entry.pokemon.level}</span>
                        {entry.pokemon.types.slice(0, 2).map((tp) => (
                          <TypeIcon key={tp} type={tp} size={11} />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 font-heading text-base font-semibold text-fg">
                {opponentTeamName || (isZh ? "对手阵容预览" : "Opponent Squad Preview")}
              </h3>
              <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-semibold text-fg-secondary">
                {opponentTeam.length > 0
                  ? `${opponentTeam.length}/${MAX_TEAM_SIZE}${opponentRating ? ` · ${opponentRating.overallScore} pts` : ""}`
                  : isZh
                    ? "开战时按难度自动生成"
                    : "Auto-built at start"}
              </span>
            </div>

            {opponentTeam.length === 0 ? (
              <p className="m-0 mt-3 text-xs text-fg-secondary">
                {isZh
                  ? "点击左侧任意难度档位即可立即预览对手阵容，或开战时自动匹配。"
                  : "Pick an opponent tier to preview the lineup now, or let the arena generate one on launch."}
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {opponentTeam.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-2"
                  >
                    <img
                      src={getPokemonImage(entry.pokemon.name, "thumb")}
                      alt={entry.pokemon.name}
                      className="h-10 w-10 shrink-0 object-contain"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-fg">
                        {titleCase(entry.pokemon.name)}
                      </div>
                      <div className="flex items-center gap-1 text-2xs text-fg-secondary">
                        <span>Lv.{entry.pokemon.level}</span>
                        {entry.pokemon.types.slice(0, 2).map((tp) => (
                          <TypeIcon key={tp} type={tp} size={11} />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {!catalog && onRetryCatalog && (
            <button
              type="button"
              onClick={onRetryCatalog}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-surface-hover"
            >
              <RefreshIcon size={14} />
              <span>{t("landing.retry")}</span>
            </button>
          )}
        </div>
      </div>

      {catalog && (
        <AiSquadDialog open={aiDialogOpen} onClose={() => setAiDialogOpen(false)}>
          <OpponentDifficultyStepPage
            catalog={catalog}
            playerTeam={team}
            opponentTeam={opponentTeam}
            opponentTier={opponentTier}
            generating={oppBusy}
            showCustomBuilder={showCustomOpp}
            onToggleCustomBuilder={(next) => {
              setShowCustomOpp(next);
              if (next) setOpponentTier("custom");
            }}
            onSelectTier={(tier) => {
              setOpponentTier(tier);
              if (tier === "custom") setShowCustomOpp(true);
              else generateTieredOpponent(tier);
            }}
            onRegenerate={() =>
              generateTieredOpponent(opponentTier === "custom" ? "balanced-match" : opponentTier)
            }
            customBuilderNode={
              <SquadBuilderStepPage
                side="opponent"
                catalog={catalog}
                team={opponentTeam}
                teamName={opponentTeamName}
                linkedTeamId={linkedOpponentTeamId}
                starterBusy={starterBusy}
                onBuildNew={() => openNewBuilder(null, "opponent")}
                onEdit={(entry) =>
                  openEditor({ entryId: entry.id, side: "opponent", pokemon: entry.pokemon })
                }
                onCopy={(entryId) => duplicateTeamEntry(entryId, "opponent")}
                onRemove={(entryId) => removeTeamEntry(entryId, "opponent")}
                onReorder={(from, to) => reorderTeam(from, to, "opponent")}
                onReplace={(entries, nextName, savedId) => {
                  replaceTeam(entries, "opponent");
                  if (savedId !== undefined) setLinkedTeam(savedId, nextName ?? null, "opponent");
                  else if (nextName !== undefined) setTeamName(nextName, "opponent");
                }}
                onTeamNameChange={(name) => setTeamName(name, "opponent")}
                onLinkedTeamChange={(id, name) => setLinkedTeam(id, name, "opponent")}
                onClear={() => clearTeam("opponent")}
                onQuickStarter={() => void generateStarterForSide("opponent")}
                onQuickAddRecommended={quickAddOpponent}
                onNotice={setNotice}
              />
            }
          />
        </AiSquadDialog>
      )}

      {catalog && builder.open && (
        <PokemonBuilder
          catalog={catalog}
          initial={builder.initial}
          initialSpecies={builder.species}
          onBuilt={onBuiltOpponent}
          onCancel={closeBuilder}
        />
      )}
    </div>
  );
}
