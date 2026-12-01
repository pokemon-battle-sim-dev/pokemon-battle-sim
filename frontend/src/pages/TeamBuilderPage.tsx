// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useState } from "react";
import { DndContext, DragOverlay, pointerWithin } from "@dnd-kit/core";
import type { DragStartEvent, DragOverEvent, DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { api } from "../api/client";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../types";
import { titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { PokemonBuilder } from "../components/team/PokemonBuilder";
import { DraggablePoolCard } from "../components/team/DraggablePoolCard";
import { SortableTeamCard } from "../components/team/SortableTeamCard";
import { TeamDropZone } from "../components/team/TeamDropZone";
import { useTeamBuilder } from "../store/teamBuilder";
import { useTeamDragSensors } from "../hooks/useTeamDrag";

const MAX_TEAM = 6;

interface ActiveDrag {
  id: string;
  type: "pool" | "team";
  pokemon: BuiltPokemon;
}

export function TeamBuilderPage({
  catalog,
  catalogError,
  onOpenPokedex,
  onStartBattle,
}: {
  catalog: PokedexCatalog | null;
  catalogError: string | null;
  onOpenPokedex: () => void;
  onStartBattle: (battleId: string) => void;
}) {
  const {
    pool,
    team,
    builder,
    addToPool,
    updatePoolEntry,
    removePoolEntry,
    addToTeam,
    updateTeamEntry,
    removeTeamEntry,
    reorderTeam,
    openNewBuilder,
    openEditor,
    closeBuilder,
  } = useTeamBuilder();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Drag state.
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [hoverTeam, setHoverTeam] = useState(false);
  const sensors = useTeamDragSensors();

  const dexOf = (name: string) => catalog?.pokemon[name.toLowerCase()]?.id;

  if (!catalog) {
    return (
      <div className="app">
        <h1>准备你的队伍</h1>
        {catalogError ? (
          <div className="error-banner">图鉴加载失败：{catalogError}</div>
        ) : (
          <div className="loading">正在加载宝可梦图鉴…</div>
        )}
      </div>
    );
  }

  const onBuilt = (pokemon: BuiltPokemon) => {
    if (builder.editTarget) {
      if (builder.editTarget.source === "pool") {
        updatePoolEntry(builder.editTarget.entryId, pokemon);
      } else {
        updateTeamEntry(builder.editTarget.entryId, pokemon);
      }
      setNotice("已保存修改");
    } else {
      addToPool(pokemon);
      setNotice("已保存到构建池");
    }
    closeBuilder();
  };

  // Shared add-to-team path (enforces the team size limit). Used by the
  // cross-container drag; the old "加入队伍" button is gone.
  const addToTeamWithLimit = (pokemon: BuiltPokemon) => {
    if (team.length >= MAX_TEAM) {
      setNotice(`队伍已满（${MAX_TEAM} 只）`);
      return;
    }
    addToTeam(pokemon);
    setNotice("已加入队伍");
  };

  const startBattle = async () => {
    if (!team.length) return;
    setBusy(true);
    setError(null);
    try {
      const playerSpecies = new Set(team.map((t) => t.pokemon.name));
      const opponentPool = catalog.names.filter((n) => !playerSpecies.has(n)) as string[];
      const opponentTeam: TeamEntryInput[] = [];
      const used = new Set<string>();
      for (let i = 0; i < team.length; i++) {
        const candidates = opponentPool.filter((n) => !used.has(n));
        const species = candidates.length
          ? candidates[Math.floor(Math.random() * candidates.length)]
          : opponentPool[0];
        used.add(species);
        const pokemon = await api.buildPokemon({ name: species, randomize_ivs: true });
        opponentTeam.push({ id: crypto.randomUUID(), pokemon });
      }
      const res = await api.createBattle({
        player_team: team,
        opponent_team: opponentTeam,
        mode: "normal",
      });
      onStartBattle(res.battle_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // --- Drag handlers -------------------------------------------------------

  const onDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    if (id.startsWith("pool:")) {
      const entry = pool.find((e) => `pool:${e.id}` === id);
      if (entry) setActiveDrag({ id, type: "pool", pokemon: entry.pokemon });
    } else if (id.startsWith("team:")) {
      const entry = team.find((e) => `team:${e.id}` === id);
      if (entry) setActiveDrag({ id, type: "team", pokemon: entry.pokemon });
    }
  };

  const onDragOver = (event: DragOverEvent) => {
    const over = event.over ? String(event.over.id) : null;
    setHoverTeam(!!over && (over === "team-drop" || over.startsWith("team:")));
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDrag(null);
    setHoverTeam(false);
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    if (activeId.startsWith("team:")) {
      // Reorder within the team. Reordering is applied once, on drop, so we
      // don't thrash sessionStorage during the drag.
      const from = team.findIndex((e) => `team:${e.id}` === activeId);
      const to = overId.startsWith("team:")
        ? team.findIndex((e) => `team:${e.id}` === overId)
        : -1;
      if (from >= 0 && to >= 0 && from !== to) reorderTeam(from, to);
      return;
    }

    if (activeId.startsWith("pool:")) {
      const entry = pool.find((e) => `pool:${e.id}` === activeId);
      if (!entry) return;
      if (overId === "team-drop" || overId.startsWith("team:")) {
        addToTeamWithLimit(entry.pokemon);
      }
    }
  };

  const onDragCancel = () => {
    setActiveDrag(null);
    setHoverTeam(false);
  };

  const teamIds = team.map((e) => `team:${e.id}`);

  return (
    <div className="app">
      <div className="topbar">
        <div>
          <h1>准备你的队伍</h1>
          <div className="muted">自定义出战宝可梦，构建你的战斗队伍。</div>
        </div>
        <button className="primary" onClick={onOpenPokedex}>
          📖 宝可梦图鉴
        </button>
      </div>

      <div className="divider" />
      <h2 style={{ fontSize: "1.1rem" }}>队伍构筑</h2>
      <div className="muted" style={{ marginBottom: 12 }}>
        从「构建保存池」把宝可梦拖入队伍，或在队伍内拖动调整出战顺序。队伍最多 {MAX_TEAM}{" "}
        只。对战开始时，敌方队伍将随机生成与你队伍数量相同的宝可梦。
      </div>

      <div className="row" style={{ marginBottom: 14 }}>
        <button className="primary" disabled={!team.length || busy} onClick={startBattle}>
          {busy ? "正在生成对战…" : "⚔ 开始对战 →"}
        </button>
        <div className="muted">
          {team.length
            ? `我的队伍 · ${team.length}/${MAX_TEAM} 只 · 敌方随机生成 ${team.length} 只。`
            : "请先从构建池拖入至少 1 只宝可梦。"}
        </div>
      </div>

      {notice && <div className="muted" style={{ marginBottom: 8 }}>{notice}</div>}
      {error && <div className="error-banner">{error}</div>}

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <div className="two-col">
          <div className="card">
            <div className="spread">
              <h3>📦 构建保存池 · {pool.length} 只</h3>
            </div>
            <div className="muted" style={{ marginBottom: 8 }}>拖动宝可梦到「我的队伍」即可加入</div>
            <button className="primary" style={{ width: "100%" }} onClick={() => openNewBuilder()}>
              ➕ 构建宝可梦
            </button>
            <div style={{ marginTop: 10 }}>
              {pool.map((entry) => (
                <DraggablePoolCard
                  key={entry.id}
                  entryId={entry.id}
                  pokemon={entry.pokemon}
                  onEdit={() => openEditor({ entryId: entry.id, source: "pool", pokemon: entry.pokemon })}
                  onRemove={() => removePoolEntry(entry.id)}
                />
              ))}
              {!pool.length && <div className="muted">还没有保存的宝可梦。点击「构建宝可梦」创建。</div>}
            </div>
          </div>

          <div className="card">
            <h3>⚔️ 我的队伍 · {team.length}/{MAX_TEAM}</h3>
            <div className="muted" style={{ marginBottom: 8 }}>
              当前出战队伍 · 拖动调整出战顺序 · 第一位为首发
            </div>
            <TeamDropZone active={hoverTeam}>
              <SortableContext items={teamIds} strategy={verticalListSortingStrategy}>
                {team.map((entry, idx) => (
                  <SortableTeamCard
                    key={entry.id}
                    entryId={entry.id}
                    pokemon={entry.pokemon}
                    index={idx}
                    onEdit={() => openEditor({ entryId: entry.id, source: "team", pokemon: entry.pokemon })}
                    onRemove={() => removeTeamEntry(entry.id)}
                  />
                ))}
              </SortableContext>
              {!team.length && (
                <div className="drop-hint">队伍还是空的。把宝可梦拖到这里开始组建。</div>
              )}
            </TeamDropZone>
            {team.length > 0 && (
              <div className="muted">
                出战顺序：{team.map((e, i) => `${i + 1}.${titleCase(e.pokemon.name)}`).join(" → ")}
              </div>
            )}
          </div>
        </div>

        <DragOverlay>
          {activeDrag ? (
            <div className="drag-overlay-card">
              <img src={getPokemonImage(activeDrag.pokemon.name, "thumb")} alt="" />
              <span>{titleCase(activeDrag.pokemon.name)}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {builder.open && (
        <PokemonBuilder
          catalog={catalog}
          initial={builder.initial}
          initialSpecies={builder.species}
          onBuilt={onBuilt}
          onCancel={closeBuilder}
        />
      )}
    </div>
  );
}
