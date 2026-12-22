import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import type { AccountHubTab } from "../components/account/AccountDropdown";
import { SavedTeamDeckCard } from "../components/account/SavedTeamDeckCard";
import { BattleSummaryPanel } from "../components/battle/BattleSummaryPanel";
import { TeamPokemonCard } from "../components/team/TeamPokemonCard";
import { useAccount } from "../store/account";
import { MAX_TEAM_SIZE, useTeamBuilder } from "../store/teamBuilder";
import { ALL_TYPES, newId, titleCase, typeName } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { ratePokemon } from "../utils/teamRating";
import {
  BANNER_PRESETS,
  TRAINER_TITLES,
  computeBattlePoints,
} from "../utils/trainerProfile";
import { ArrowLeftIcon, SwordsIcon, TrashIcon } from "../components/Icons";
import { ThemePicker } from "../theme/ThemePicker";
import { ProfileBannerCard } from "../components/account/ProfileBannerCard";
import { MasteryEvolutionCard } from "../components/account/MasteryEvolutionCard";
import { DayReceiptCard } from "../components/account/DayReceiptCard";
import "../styles/account-hub.css";
import "../styles/account-art.css";

export function AccountPage({
  catalog,
  initialTab = "overview",
  initialHistoryId = null,
  onTabChange,
  onHistoryIdChange,
  onOpenBuilder,
  onBack,
}: {
  catalog: PokedexCatalog | null;
  initialTab?: AccountHubTab;
  initialHistoryId?: string | null;
  onTabChange?: (tab: AccountHubTab) => void;
  onHistoryIdChange?: (id: string | null) => void;
  onOpenBuilder: () => void;
  onBack: () => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const {
    account,
    trainerStats,
    openModal,
    updateProfile,
    duplicateTeam,
    renameTeam,
    deleteTeam,
    deletePokemon,
    deleteBattleHistory,
  } = useAccount();
  const {
    replaceTeam,
    setLinkedTeam,
    addToTeam,
    team: currentPlayerTeam,
    opponentTeam: currentOppTeam,
  } = useTeamBuilder();

  const [tab, setTab] = useState<AccountHubTab>(initialTab);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(initialHistoryId);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  useEffect(() => {
    setSelectedHistoryId(initialHistoryId);
  }, [initialHistoryId]);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(account?.displayName ?? "");
  const [bio, setBio] = useState(account?.bio ?? "");
  const [avatarSpecies, setAvatarSpecies] = useState(account?.avatarSpecies ?? "pikachu");
  const [bannerColor, setBannerColor] = useState(account?.bannerColor ?? "ocean");
  const [favoriteType, setFavoriteType] = useState(account?.favoriteType ?? "electric");
  const [equippedTitle, setEquippedTitle] = useState(
    account?.equippedTitle ?? trainerStats.activeTitle.id
  );
  const [teamFilter, setTeamFilter] = useState<"all" | "player" | "opponent">("all");
  const [teamSearch, setTeamSearch] = useState("");
  const [historyFilter, setHistoryFilter] = useState<
    "all" | "win" | "lose" | "local" | "tower" | "pvp" | "online"
  >("all");
  const [historySort, setHistorySort] = useState<
    "newest" | "oldest" | "turns_desc" | "turns_asc"
  >("newest");
  const [toast, setToast] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    const raw = account?.battleHistory ?? [];
    const list = raw.filter((h) => {
      const cat = (h.category ?? h.mode ?? "").toLowerCase();
      if (historyFilter === "win") return h.winner === "player";
      if (historyFilter === "lose") return h.winner === "opponent";
      if (historyFilter === "local") return cat === "local";
      if (historyFilter === "tower") return cat === "tower";
      if (historyFilter === "pvp") return cat === "pvp";
      if (historyFilter === "online") return cat === "online";
      return true;
    });
    return [...list].sort((a, b) => {
      if (historySort === "oldest") return a.endedAt - b.endedAt;
      if (historySort === "turns_desc") return b.turnCount - a.turnCount || b.endedAt - a.endedAt;
      if (historySort === "turns_asc") return a.turnCount - b.turnCount || b.endedAt - a.endedAt;
      return b.endedAt - a.endedAt;
    });
  }, [account?.battleHistory, historyFilter, historySort]);

  const typeChart = catalog?.type_chart ?? {};
  const speciesList = useMemo(
    () => (catalog?.names?.length ? catalog.names : ["pikachu", "charizard", "blastoise", "venusaur", "gengar", "dragonite"]),
    [catalog]
  );

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  };

  const switchTab = (next: AccountHubTab) => {
    setTab(next);
    onTabChange?.(next);
  };

  if (!account) {
    const welcomePoints = isZh
      ? [
          { title: "训练家名片", body: "自定义头像、横幅、简介与头衔，记录你的每一步成长。" },
          { title: "队伍与图鉴收藏", body: "把构筑好的队伍和单只宝可梦存进仓库，随时载入继续调整。" },
          { title: "对战履历", body: "自动整理本地与在线对战的胜负记录，回看积分和进度。" },
        ]
      : [
          { title: "Trainer card", body: "Customize your avatar, banner, bio and title as your journey grows." },
          { title: "Squads & collection", body: "Keep built squads and individual Pokémon in one visual vault, ready to reload." },
          { title: "Battle history", body: "Review local and online results, rating points and progress in one place." },
        ];
    return (
      <div className="app acct-hub-page acct-signedout-page">
        <div className="page-heading">
          <div>
            <div className="nav-kicker">{isZh ? "训练家资料" : "Trainer profile"}</div>
            <h1>{isZh ? "你的训练家名片" : "Your trainer card"}</h1>
            <p>
              {isZh
                ? "登录或创建本地离线账号，让每一场对战都留下记录。"
                : "Sign in or create a local offline account so every battle leaves a record."}
            </p>
          </div>
          <button type="button" className="nav-btn nav-btn-quiet" onClick={onBack}>
            <ArrowLeftIcon size={15} />
            <span>{isZh ? "返回" : "Back"}</span>
          </button>
        </div>

        <section className="acct-welcome">
          <div className="acct-welcome-copy">
            <span className="acct-welcome-eyebrow">
              {isZh ? "尚未登录训练家账号" : "You are signed out"}
            </span>
            <h2>{isZh ? "踏上你的训练家之旅。" : "Start your trainer journey."}</h2>
            <p>
              {isZh
                ? "登录或创建本地离线账号后即可自定义个人主页、头衔、积分，并可视化管理保存的队伍与对战记录。"
                : "Sign in or create a local offline account to customize your profile, titles, rating points, saved teams, and battle history."}
            </p>
            <div className="acct-welcome-actions">
              <button type="button" className="nav-btn nav-btn-primary" onClick={openModal}>
                <span>{isZh ? "登录 / 注册" : "Sign in / Register"}</span>
              </button>
              <span className="acct-welcome-note">
                {isZh ? "本地离线账号无需邮箱，进度只保存在这台设备。" : "Local offline accounts need no email and stay on this device."}
              </span>
            </div>
          </div>
          <div className="acct-welcome-traits">
            {welcomePoints.map((point, index) => (
              <article key={point.title} className="acct-welcome-trait">
                <span className="acct-welcome-trait-num">0{index + 1}</span>
                <div>
                  <strong>{point.title}</strong>
                  <p>{point.body}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const activeTitle = trainerStats.activeTitle;

  const openEditor = () => {
    setDisplayName(account.displayName);
    setBio(account.bio ?? "");
    setAvatarSpecies(account.avatarSpecies ?? "pikachu");
    setBannerColor(account.bannerColor ?? "ocean");
    setFavoriteType(account.favoriteType ?? "electric");
    setEquippedTitle(account.equippedTitle ?? trainerStats.activeTitle.id);
    setEditing((v) => !v);
  };

  const saveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateProfile({
      displayName,
      bio,
      avatarSpecies,
      bannerColor,
      favoriteType,
      equippedTitle,
    });
    setEditing(false);
    flash(isZh ? "个人资料已保存" : "Profile updated!");
  };

  const filteredTeams = account.savedTeams.filter((tm) => {
    if (teamFilter !== "all" && tm.side !== teamFilter) return false;
    if (teamSearch.trim()) {
      const q = teamSearch.trim().toLowerCase();
      const hay = `${tm.name} ${tm.entries.map((e) => e.pokemon.name).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const openHistorySummary = (id: string) => {
    setSelectedHistoryId(id);
    setTab("history");
    onHistoryIdChange?.(id);
  };

  const closeHistorySummary = () => {
    setSelectedHistoryId(null);
    onHistoryIdChange?.(null);
  };

  const selectedHistory = selectedHistoryId
    ? account.battleHistory.find((h) => h.id === selectedHistoryId) ?? null
    : null;

  if (selectedHistory?.summarySnapshot) {
    return (
      <main id="account-history-summary" className="arena-shell arena-shell--summary">
        <div className="arena-strip arena-strip--summary">
          <div className="arena-strip-left">
            <span className={`arena-mode-chip${selectedHistory.mode === "local" ? " local" : " online"}`}>
              <i aria-hidden="true" />
              <span>{selectedHistory.mode === "local" ? "LOCAL" : "ONLINE"}</span>
            </span>
            {selectedHistory.summarySnapshot.aiBadge && (
              <span className="ai-tier-badge">{selectedHistory.summarySnapshot.aiBadge}</span>
            )}
            <span className="arena-turn-chip">
              <small>{isZh ? "回放结算" : "SAVED"}</small>
              <b>{selectedHistory.turnCount}T</b>
            </span>
          </div>
          <div className="arena-strip-actions">
            <small className="muted hide-mobile">
              {new Date(selectedHistory.endedAt).toLocaleString()}
            </small>
            <button type="button" className="arena-icon-btn" onClick={closeHistorySummary}>
              <ArrowLeftIcon size={14} />
              <span>{isZh ? "返回对战记录" : "Back to History"}</span>
            </button>
          </div>
        </div>

        <BattleSummaryPanel
          winner={selectedHistory.winner}
          turnCount={selectedHistory.turnCount}
          events={selectedHistory.summarySnapshot.events}
          playerTeam={selectedHistory.summarySnapshot.playerTeam}
          opponentTeam={selectedHistory.summarySnapshot.opponentTeam}
          aiBadge={selectedHistory.summarySnapshot.aiBadge}
          isLocal={selectedHistory.mode === "local"}
          onReturn={closeHistorySummary}
          showRewards={false}
        />
      </main>
    );
  }

  const loadTeamTo = (teamId: string, side: "player" | "opponent") => {
    const rec = account.savedTeams.find((x) => x.id === teamId);
    if (!rec) return;
    replaceTeam(
      rec.entries.slice(0, MAX_TEAM_SIZE).map((e) => ({
        id: newId(),
        pokemon: structuredClone(e.pokemon),
      })),
      side
    );
    setLinkedTeam(rec.id, rec.name, side);
    flash(
      isZh
        ? `已将「${rec.name}」载入${side === "opponent" ? "敌方 AI" : "我方"}队伍`
        : `Loaded "${rec.name}" to ${side === "opponent" ? "AI" : "Player"} team`
    );
    onOpenBuilder();
  };

  const addSavedMonTo = (monId: string, side: "player" | "opponent") => {
    const rec = account.savedPokemon.find((m) => m.id === monId);
    if (!rec) return;
    const currentLen = side === "opponent" ? currentOppTeam.length : currentPlayerTeam.length;
    if (currentLen >= MAX_TEAM_SIZE) {
      flash(isZh ? `队伍已满（最多 ${MAX_TEAM_SIZE} 只）` : `Team is full (max ${MAX_TEAM_SIZE})`);
      return;
    }
    addToTeam(rec.pokemon, side);
    flash(
      isZh
        ? `已将 ${titleCase(rec.pokemon.name)} 加入${side === "opponent" ? "敌方" : "我方"}队伍`
        : `Added ${titleCase(rec.pokemon.name)} to ${side === "opponent" ? "AI" : "Player"} team`
    );
  };

  return (
    <div className="app acct-hub-page">
      <div className="page-heading acct-page-heading">
        <div>
          <div className="nav-kicker">{isZh ? "训练家资料" : "Trainer profile"}</div>
          <h1>{isZh ? "你的训练家名片" : "Your trainer card"}</h1>
          <p>
            {isZh
              ? "编辑你的形象与头衔，并回看每一场已结算的对战。"
              : "Shape your trainer identity and look back at every settled battle."}
          </p>
        </div>
        <div className="acct-page-actions">
          <button type="button" className="nav-btn nav-btn-secondary" onClick={onBack}>
            <ArrowLeftIcon size={15} />
            <span>{isZh ? "返回" : "Back"}</span>
          </button>
          <button type="button" className="nav-btn nav-btn-secondary" onClick={onOpenBuilder}>
            <SwordsIcon size={15} />
            <span>{isZh ? "前往组队向导" : "Team Builder"}</span>
          </button>
        </div>
      </div>

      <div className="acct-art-layout">
        <main className="acct-main acct-art-main">
          {toast && (
            <div className="nav-chip acct-toast" role="status">
              {toast}
            </div>
          )}

          <ProfileBannerCard
            account={account}
            trainerStats={trainerStats}
            isZh={isZh}
            editing={editing}
            onToggleEdit={openEditor}
          >
            <form className="acct-edit-form" onSubmit={(e) => void saveEditor(e)}>
              <label>
                {isZh ? "显示名称" : "Display Name"}
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={32} />
              </label>
              <label>
                {isZh ? "个人宣言 / 简介" : "Bio / Motto"}
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={160}
                  placeholder={isZh ? "写一句你的训练家信条…" : "Your trainer motto…"}
                />
              </label>
              <label>
                {isZh ? "头像宝可梦" : "Avatar Pokémon"}
                <select value={avatarSpecies} onChange={(e) => setAvatarSpecies(e.target.value)}>
                  {speciesList.map((sp) => (
                    <option key={sp} value={sp}>
                      {titleCase(sp)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {isZh ? "最喜爱属性" : "Favorite Type"}
                <select value={favoriteType} onChange={(e) => setFavoriteType(e.target.value)}>
                  {ALL_TYPES.map((tp) => (
                    <option key={tp} value={tp}>
                      {typeName(tp)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {isZh ? "横幅主题配色" : "Banner Theme"}
                <div className="acct-banner-swatches">
                  {BANNER_PRESETS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className={`acct-swatch${bannerColor === b.id ? " active" : ""}`}
                      style={{ background: b.gradient }}
                      title={b.label}
                      aria-label={b.label}
                      onClick={() => setBannerColor(b.id)}
                    />
                  ))}
                </div>
              </label>
              <label>
                {isZh ? "佩戴头衔" : "Equipped Title"}
                <select value={equippedTitle} onChange={(e) => setEquippedTitle(e.target.value)}>
                  {TRAINER_TITLES.map((tInfo) => {
                    const unlocked = trainerStats.unlockedTitles.some((u) => u.id === tInfo.id);
                    return (
                      <option key={tInfo.id} value={tInfo.id} disabled={!unlocked}>
                        {isZh ? tInfo.nameZh : tInfo.nameEn}
                        {!unlocked ? (isZh ? "（未解锁）" : " (Locked)") : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
              <button type="submit" className="nav-btn nav-btn-primary">
                {isZh ? "保存更改" : "Save Profile"}
              </button>
            </form>
          </ProfileBannerCard>

          <div className="acct-hub-tabs" role="tablist">
            {(
              [
                ["overview", isZh ? "总览与头衔" : "Overview"],
                ["teams", `${isZh ? "保存的队伍" : "Saved Teams"} (${account.savedTeams.length})`],
                ["pokemon", `${isZh ? "保存的宝可梦" : "Saved Pokémon"} (${account.savedPokemon.length})`],
                ["history", `${isZh ? "对战记录" : "Battle History"} (${account.battleHistory.length})`],
              ] as [AccountHubTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`acct-hub-tab${tab === id ? " active" : ""}`}
                onClick={() => switchTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "overview" && (
            <>
              <MasteryEvolutionCard points={trainerStats.points} isZh={isZh} />
              <ThemePicker />
              <section>
                <h2 style={{ margin: "0 0 10px", fontSize: "1.05rem" }}>
                  {isZh ? "头衔与成就墙" : "Titles & Achievements"}
                </h2>
                <div className="acct-titles-grid">
                  {TRAINER_TITLES.map((tInfo) => {
                    const unlocked = trainerStats.unlockedTitles.some((u) => u.id === tInfo.id);
                    const equipped = activeTitle.id === tInfo.id;
                    return (
                      <div
                        key={tInfo.id}
                        className={`acct-title-card${unlocked ? " unlocked" : ""}${equipped ? " equipped" : ""}`}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                          <span className={`title-badge tone-${tInfo.tone}`}>
                            {isZh ? tInfo.nameZh : tInfo.nameEn}
                          </span>
                          {unlocked && !equipped && (
                            <button
                              type="button"
                              className="tiny-icon"
                              style={{ width: "auto", padding: "2px 8px", fontSize: "0.68rem" }}
                              onClick={() => {
                                void updateProfile({ equippedTitle: tInfo.id });
                                flash(isZh ? `已佩戴「${tInfo.nameZh}」` : `Equipped ${tInfo.nameEn}`);
                              }}
                            >
                              {isZh ? "佩戴" : "Equip"}
                            </button>
                          )}
                          {equipped && <small style={{ color: "var(--color-success)", fontWeight: 700 }}>{isZh ? "佩戴中" : "Active"}</small>}
                        </div>
                        <small>{isZh ? tInfo.descZh : tInfo.descEn}</small>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                    {isZh ? "置顶队伍" : "Featured Saved Teams"}
                  </h2>
                  {account.savedTeams.length > 0 && (
                    <button type="button" className="nav-btn nav-btn-secondary" style={{ padding: "5px 11px", fontSize: "0.74rem" }} onClick={() => switchTab("teams")}>
                      {isZh ? "查看全部" : "View All"}
                    </button>
                  )}
                </div>
                {!account.savedTeams.length ? (
                  <div className="empty-state">
                    {isZh
                      ? "还没有保存的队伍，在组队向导中保存一支队伍即可在这里以 6 槽位卡片展示。"
                      : "No saved teams yet. Save a squad inside the Team Builder wizard to showcase it here."}
                  </div>
                ) : (
                  <div className="pb-deck-list">
                    {account.savedTeams.slice(0, 2).map((rec) => (
                      <SavedTeamDeckCard
                        key={rec.id}
                        record={rec}
                        typeChart={typeChart}
                        onLoadToSide={(side) => loadTeamTo(rec.id, side)}
                        onDuplicate={() => void duplicateTeam(rec.id)}
                        onRename={(name) => void renameTeam(rec.id, name)}
                        onDelete={() => void deleteTeam(rec.id)}
                      />
                    ))}
                  </div>
                )}
              </section>

              <section>
                <h2 style={{ margin: "0 0 10px", fontSize: "1.05rem" }}>
                  {isZh ? "最近对战" : "Recent Matches"}
                </h2>
                {!account.battleHistory.length ? (
                  <div className="empty-state">
                    {isZh ? "暂无对战记录，完成一局对战即可自动记录并累积积分！" : "No matches recorded yet. Finish a battle to earn points and unlock titles!"}
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {account.battleHistory.slice(0, 5).map((h) => {
                      const cls = h.winner === "player" ? "win" : h.winner === "opponent" ? "lose" : "draw";
                      return (
                        <div
                          key={h.id}
                          className={`acct-history-card${h.summarySnapshot ? " clickable" : ""}`}
                          onClick={h.summarySnapshot ? () => openHistorySummary(h.id) : undefined}
                        >
                          <div className="acct-history-matchup">
                            <div className="acct-history-sprites">
                              {h.playerTeamNames.slice(0, 6).map((n, i) => (
                                <img key={`${h.id}-p-${i}`} src={getPokemonImage(n, "thumb")} alt={n} />
                              ))}
                            </div>
                            <strong style={{ fontSize: "0.78rem", color: "var(--text-dim)" }}>VS</strong>
                            <div className="acct-history-sprites">
                              {h.opponentTeamNames.slice(0, 6).map((n, i) => (
                                <img key={`${h.id}-o-${i}`} src={getPokemonImage(n, "thumb")} alt={n} />
                              ))}
                            </div>
                            <small className="muted">
                              {h.mode.toUpperCase()}
                              {h.aiDifficulty ? ` · ${h.aiDifficulty.toUpperCase()}` : ""} · {h.turnCount}T
                            </small>
                          </div>
                          <div className="acct-history-right">
                            <span className="acct-pts-pill">+{computeBattlePoints(h)} pts</span>
                            <span className={`acct-history-badge ${cls}`}>
                              {h.winner === "player" ? "WIN" : h.winner === "opponent" ? "LOSS" : "DRAW"}
                            </span>
                            <button
                              type="button"
                              className="nav-btn nav-btn-secondary acct-history-summary-btn"
                              disabled={!h.summarySnapshot}
                              onClick={(e) => {
                                e.stopPropagation();
                                openHistorySummary(h.id);
                              }}
                            >
                              {h.summarySnapshot
                                ? isZh
                                  ? "查看结算页"
                                  : "Summary"
                                : isZh
                                  ? "无快照"
                                  : "No data"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === "teams" && (
            <>
              <div className="acct-filter-bar">
                <div className="acct-filter-pills">
                  {(
                    [
                      ["all", isZh ? "全部" : "All"],
                      ["player", isZh ? "我方队伍" : "Player"],
                      ["opponent", isZh ? "敌方 AI" : "AI Squads"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`acct-filter-pill${teamFilter === k ? " active" : ""}`}
                      onClick={() => setTeamFilter(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <input
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.target.value)}
                  placeholder={isZh ? "搜索队伍名或宝可梦…" : "Search teams or species…"}
                  style={{
                    padding: "7px 12px",
                    borderRadius: 10,
                    border: "1px solid var(--border-strong)",
                    background: "var(--surface-2)",
                    color: "var(--text)",
                    fontSize: "0.8rem",
                    minWidth: 200,
                  }}
                />
              </div>

              {!filteredTeams.length ? (
                <div className="empty-state">
                  {isZh ? "没有匹配的保存队伍。" : "No matching saved teams."}
                </div>
              ) : (
                <div className="pb-deck-list">
                  {filteredTeams.map((rec) => (
                    <SavedTeamDeckCard
                      key={rec.id}
                      record={rec}
                      typeChart={typeChart}
                      onLoadToSide={(side) => loadTeamTo(rec.id, side)}
                      onDuplicate={() => void duplicateTeam(rec.id)}
                      onRename={(name) => void renameTeam(rec.id, name)}
                      onDelete={() => void deleteTeam(rec.id)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {tab === "pokemon" && (
            !account.savedPokemon.length ? (
              <div className="empty-state">
                {isZh ? "还没有保存单只宝可梦，点击队伍卡片右上角的保存图标即可收藏。" : "No saved Pokémon yet. Click the Save icon on any squad card to store it here."}
              </div>
            ) : (
              <div className="acct-mon-gallery">
                {account.savedPokemon.map((m) => (
                  <div key={m.id} className="acct-mon-wrap">
                    <TeamPokemonCard
                      id={m.id}
                      pokemon={m.pokemon}
                      individualRating={
                        catalog ? ratePokemon(m.pokemon, catalog.type_chart) : undefined
                      }
                    />
                    <div className="acct-mon-actions">
                      <button
                        type="button"
                        className="nav-btn nav-btn-primary"
                        onClick={() => addSavedMonTo(m.id, "player")}
                      >
                        {isZh ? "+ 我方" : "+ Player"}
                      </button>
                      <button
                        type="button"
                        className="nav-btn nav-btn-secondary"
                        onClick={() => addSavedMonTo(m.id, "opponent")}
                      >
                        {isZh ? "+ 敌方" : "+ AI"}
                      </button>
                      <button
                        type="button"
                        className="nav-btn nav-btn-secondary"
                        aria-label={`Delete ${m.label}`}
                        onClick={() => void deletePokemon(m.id)}
                      >
                        <TrashIcon size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === "history" && (
            <>
              <div className="acct-filter-bar">
                <div className="acct-filter-pills">
                  {(
                    [
                      ["all", isZh ? "全部" : "All"],
                      ["win", isZh ? "胜场" : "Wins"],
                      ["lose", isZh ? "败场" : "Losses"],
                      ["local", isZh ? "本地" : "Local"],
                      ["tower", isZh ? "爬塔" : "Tower"],
                      ["pvp", "PvP"],
                      ["online", isZh ? "在线" : "Online"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`acct-filter-pill${historyFilter === k ? " active" : ""}`}
                      onClick={() => setHistoryFilter(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <select
                  aria-label={isZh ? "排序方式" : "Sort battle history"}
                  value={historySort}
                  onChange={(e) => setHistorySort(e.target.value as typeof historySort)}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 10,
                    border: "1px solid var(--border-strong)",
                    background: "var(--surface-2)",
                    color: "var(--text)",
                    fontSize: "0.78rem",
                  }}
                >
                  <option value="newest">{isZh ? "最新优先" : "Newest first"}</option>
                  <option value="oldest">{isZh ? "最早优先" : "Oldest first"}</option>
                  <option value="turns_desc">{isZh ? "回合最多" : "Most turns"}</option>
                  <option value="turns_asc">{isZh ? "回合最少" : "Fewest turns"}</option>
                </select>
              </div>

              {!filteredHistory.length ? (
                <div className="empty-state">{isZh ? "暂无匹配的对战记录。" : "No matching battles."}</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {filteredHistory.map((h) => {
                    const cls = h.winner === "player" ? "win" : h.winner === "opponent" ? "lose" : "draw";
                    const cat = (h.category ?? h.mode ?? "").toLowerCase();
                    const canDelete = cat === "local" && h.mode === "local";
                    return (
                      <div
                        key={h.id}
                        className={`acct-history-card${h.summarySnapshot ? " clickable" : ""}`}
                        onClick={h.summarySnapshot ? () => openHistorySummary(h.id) : undefined}
                      >
                        <div className="acct-history-matchup">
                          <div className="acct-history-sprites">
                            {h.playerTeamNames.slice(0, 6).map((n, i) => (
                              <img key={`${h.id}-p-${i}`} src={getPokemonImage(n, "thumb")} alt={n} />
                            ))}
                          </div>
                          <strong style={{ fontSize: "0.78rem", color: "var(--text-dim)" }}>VS</strong>
                          <div className="acct-history-sprites">
                            {h.opponentTeamNames.slice(0, 6).map((n, i) => (
                              <img key={`${h.id}-o-${i}`} src={getPokemonImage(n, "thumb")} alt={n} />
                            ))}
                          </div>
                          <div>
                            <strong style={{ fontSize: "0.8rem", display: "block" }}>
                              {h.playerTeamNames.map(titleCase).slice(0, 2).join(", ")} vs{" "}
                              {h.opponentTeamNames.map(titleCase).slice(0, 2).join(", ")}
                            </strong>
                            <small className="muted">
                              {cat.toUpperCase()}
                              {h.aiDifficulty ? ` · AI ${h.aiDifficulty.toUpperCase()}` : ""} ·{" "}
                              {h.turnCount} turns · {new Date(h.endedAt).toLocaleString()}
                            </small>
                          </div>
                        </div>
                        <div className="acct-history-right">
                          <span className="acct-pts-pill">+{computeBattlePoints(h)} pts</span>
                          <span className={`acct-history-badge ${cls}`}>
                            {h.winner === "player" ? "WIN" : h.winner === "opponent" ? "LOSS" : "DRAW"}
                          </span>
                          <button
                            type="button"
                            className="nav-btn nav-btn-secondary acct-history-summary-btn"
                            disabled={!h.summarySnapshot}
                            onClick={(e) => {
                              e.stopPropagation();
                              openHistorySummary(h.id);
                            }}
                          >
                            {h.summarySnapshot
                              ? isZh
                                ? "查看结算页"
                                : "View Summary"
                              : isZh
                                ? "历史旧记录无快照"
                                : "Legacy record"}
                          </button>
                          {canDelete ? (
                            <button
                              type="button"
                              className="nav-btn nav-btn-secondary"
                              style={{ padding: "5px 9px" }}
                              aria-label={isZh ? "删除本地战绩" : "Delete local battle record"}
                              title={isZh ? "删除本地战绩" : "Delete local record"}
                              onClick={(e) => {
                                e.stopPropagation();
                                void deleteBattleHistory(h.id);
                                flash(isZh ? "已删除该条本地战绩" : "Deleted local battle record");
                              }}
                            >
                              <TrashIcon size={13} />
                            </button>
                          ) : (
                            (cat === "pvp" || cat === "tower") && (
                              <span
                                className="muted"
                                style={{ fontSize: "0.68rem", whiteSpace: "nowrap" }}
                                title={isZh ? "PvP 与爬塔战绩永久保留" : "PvP & Tower records are permanent"}
                              >
                                {isZh ? "永久" : "Locked"}
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </main>
        <DayReceiptCard account={account} isZh={isZh} />
      </div>
    </div>
  );
}
