import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../../types";
import { useAccount } from "../../store/account";
import { MAX_TEAM_SIZE, type TeamSide } from "../../store/teamBuilder";
import { newId, titleCase, typeColor, typeName } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { ratePokemon, rateSquadWithDistribution } from "../../utils/teamRating";
import { TypeIcon } from "../TypeIcon";
import { CheckIcon, CloseIcon, CopyIcon, PencilIcon, PlusIcon, TrashIcon } from "../Icons";
import "../../styles/vault.css";

type VaultTab = "teams" | "pokemon" | "save";

interface HoveredMon {
  pokemon: BuiltPokemon;
  x: number;
  y: number;
}

function HoverDetailCard({
  hovered,
  chart,
  onClose,
}: {
  hovered: HoveredMon;
  chart: Record<string, Record<string, number>>;
  onClose: () => void;
}) {
  const { pokemon, x, y } = hovered;
  const ind = ratePokemon(pokemon, chart);
  const w = 276;
  const h = 290;
  const left = Math.max(12, Math.min(window.innerWidth - w - 12, x + 14));
  const top = Math.max(12, Math.min(window.innerHeight - h - 12, y - 40));

  const statRows: [string, number][] = [
    ["HP", pokemon.max_hp],
    ["ATK", pokemon.stats.attack],
    ["DEF", pokemon.stats.defense],
    ["SPA", pokemon.stats.sp_attack],
    ["SPD", pokemon.stats.sp_defense],
    ["SPE", pokemon.stats.speed],
  ];

  return (
    <div
      className="vault-hover-card"
      style={{ left, top }}
      role="tooltip"
      onClick={onClose}
    >
      <div className="vault-hover-head">
        <img src={getPokemonImage(pokemon.name, "full")} alt={pokemon.name} />
        <div style={{ minWidth: 0 }}>
          <strong>{titleCase(pokemon.name)}</strong>
          <small>
            Lv.{pokemon.level} · {titleCase(pokemon.ability)}
          </small>
          <small>{pokemon.nature}</small>
          <div style={{ display: "flex", gap: 4, alignItems: "center", marginTop: 4, flexWrap: "wrap" }}>
            {pokemon.types.map((tp) => (
              <span key={tp} className={`nav-type ${tp}`} style={{ fontSize: "0.62rem", padding: "1px 6px" }}>
                {typeName(tp)}
              </span>
            ))}
            <span className={`mon-rating-pill tier-${ind.tier.toLowerCase()}`}>
              {ind.tier} · {ind.score}
            </span>
          </div>
        </div>
      </div>

      <div className="vault-hover-stats">
        {statRows.map(([label, val]) => (
          <div key={label} style={{ display: "contents" }}>
            <span style={{ color: "var(--text-dim)", fontWeight: 700 }}>{label}</span>
            <div className="vault-stat-bar">
              <div
                className="vault-stat-fill"
                style={{ width: `${Math.min(100, Math.round((val / 190) * 100))}%` }}
              />
            </div>
            <b style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{val}</b>
          </div>
        ))}
      </div>

      <div className="vault-hover-moves">
        {pokemon.moves.slice(0, 4).map((m) => (
          <div key={m.name} className="vault-hover-move">
            <TypeIcon type={m.move_type} size={12} />
            <span>{titleCase(m.name)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PokemonMiniChip({
  pokemon,
  chart,
  onHover,
  onLeave,
}: {
  pokemon: BuiltPokemon;
  chart: Record<string, Record<string, number>>;
  onHover: (h: HoveredMon) => void;
  onLeave: () => void;
}) {
  const accent = typeColor(pokemon.types[0] ?? "normal");
  const ind = ratePokemon(pokemon, chart);
  return (
    <button
      type="button"
      className="vault-mon-chip"
      style={{ "--chip-accent": accent } as CSSProperties}
      onMouseEnter={(e) => onHover({ pokemon, x: e.clientX, y: e.clientY })}
      onMouseMove={(e) => onHover({ pokemon, x: e.clientX, y: e.clientY })}
      onMouseLeave={onLeave}
      onFocus={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onHover({ pokemon, x: r.right, y: r.top });
      }}
      onBlur={onLeave}
    >
      <img src={getPokemonImage(pokemon.name, "thumb")} alt={pokemon.name} />
      <span className="vault-mon-chip-name">{titleCase(pokemon.name)}</span>
      <span className="vault-mon-chip-score">
        {ind.tier} · {ind.score}
      </span>
    </button>
  );
}

export function SquadVaultModal({
  open,
  initialTab = "teams",
  side,
  catalog,
  currentTeam,
  currentTeamName = "",
  linkedTeamId = null,
  onClose,
  onReplaceTeam,
  onTeamNameChange,
  onLinkedTeamChange,
  onNotice,
}: {
  open: boolean;
  initialTab?: VaultTab;
  side: TeamSide;
  catalog: PokedexCatalog;
  currentTeam: TeamEntryInput[];
  currentTeamName?: string;
  linkedTeamId?: string | null;
  onClose: () => void;
  onReplaceTeam: (entries: TeamEntryInput[], name?: string, savedId?: string | null) => void;
  onTeamNameChange?: (name: string) => void;
  onLinkedTeamChange?: (id: string | null, name?: string | null) => void;
  onNotice: (msg: string) => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const {
    account,
    openModal,
    saveTeam,
    updateTeam,
    renameTeam,
    duplicateTeam,
    deleteTeam,
    savePokemon,
    deletePokemon,
  } = useAccount();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<VaultTab>(initialTab);
  const [filter, setFilter] = useState<"all" | "player" | "opponent">("all");
  const [teamName, setTeamName] = useState(currentTeamName);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [hovered, setHovered] = useState<HoveredMon | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (open) setTeamName(currentTeamName);
  }, [open, currentTeamName]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) {
      setHovered(null);
      dlg.close();
    }
  }, [open]);

  if (!open) return null;

  const savedTeams = (account?.savedTeams ?? []).filter(
    (tm) => filter === "all" || tm.side === filter
  );
  const savedMons = account?.savedPokemon ?? [];

  const linkedRecord = linkedTeamId
    ? account?.savedTeams.find((tm) => tm.id === linkedTeamId) ?? null
    : null;

  const commitVaultRename = async (id: string, fallbackName: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== fallbackName) {
      await renameTeam(id, trimmed);
      if (id === linkedTeamId) onTeamNameChange?.(trimmed);
      onNotice(isZh ? `队伍已重命名为「${trimmed}」` : `Renamed team to "${trimmed}"`);
    }
    setRenamingId(null);
  };

  const handleSaveTeam = async (overwriteLinked = false) => {
    if (!account) {
      onClose();
      openModal();
      return;
    }
    if (!currentTeam.length) return;
    const label =
      teamName.trim() ||
      currentTeamName.trim() ||
      `${side === "opponent" ? "AI" : "My"} Squad · ${currentTeam.map((e) => titleCase(e.pokemon.name)).slice(0, 2).join("/")}`;
    if (overwriteLinked && linkedRecord) {
      await updateTeam(linkedRecord.id, { name: label, entries: currentTeam, side });
      onTeamNameChange?.(label);
      onLinkedTeamChange?.(linkedRecord.id, label);
      onNotice(isZh ? `已更新队伍「${label}」` : `Updated team "${label}"`);
    } else {
      await saveTeam(label, currentTeam, side);
      onTeamNameChange?.(label);
      onNotice(isZh ? `已保存队伍「${label}」` : `Saved team "${label}"`);
    }
    setTeamName(label);
    setTab("teams");
  };

  const handleSaveOne = async (entry: TeamEntryInput) => {
    if (!account) {
      onClose();
      openModal();
      return;
    }
    const ind = ratePokemon(entry.pokemon, catalog.type_chart);
    const label = `${titleCase(entry.pokemon.name)} (${ind.tier} ${ind.score})`;
    await savePokemon(label, entry.pokemon, side);
    onNotice(isZh ? `已收藏 ${label}` : `Saved ${label}`);
  };

  return (
    <dialog
      ref={dialogRef}
      className="vault-dialog"
      aria-label={isZh ? "队伍与宝可梦仓库" : "Squad Vault"}
      onClose={() => {
        setHovered(null);
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="vault-shell">
        <header className="vault-head">
          <div>
            <h2>
              {isZh
                ? `队伍与宝可梦仓库 · ${side === "opponent" ? "敌方 AI" : "我方"}`
                : `Squad Vault · ${side === "opponent" ? "AI Squad" : "My Team"}`}
            </h2>
            <small>
              {isZh
                ? "悬停或点击任意宝可梦图标查看属性、能力值与配招详情"
                : "Hover or tap any Pokémon icon to preview rating, stats, ability & moves"}
            </small>
          </div>
          <button type="button" className="arena-icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </header>

        <div className="vault-tabs" role="tablist">
          {(
            [
              ["teams", `${isZh ? "已存队伍" : "Saved Teams"} (${account?.savedTeams.length ?? 0})`],
              ["pokemon", `${isZh ? "已存宝可梦" : "Saved Pokémon"} (${savedMons.length})`],
              ["save", isZh ? "保存当前配置" : "Save Current"],
            ] as [VaultTab, string][]
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`vault-tab${tab === id ? " active" : ""}`}
              onClick={() => {
                setHovered(null);
                setTab(id);
              }}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="vault-body">
          {!account ? (
            <div className="empty-state" style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}>
              <span>
                {isZh
                  ? "登录后即可永久保存并随时调用你的队伍与单只宝可梦。"
                  : "Sign in to save and load your teams and individual Pokémon across sessions."}
              </span>
              <button
                type="button"
                className="nav-btn nav-btn-primary"
                onClick={() => {
                  onClose();
                  openModal();
                }}
              >
                {isZh ? "登录 / 创建账号" : "Sign In / Register"}
              </button>
            </div>
          ) : tab === "teams" ? (
            <>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(["all", "player", "opponent"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`nav-btn ${filter === k ? "nav-btn-primary" : "nav-btn-secondary"}`}
                    style={{ padding: "5px 12px", fontSize: "0.74rem" }}
                    onClick={() => setFilter(k)}
                  >
                    {k === "all" ? (isZh ? "全部" : "All") : k === "player" ? (isZh ? "我方" : "Player") : isZh ? "敌方 AI" : "AI"}
                  </button>
                ))}
              </div>

              {!savedTeams.length ? (
                <div className="empty-state">
                  {isZh ? "暂无已存队伍，切换到「保存当前配置」即可一键保存。" : "No saved teams yet. Switch to Save Current to store this lineup."}
                </div>
              ) : (
                savedTeams.map((tm) => {
                  const rating = rateSquadWithDistribution(tm.entries, catalog.type_chart);
                  const slots = Array.from({ length: 6 }, (_, i) => tm.entries[i] ?? null);
                  return (
                    <div key={tm.id} className="vault-team-card">
                      <div className="vault-team-head">
                        <h3>
                          {renamingId === tm.id ? (
                            <span className="team-name-editor">
                              <input
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") void commitVaultRename(tm.id, tm.name);
                                  if (e.key === "Escape") setRenamingId(null);
                                }}
                                onBlur={() => void commitVaultRename(tm.id, tm.name)}
                                maxLength={48}
                                autoFocus
                                aria-label={isZh ? "编辑队伍名称" : "Rename team"}
                                className="team-name-input"
                              />
                              <button
                                type="button"
                                className="nav-btn nav-btn-primary"
                                style={{ padding: "4px 8px", fontSize: "0.72rem" }}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => void commitVaultRename(tm.id, tm.name)}
                                aria-label={isZh ? "保存队伍名称" : "Save team name"}
                              >
                                <CheckIcon size={13} />
                              </button>
                            </span>
                          ) : (
                            <span
                              style={{ cursor: "pointer" }}
                              title={isZh ? "点击重命名队伍" : "Click to rename team"}
                              onClick={() => {
                                setRenamingId(tm.id);
                                setRenameDraft(tm.name);
                              }}
                            >
                              {tm.name}
                            </span>
                          )}
                          <span className="slot-pill">
                            {tm.side === "opponent" ? "AI" : "PLAYER"} · {rating.overallScore}
                          </span>
                        </h3>
                        <div className="vault-team-actions">
                          <button
                            type="button"
                            className="nav-btn nav-btn-primary"
                            onClick={() => {
                              onReplaceTeam(
                                tm.entries.slice(0, MAX_TEAM_SIZE).map((e) => ({
                                  id: newId(),
                                  pokemon: structuredClone(e.pokemon),
                                })),
                                tm.name,
                                tm.id
                              );
                              onNotice(isZh ? `已载入队伍「${tm.name}」` : `Loaded "${tm.name}"`);
                              onClose();
                            }}
                          >
                            {isZh ? "载入当前队伍" : "Load Squad"}
                          </button>
                          <button
                            type="button"
                            className="nav-btn nav-btn-secondary"
                            title={isZh ? "重命名" : "Rename"}
                            aria-label={isZh ? `重命名 ${tm.name}` : `Rename ${tm.name}`}
                            onClick={() => {
                              setRenamingId(tm.id);
                              setRenameDraft(tm.name);
                            }}
                          >
                            <PencilIcon size={13} />
                          </button>
                          <button
                            type="button"
                            className="nav-btn nav-btn-secondary"
                            title={isZh ? "复制" : "Clone"}
                            onClick={() => void duplicateTeam(tm.id)}
                          >
                            <CopyIcon size={13} />
                          </button>
                          <button
                            type="button"
                            className="nav-btn nav-btn-secondary"
                            aria-label={`Delete ${tm.name}`}
                            onClick={() => void deleteTeam(tm.id)}
                          >
                            <TrashIcon size={13} />
                          </button>
                        </div>
                      </div>

                      <div className="vault-icon-strip">
                        {slots.map((entry, idx) =>
                          entry ? (
                            <PokemonMiniChip
                              key={entry.id || `${tm.id}-${idx}`}
                              pokemon={entry.pokemon}
                              chart={catalog.type_chart}
                              onHover={setHovered}
                              onLeave={() => setHovered(null)}
                            />
                          ) : (
                            <div key={`empty-${idx}`} className="vault-mon-chip empty">
                              <PlusIcon size={14} />
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </>
          ) : tab === "pokemon" ? (
            !savedMons.length ? (
              <div className="empty-state">
                {isZh ? "暂无已存单只宝可梦，点击「保存当前配置」即可逐只收藏。" : "No saved Pokémon yet. Save individual members from Save Current."}
              </div>
            ) : (
              <div className="vault-mon-grid">
                {savedMons.map((m) => (
                  <div key={m.id} className="vault-saved-mon-tile">
                    <PokemonMiniChip
                      pokemon={m.pokemon}
                      chart={catalog.type_chart}
                      onHover={setHovered}
                      onLeave={() => setHovered(null)}
                    />
                    <div className="vault-saved-mon-btns">
                      <button
                        type="button"
                        className="nav-btn nav-btn-primary"
                        disabled={currentTeam.length >= MAX_TEAM_SIZE}
                        onClick={() => {
                          onReplaceTeam([
                            ...currentTeam,
                            { id: newId(), pokemon: structuredClone(m.pokemon) },
                          ]);
                          onNotice(isZh ? `已添加 ${titleCase(m.pokemon.name)}` : `Added ${titleCase(m.pokemon.name)}`);
                        }}
                      >
                        {isZh ? "+ 加入" : "+ Add"}
                      </button>
                      <button
                        type="button"
                        className="nav-btn nav-btn-secondary"
                        aria-label={`Delete ${m.label}`}
                        onClick={() => void deletePokemon(m.id)}
                      >
                        <TrashIcon size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <>
              <div className="vault-save-row">
                <input
                  value={teamName}
                  maxLength={48}
                  onChange={(e) => {
                    setTeamName(e.target.value);
                    onTeamNameChange?.(e.target.value);
                  }}
                  placeholder={isZh ? "输入队伍名称（如：关都雨天队）…" : "Name this squad (e.g. Kanto Rain)…"}
                />
                {linkedRecord && (
                  <button
                    type="button"
                    className="nav-btn nav-btn-primary"
                    disabled={!currentTeam.length}
                    onClick={() => void handleSaveTeam(true)}
                  >
                    {isZh ? "保存覆盖原队伍" : "Update Saved"}
                  </button>
                )}
                <button
                  type="button"
                  className={`nav-btn ${linkedRecord ? "nav-btn-secondary" : "nav-btn-primary"}`}
                  disabled={!currentTeam.length}
                  onClick={() => void handleSaveTeam(false)}
                >
                  {linkedRecord
                    ? isZh
                      ? "另存为新队伍"
                      : "Save as New"
                    : isZh
                      ? "保存整支队伍"
                      : "Save Full Squad"}
                </button>
              </div>

              <small className="muted">
                {isZh
                  ? "或者点击下方单只宝可梦图标单独收藏："
                  : "Or bookmark any individual Pokémon below:"}
              </small>
              <div className="vault-icon-strip">
                {Array.from({ length: 6 }, (_, i) => currentTeam[i] ?? null).map((entry, idx) =>
                  entry ? (
                    <div key={entry.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <PokemonMiniChip
                        pokemon={entry.pokemon}
                        chart={catalog.type_chart}
                        onHover={setHovered}
                        onLeave={() => setHovered(null)}
                      />
                      <button
                        type="button"
                        className="nav-btn nav-btn-secondary"
                        style={{ padding: "4px 6px", fontSize: "0.68rem", justifyContent: "center" }}
                        onClick={() => void handleSaveOne(entry)}
                      >
                        {isZh ? "收藏单只" : "Save"}
                      </button>
                    </div>
                  ) : (
                    <div key={`empty-${idx}`} className="vault-mon-chip empty">
                      <PlusIcon size={14} />
                    </div>
                  )
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {hovered && (
        <HoverDetailCard
          hovered={hovered}
          chart={catalog.type_chart}
          onClose={() => setHovered(null)}
        />
      )}
    </dialog>
  );
}
