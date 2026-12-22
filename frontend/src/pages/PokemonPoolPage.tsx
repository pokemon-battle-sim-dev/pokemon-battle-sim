// Dedicated Grouped Pokémon Pool page (Desktop & Mobile responsive).
//
// Lets players organize reusable Pokémon into named groups, search/add from
// the full 1,025-species National Dex, and jump straight into Team Builder
// (`onBuildSpecies`) or Tier List.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import {
  addSpeciesToGroup,
  createPoolGroup,
  deletePoolGroup,
  loadPoolGroups,
  removeSpeciesFromGroup,
  renamePoolGroup,
  savePoolGroups,
  type PokemonPoolGroup,
} from "../data/pokemonPool";
import { filterAndSortSpecies, titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { TypeIcon } from "../components/TypeIcon";
import {
  CheckIcon,
  LayersIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
} from "../components/Icons";

export function PokemonPoolPage({
  catalog,
  onBuildSpecies,
}: {
  catalog: PokedexCatalog | null;
  onBuildSpecies: (species: string) => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");

  const [groups, setGroups] = useState<PokemonPoolGroup[]>(() => loadPoolGroups());
  const [activeId, setActiveId] = useState<string>(() => loadPoolGroups()[0]?.id ?? "pool-core");
  const [newGroupName, setNewGroupName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    savePoolGroups(groups);
  }, [groups]);

  const activeGroup = groups.find((g) => g.id === activeId) ?? groups[0];

  const catalogMatches = useMemo(() => {
    if (!catalog) return [];
    const list = filterAndSortSpecies(catalog, query, null, "asc");
    return list.slice(0, 36);
  }, [catalog, query]);

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const next = createPoolGroup(groups, newGroupName);
    if (next.length > groups.length) {
      setGroups(next);
      setActiveId(next[next.length - 1].id);
      setNewGroupName("");
    }
  };

  const commitRename = (id: string) => {
    setGroups((prev) => renamePoolGroup(prev, id, renameDraft));
    setRenamingId(null);
  };

  return (
    <div className="app flex flex-col gap-5 pb-24 lg:pb-8">
      <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-primary-text">
              <LayersIcon size={13} />
              <span>{isZh ? "我的宝可梦池" : "Pokémon Pool"}</span>
            </div>
            <h2 className="m-0 mt-2.5 font-heading text-2xl font-semibold text-fg sm:text-3xl">
              {isZh ? "分组管理你的常用宝可梦池" : "Organize Your Pokémon Pool Groups"}
            </h2>
            <p className="m-0 mt-1.5 text-sm text-fg-secondary">
              {isZh
                ? "把常用核心、雨天队或特定战术宝可梦分组保存；可在组队页面直接构筑，或在 Tier List 中切换评测。"
                : "Group favorite cores and tactical picks — build from them in Team Builder or rank them in Tier List."}
            </p>
          </div>
          <span className="self-start rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-fg-secondary sm:self-center">
            {groups.length} {isZh ? "个分组" : "groups"}
          </span>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Left / Top: Group Selector & Creator */}
        <aside className="flex flex-col gap-3 rounded-3xl border border-border bg-surface-raised p-4 shadow-md">
          <form onSubmit={handleCreateGroup} className="flex gap-2">
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              maxLength={40}
              placeholder={isZh ? "新建分组名称…" : "New group name…"}
              aria-label={isZh ? "新建分组名称" : "New group name"}
              className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-on-primary"
            >
              <PlusIcon size={14} />
              <span>{isZh ? "新建" : "Add"}</span>
            </button>
          </form>

          <div className="flex flex-col gap-1.5">
            {groups.map((g) => {
              const active = g.id === activeGroup?.id;
              return (
                <div
                  key={g.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 transition-all ${
                    active
                      ? "border-primary bg-primary/10 text-fg"
                      : "border-border bg-surface text-fg-secondary hover:bg-surface-hover"
                  }`}
                >
                  {renamingId === g.id ? (
                    <div className="flex flex-1 items-center gap-1.5">
                      <input
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(g.id);
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                        autoFocus
                        maxLength={40}
                        className="min-w-0 flex-1 rounded-lg border border-primary bg-surface px-2 py-1 text-xs text-fg"
                      />
                      <button
                        type="button"
                        onClick={() => commitRename(g.id)}
                        className="rounded-lg bg-primary p-1 text-on-primary"
                        aria-label="Save group name"
                      >
                        <CheckIcon size={12} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveId(g.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    >
                      <span className="truncate text-xs font-semibold">{g.name}</span>
                      <span className="rounded-full bg-surface-raised px-2 py-0.5 text-2xs font-bold">
                        {g.species.length}
                      </span>
                    </button>
                  )}

                  {renamingId !== g.id && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(g.id);
                          setRenameDraft(g.name);
                        }}
                        aria-label={`Rename ${g.name}`}
                        className="rounded-lg p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
                      >
                        <PencilIcon size={12} />
                      </button>
                      {groups.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = deletePoolGroup(groups, g.id);
                            setGroups(next);
                            if (activeId === g.id) setActiveId(next[0].id);
                          }}
                          aria-label={`Delete ${g.name}`}
                          className="rounded-lg p-1 text-fg-secondary hover:bg-danger/10 hover:text-danger"
                        >
                          <TrashIcon size={12} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right / Main: Group Members + Add Species from National Dex */}
        <div className="flex flex-col gap-5">
          <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 font-heading text-lg font-semibold text-fg">
                {activeGroup?.name} ({activeGroup?.species.length ?? 0})
              </h3>
              <span className="text-xs text-fg-secondary">
                {isZh ? "点击「去构筑」直接带入组队编辑器" : "Click Build to configure in Team Builder"}
              </span>
            </div>

            {!activeGroup || activeGroup.species.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-border p-6 text-center text-xs text-fg-secondary">
                {isZh
                  ? "该分组暂无宝可梦，在下方图鉴搜索中点击「加入分组」即可添加。"
                  : "This group is empty. Add species from the National Dex picker below."}
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {activeGroup.species.map((sp) => {
                  const prof = catalog?.pokemon[sp];
                  return (
                    <div
                      key={sp}
                      className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3"
                    >
                      <div className="flex items-center gap-2">
                        <img
                          src={getPokemonImage(sp, "thumb")}
                          alt={sp}
                          className="h-11 w-11 shrink-0 object-contain"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-fg">
                            {titleCase(sp)}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1">
                            {(prof?.types ?? []).map((tp) => (
                              <TypeIcon key={tp} type={tp} size={12} />
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => onBuildSpecies(sp)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-primary px-2 py-1.5 text-2xs font-semibold text-on-primary"
                        >
                          <SparklesIcon size={11} />
                          <span>{isZh ? "去构筑" : "Build"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setGroups((prev) => removeSpeciesFromGroup(prev, activeGroup.id, sp))
                          }
                          aria-label={`Remove ${sp}`}
                          className="inline-flex items-center justify-center rounded-xl border border-border bg-surface-raised px-2 py-1.5 text-2xs text-fg-secondary hover:text-danger"
                        >
                          <TrashIcon size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {catalog && activeGroup && (
            <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-md">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="m-0 font-heading text-base font-semibold text-fg">
                  {isZh ? `添加宝可梦到「${activeGroup.name}」` : `Add Species to "${activeGroup.name}"`}
                </h3>
                <div className="relative w-full sm:w-64">
                  <SearchIcon
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-secondary"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={isZh ? "搜索宝可梦…" : "Search Pokémon…"}
                    className="w-full rounded-xl border border-border bg-surface py-1.5 pl-8 pr-3 text-xs text-fg"
                  />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {catalogMatches.map((sp) => {
                  const inGroup = activeGroup.species.includes(sp);
                  return (
                    <button
                      key={sp}
                      type="button"
                      disabled={inGroup}
                      onClick={() =>
                        setGroups((prev) => addSpeciesToGroup(prev, activeGroup.id, sp))
                      }
                      className={`flex flex-col items-center gap-1 rounded-2xl border p-2 text-center transition-all ${
                        inGroup
                          ? "border-primary/40 bg-primary/10 opacity-65"
                          : "border-border bg-surface hover:border-primary/50 hover:bg-surface-hover"
                      }`}
                    >
                      <img
                        src={getPokemonImage(sp, "thumb")}
                        alt={sp}
                        loading="lazy"
                        className="h-10 w-10 object-contain"
                      />
                      <span className="w-full truncate text-2xs font-semibold text-fg">
                        {titleCase(sp)}
                      </span>
                      <span className="text-2xs text-primary-text">
                        {inGroup ? (isZh ? "已在组内" : "Added") : isZh ? "+ 加入" : "+ Add"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
