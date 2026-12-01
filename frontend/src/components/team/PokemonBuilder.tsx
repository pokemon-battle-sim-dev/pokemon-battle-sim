// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api/client";
import type { BuiltPokemon, PokedexCatalog, RecommendedMove } from "../../types";
import {
  titleCase,
  ALL_TYPES,
  filterAndSortSpecies,
  type SortOrder,
} from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { MoveCard } from "./MoveCard";

const BUILD_STYLES = [
  { value: "均衡型", icon: "⚖️", desc: "攻防兼顾" },
  { value: "物理强攻", icon: "⚔️", desc: "物理攻击招式" },
  { value: "特殊强攻", icon: "✨", desc: "特殊攻击招式" },
  { value: "高速压制", icon: "⚡", desc: "速度与先手输出" },
  { value: "耐久防守", icon: "🛡️", desc: "生存、强化与反制" },
  { value: "异常控制", icon: "🌀", desc: "异常与能力变化" },
];

const NATURE_OPTIONS = [
  { value: "neutral", label: "均衡" },
  { value: "offense (+Atk, -Def)", label: "物理进攻（攻击↑ 防御↓）" },
  { value: "defense (+Def, -SpA)", label: "防守（防御↑ 特攻↓）" },
  { value: "speed (+Spe, -SpD)", label: "速度（速度↑ 特防↓）" },
  { value: "special (+SpA, -Atk)", label: "特殊进攻（特攻↑ 攻击↓）" },
  { value: "custom", label: "自定义" },
];

// PokéAPI stat keys -> display labels (order mirrors the screenshot).
const STAT_FIELDS: [string, string][] = [
  ["hp", "HP"],
  ["special-attack", "特攻"],
  ["attack", "攻击"],
  ["special-defense", "特防"],
  ["defense", "防御"],
  ["speed", "速度"],
];

const CLASS_OPTIONS = [
  { value: "physical", label: "物理" },
  { value: "special", label: "特殊" },
  { value: "status", label: "变化" },
];

export function PokemonBuilder({
  catalog,
  initial,
  initialSpecies,
  onBuilt,
  onCancel,
}: {
  catalog: PokedexCatalog;
  initial?: BuiltPokemon | null;
  // Pre-selected species (Pokédex "去构筑" quick action).
  initialSpecies?: string | null;
  onBuilt: (pokemon: BuiltPokemon) => void;
  onCancel: () => void;
}) {
  const [species, setSpecies] = useState<string | null>(initial?.name ?? initialSpecies ?? null);
  const [mode, setMode] = useState<"guided" | "manual">("guided");
  const [style, setStyle] = useState("均衡型");
  const [recommended, setRecommended] = useState<RecommendedMove[]>([]);
  const [selectedMoves, setSelectedMoves] = useState<string[]>(
    initial?.moves.map((m) => m.name) ?? []
  );
  const [ability, setAbility] = useState<string>(initial?.ability ?? "");
  const [nature, setNature] = useState<string>(initial?.nature ?? "neutral");
  const [randomizeIvs, setRandomizeIvs] = useState(false);
  const [customStats, setCustomStats] = useState<Record<string, number>>({});
  const [seed, setSeed] = useState<number>(() => Math.floor(Math.random() * 1e9));
  const [statsPreview, setStatsPreview] = useState<{
    stats: Record<string, number>;
    total: number;
  } | null>(null);
  const [level, setLevel] = useState(initial?.level ?? 50);
  const [nickname, setNickname] = useState(initial?.nickname ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Advanced-manual move browser filters.
  const [moveSearch, setMoveSearch] = useState("");
  const [moveTypeFilter, setMoveTypeFilter] = useState<string | null>(null);
  const [moveClassFilter, setMoveClassFilter] = useState<string | null>(null);

  // Species picker filters (shared logic with the Pokédex list).
  const [speciesSearch, setSpeciesSearch] = useState("");
  const [speciesTypeFilter, setSpeciesTypeFilter] = useState<string | null>(null);
  const [speciesSort, setSpeciesSort] = useState<SortOrder>("asc");

  const profile = species ? catalog.pokemon[species] : null;
  const hidden = useMemo(() => new Set(profile?.hidden_abilities ?? []), [profile]);
  const budget = useMemo(
    () => (profile ? Object.values(profile.stats).reduce((a, b) => a + b, 0) : 0),
    [profile]
  );

  // Monotonic id so a stale recommendation response (from a previous species)
  // never overwrites the current selection.
  const requestSeqRef = useRef(0);

  const fetchRecommendation = async (sp: string, st: string, autoSelect: boolean) => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await api.recommendMoves(sp, st);
      // Ignore a stale response (e.g. the previous species' slow request).
      if (seq !== requestSeqRef.current) return;
      setRecommended(res.moves);
      if (autoSelect) {
        setSelectedMoves(res.moves.slice(0, 4).map((m) => m.name));
        if (res.ability) setAbility(res.ability);
      } else if (res.ability) {
        setAbility((prev) => prev || res.ability);
      }
    } catch (e) {
      if (seq === requestSeqRef.current) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
  };

  // On mount: pre-select the species and load its default guided recommendation.
  // New builds auto-select the recommended moves; editing an existing Pokémon
  // only loads the recommendation for display and never overwrites the user's
  // restored moves.
  useEffect(() => {
    if (!species) return;
    const p = catalog.pokemon[species];
    if (p && !ability) setAbility(p.abilities[0] ?? "");
    void fetchRecommendation(species, "均衡型", !initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickSpecies = (name: string) => {
    setSpecies(name);
    const p = catalog.pokemon[name];
    setAbility(p.abilities[0] ?? "");
    setNature("neutral");
    setRandomizeIvs(false);
    setCustomStats({});
    setSeed(Math.floor(Math.random() * 1e9));
    setStyle("均衡型");
    setSelectedMoves([]);
    void fetchRecommendation(name, "均衡型", true);
  };

  const changeStyle = (s: string) => {
    setStyle(s);
    if (species) {
      setNotice(`已根据「${s}」策略更新推荐招式`);
      void fetchRecommendation(species, s, true);
    }
  };

  const changeMode = (m: "guided" | "manual") => {
    setMode(m);
    if (m === "guided" && species && !recommended.length) {
      void fetchRecommendation(species, style, true);
    }
  };

  useEffect(() => {
    if (!species) return;
    let cancelled = false;
    api
      .statsPreview({
        name: species,
        nature,
        randomize_ivs: nature !== "custom" && randomizeIvs,
        custom_stats: nature === "custom" ? customStats : null,
        seed: nature !== "custom" ? seed : null,
      })
      .then((res) => {
        if (!cancelled) setStatsPreview(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [species, nature, randomizeIvs, seed, customStats]);

  const refreshIndividual = () => {
    if (!profile) return;
    const abilities = profile.abilities;
    if (abilities.length) {
      setAbility(abilities[Math.floor(Math.random() * abilities.length)]);
    }
    const presets = NATURE_OPTIONS.filter((n) => n.value !== "custom");
    setNature(presets[Math.floor(Math.random() * presets.length)].value);
    setSeed(Math.floor(Math.random() * 1e9));
    setNotice("已刷新个体配置（特性与性格倾向已随机更换）");
  };

  const toggleMove = (name: string) => {
    setSelectedMoves((prev) => {
      if (prev.includes(name)) return prev.filter((m) => m !== name);
      if (prev.length >= 4) {
        setNotice("最多选择 4 个招式");
        return prev;
      }
      return [...prev, name];
    });
  };

  const setCustomStat = (key: string, value: number) => {
    setCustomStats((prev) => {
      const next = { ...prev };
      for (const [k] of STAT_FIELDS) {
        if (next[k] == null) next[k] = profile?.stats[k] ?? 0;
      }
      const otherTotal = Object.entries(next).reduce(
        (sum, [k, v]) => sum + (k === key ? 0 : v),
        0
      );
      const max = Math.max(1, Math.min(255, budget - otherTotal));
      next[key] = Math.max(1, Math.min(max, value));
      return next;
    });
  };

  const customTotal = useMemo(
    () =>
      STAT_FIELDS.reduce((sum, [k]) => {
        const v = customStats[k] ?? profile?.stats[k] ?? 0;
        return sum + v;
      }, 0),
    [customStats, profile]
  );

  const build = async () => {
    if (!species) return;
    setBusy(true);
    setError(null);
    try {
      const isCustom = nature === "custom";
      const override: Record<string, number> = {};
      for (const [key] of STAT_FIELDS) {
        if (isCustom) {
          override[key] = customStats[key] ?? profile?.stats[key] ?? 0;
        } else if (statsPreview) {
          const normKey =
            key === "special-attack"
              ? "sp_attack"
              : key === "special-defense"
                ? "sp_defense"
                : key;
          override[key] = statsPreview.stats[normKey] ?? 0;
        }
      }
      const pokemon = await api.buildPokemon({
        name: species,
        level,
        nature,
        nickname: nickname.trim() || undefined,
        ability,
        moves: selectedMoves.length ? selectedMoves : undefined,
        randomize_ivs: !isCustom && randomizeIvs,
        stats_override: override,
      });
      onBuilt(pokemon);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const moveLookup = (name: string): RecommendedMove | undefined => {
    const rec = recommended.find((m) => m.name === name);
    if (rec) return rec;
    const mv = catalog.moves[name];
    return mv ? ({ ...mv, reason: "" } as RecommendedMove) : undefined;
  };

  // Learnable move list for advanced-manual mode, with search/filter applied.
  const learnableNames = useMemo(() => profile?.move_names ?? [], [profile]);
  const filteredLearnable = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    return learnableNames.filter((name) => {
      const mv = catalog.moves[name];
      if (!mv) return false;
      if (q && !name.includes(q)) return false;
      if (moveTypeFilter && mv.move_type !== moveTypeFilter) return false;
      if (moveClassFilter && mv.damage_class !== moveClassFilter) return false;
      return true;
    });
  }, [learnableNames, catalog.moves, moveSearch, moveTypeFilter, moveClassFilter]);

  // Species picker list, filtered + sorted by the shared Pokédex logic.
  const filteredSpecies = useMemo(
    () => filterAndSortSpecies(catalog, speciesSearch, speciesTypeFilter, speciesSort),
    [catalog, speciesSearch, speciesTypeFilter, speciesSort]
  );

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" style={{ maxWidth: 880 }} onClick={(e) => e.stopPropagation()}>
        <div className="topbar">
          <h3>{initial ? "✏️ 正在编辑" : "✨ 构建新宝可梦"}</h3>
          <button onClick={onCancel}>取消</button>
        </div>

        {!species ? (
          <>
            <div className="muted" style={{ marginBottom: 8 }}>
              选择一个宝可梦（第 1 代，{catalog.names.length} 只）
            </div>
            <div className="filter-bar">
              <input
                placeholder="搜索名称或编号…"
                value={speciesSearch}
                onChange={(e) => setSpeciesSearch(e.target.value)}
              />
              <select
                value={speciesTypeFilter ?? ""}
                onChange={(e) => setSpeciesTypeFilter(e.target.value || null)}
              >
                <option value="">全部属性</option>
                {ALL_TYPES.map((t) => (
                  <option key={t} value={t}>{titleCase(t)}</option>
                ))}
              </select>
              <select
                value={speciesSort}
                onChange={(e) => setSpeciesSort(e.target.value as SortOrder)}
              >
                <option value="asc">编号升序</option>
                <option value="desc">编号降序</option>
              </select>
              <div className="muted" style={{ alignSelf: "center" }}>
                共 {filteredSpecies.length} / {catalog.names.length} 只
              </div>
            </div>
            <div className="species-grid" style={{ maxHeight: 380, overflowY: "auto" }}>
              {filteredSpecies.map((name) => (
                <div key={name} className="species-cell" onClick={() => pickSpecies(name)}>
                  <div className="dex">#{String(catalog.pokemon[name]?.id).padStart(3, "0")}</div>
                  <img
                    src={getPokemonImage(name, "thumb")}
                    alt={name}
                    onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
                  />
                  <div className="name">{titleCase(name)}</div>
                </div>
              ))}
            </div>
            {!filteredSpecies.length && (
              <div className="empty-state" style={{ marginTop: 10 }}>
                没有找到匹配的宝可梦。
                <button
                  onClick={() => {
                    setSpeciesSearch("");
                    setSpeciesTypeFilter(null);
                  }}
                  style={{ marginLeft: 8 }}
                >
                  清空筛选
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="two-col">
            {/* 招式构筑 */}
            <div>
              <h4>招式构筑</h4>
              <div className="seg" style={{ marginBottom: 8 }}>
                <button className={mode === "guided" ? "active" : ""} onClick={() => changeMode("guided")}>
                  ✨ 引导式推荐
                </button>
                <button className={mode === "manual" ? "active" : ""} onClick={() => changeMode("manual")}>
                  🎛️ 高级手动
                </button>
              </div>

              {mode === "guided" ? (
                <>
                  <div className="strategy-grid">
                    {BUILD_STYLES.map((s) => (
                      <button
                        key={s.value}
                        className={style === s.value ? "primary" : ""}
                        onClick={() => changeStyle(s.value)}
                      >
                        <span>{s.icon} {s.value}</span>
                        <span className="desc">{s.desc}</span>
                      </button>
                    ))}
                  </div>
                  <div className="muted" style={{ margin: "8px 0 6px" }}>
                    推荐招式 · 点击加入搭配
                  </div>
                  {recommended.map((m) => (
                    <div key={m.name} style={{ marginBottom: 6 }}>
                      <MoveCard
                        move={m}
                        selected={selectedMoves.includes(m.name)}
                        reason={m.reason}
                        onToggle={() => toggleMove(m.name)}
                      />
                    </div>
                  ))}
                  {!recommended.length && <div className="muted">正在获取推荐招式…</div>}
                </>
              ) : (
                <>
                  <div className="muted" style={{ marginBottom: 6 }}>
                    可学习招式（{learnableNames.length}）· 当前筛选结果：{filteredLearnable.length}
                  </div>
                  <div className="filter-bar" style={{ marginBottom: 8 }}>
                    <input
                      placeholder="搜索招式…"
                      value={moveSearch}
                      onChange={(e) => setMoveSearch(e.target.value)}
                      style={{ flex: 1, minWidth: 120 }}
                    />
                    <select
                      value={moveTypeFilter ?? ""}
                      onChange={(e) => setMoveTypeFilter(e.target.value || null)}
                    >
                      <option value="">全部属性</option>
                      {ALL_TYPES.map((t) => (
                        <option key={t} value={t}>{titleCase(t)}</option>
                      ))}
                    </select>
                    <select
                      value={moveClassFilter ?? ""}
                      onChange={(e) => setMoveClassFilter(e.target.value || null)}
                    >
                      <option value="">全部类别</option>
                      {CLASS_OPTIONS.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                  </div>
                  <div style={{ maxHeight: 300, overflowY: "auto" }}>
                    {filteredLearnable.map((name) => {
                      const mv = catalog.moves[name];
                      if (!mv) return null;
                      return (
                        <div key={name} style={{ marginBottom: 6 }}>
                          <MoveCard
                            move={mv}
                            selected={selectedMoves.includes(name)}
                            onToggle={() => toggleMove(name)}
                          />
                        </div>
                      );
                    })}
                    {!filteredLearnable.length && (
                      <div className="muted">没有匹配的招式。</div>
                    )}
                  </div>
                </>
              )}

              <div className="muted" style={{ marginTop: 10 }}>
                招式搭配 · {selectedMoves.length}/4 ·{" "}
                {selectedMoves.map((m) => titleCase(m)).join("、") || "尚未选择"}
              </div>
            </div>

            {/* 个体配置 */}
            <div>
              <div className="spread">
                <h4>个体配置</h4>
                <button onClick={refreshIndividual}>🔄 刷新个体</button>
              </div>

              <div className="row" style={{ margin: "6px 0 12px" }}>
                <img
                  src={getPokemonImage(species, "full")}
                  alt={species}
                  style={{ width: 64, height: 64, objectFit: "contain" }}
                  onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
                />
                <div>
                  <div style={{ fontWeight: 700 }}>{titleCase(species)}</div>
                  <div className="muted">
                    {profile?.types.map(titleCase).join(" / ")} · #{String(profile?.id).padStart(3, "0")}
                  </div>
                </div>
              </div>

              <label className="muted" style={{ display: "block", marginBottom: 4 }}>
                昵称（自定义名字）
                <input
                  value={nickname}
                  placeholder="留空则使用物种名"
                  onChange={(e) => setNickname(e.target.value)}
                  style={{ width: "100%", marginTop: 4 }}
                />
              </label>

              <div className="two-col" style={{ marginTop: 8 }}>
                <label className="muted" style={{ display: "block" }}>
                  特性 ability
                  <select value={ability} onChange={(e) => setAbility(e.target.value)} style={{ width: "100%", marginTop: 4 }}>
                    {profile?.abilities.map((a) => (
                      <option key={a} value={a}>
                        {titleCase(a)}
                        {hidden.has(a) ? "（隐藏特性）" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="muted" style={{ display: "block" }}>
                  性格倾向
                  <select value={nature} onChange={(e) => setNature(e.target.value)} style={{ width: "100%", marginTop: 4 }}>
                    {NATURE_OPTIONS.map((n) => (
                      <option key={n.value} value={n.value}>{n.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {nature === "custom" ? (
                <div className="card" style={{ marginTop: 10, padding: "10px 14px" }}>
                  <div className="muted" style={{ marginBottom: 6 }}>
                    自定义能力值（总分上限 {budget}，先降低一项即可释放分数）
                  </div>
                  {STAT_FIELDS.map(([key, label]) => {
                    const base = profile?.stats[key] ?? 0;
                    const val = customStats[key] ?? base;
                    return (
                      <div key={key} className="stat-bar">
                        <span className="label">{label}</span>
                        <input
                          type="number"
                          min={1}
                          max={255}
                          value={val}
                          onChange={(e) => setCustomStat(key, Number(e.target.value))}
                          style={{ width: 90 }}
                        />
                        <span className="muted" style={{ fontSize: "0.7rem" }}>基础 {base}</span>
                      </div>
                    );
                  })}
                  <div className="muted" style={{ marginTop: 4 }}>
                    能力值总和：{customTotal} / {budget}
                  </div>
                </div>
              ) : (
                <label className="muted" style={{ display: "block", marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={randomizeIvs}
                    onChange={(e) => setRandomizeIvs(e.target.checked)}
                    style={{ marginRight: 6 }}
                  />
                  能力值随机浮动 ±10%
                </label>
              )}

              {statsPreview && (
                <div className="card" style={{ marginTop: 10, padding: "10px 14px" }}>
                  <div className="stat-preview-grid">
                    {[
                      ["HP", statsPreview.stats.hp],
                      ["特攻", statsPreview.stats.sp_attack],
                      ["攻击", statsPreview.stats.attack],
                      ["特防", statsPreview.stats.sp_defense],
                      ["防御", statsPreview.stats.defense],
                      ["速度", statsPreview.stats.speed],
                    ].map(([label, value]) => (
                      <div key={label} className="cell">
                        <div className="label">{label}</div>
                        <div className="value">{value}</div>
                      </div>
                    ))}
                  </div>
                  <div className="muted">实战能力值总和：{statsPreview.total}</div>
                </div>
              )}

              {notice && <div className="muted" style={{ marginTop: 6 }}>{notice}</div>}
              {error && <div className="error-banner" style={{ marginTop: 8 }}>{error}</div>}

              <div className="row" style={{ marginTop: 14 }}>
                <button className="primary" disabled={busy || !selectedMoves.length} onClick={build}>
                  {busy ? "保存中…" : initial ? "💾 更新配置" : "➕ 保存到构建池"}
                </button>
                <button onClick={() => setSpecies(null)}>← 重新选择</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
