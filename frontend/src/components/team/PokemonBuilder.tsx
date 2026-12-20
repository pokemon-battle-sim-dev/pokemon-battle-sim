import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/client";
import {
  offlineBuildPokemon,
  offlineRecommendMoves,
  offlineStatsPreview,
} from "../../utils/offlineBuilder";
import type { BuiltPokemon, PokedexCatalog, RecommendedMove } from "../../types";
import {
  titleCase,
  typeName,
  typeColor,
  statName,
  moveClassName,
  ALL_TYPES,
  filterAndSortSpecies,
  type SortOrder,
} from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import {
  availableMoveNames,
  clampLevel,
  DEFAULT_BUILD_LEVEL,
  growthCurveForSpecies,
} from "../../utils/levelData";
import { MoveCard } from "./MoveCard";
import { TypeIcon } from "../TypeIcon";
import {
  ArrowLeftIcon,
  CloseIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  SlidersIcon,
  SparklesIcon,
  SwordsIcon,
  ZapIcon,
} from "../Icons";

const BUILD_STYLES: { value: string; icon: JSX.Element; labelKey: string; descKey: string }[] = [
  { value: "均衡型", icon: <SparklesIcon size={16} />, labelKey: "builder.style.balanced", descKey: "builder.style.balancedDesc" },
  { value: "物理强攻", icon: <SwordsIcon size={16} />, labelKey: "builder.style.physical", descKey: "builder.style.physicalDesc" },
  { value: "特殊强攻", icon: <ZapIcon size={16} />, labelKey: "builder.style.special", descKey: "builder.style.specialDesc" },
  { value: "高速压制", icon: <ZapIcon size={16} />, labelKey: "builder.style.speed", descKey: "builder.style.speedDesc" },
  { value: "耐久防守", icon: <ShieldIcon size={16} />, labelKey: "builder.style.tank", descKey: "builder.style.tankDesc" },
  { value: "异常控制", icon: <SlidersIcon size={16} />, labelKey: "builder.style.control", descKey: "builder.style.controlDesc" },
];

const NATURE_OPTIONS: { value: string; labelKey: string }[] = [
  { value: "neutral", labelKey: "builder.nature.neutral" },
  { value: "offense (+Atk, -Def)", labelKey: "builder.nature.offense" },
  { value: "defense (+Def, -SpA)", labelKey: "builder.nature.defense" },
  { value: "speed (+Spe, -SpD)", labelKey: "builder.nature.speed" },
  { value: "special (+SpA, -Atk)", labelKey: "builder.nature.special" },
  { value: "custom", labelKey: "builder.nature.custom" },
];

const STAT_FIELDS = [
  "hp",
  "special-attack",
  "attack",
  "special-defense",
  "defense",
  "speed",
];

const CLASS_OPTIONS = ["physical", "special", "status"];

export function PokemonBuilder({
  catalog,
  initial,
  initialSpecies,
  initialLevel,
  onBuilt,
  onCancel,
}: {
  catalog: PokedexCatalog;
  initial?: BuiltPokemon | null;
  initialSpecies?: string | null;
  /** Default level for a new build (existing Pokémon keep their own level). */
  initialLevel?: number | null;
  onBuilt: (pokemon: BuiltPokemon) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [species, setSpecies] = useState<string | null>(initial?.name ?? initialSpecies ?? null);
  const [tab, setTab] = useState<"build" | "stats">("build");
  const [mode, setMode] = useState<"guided" | "manual">("guided");
  const [style, setStyle] = useState("均衡型");
  const [recommended, setRecommended] = useState<RecommendedMove[]>([]);
  const [selectedMoves, setSelectedMoves] = useState<string[]>(
    initial?.moves.map((m) => m.name) ?? []
  );
  const [ability, setAbility] = useState<string>(initial?.ability ?? "");
  const [nature, setNature] = useState<string>(initial?.nature ?? "neutral");
  const [randomizeIvs, setRandomizeIvs] = useState<boolean>(!initial);
  const [customStats, setCustomStats] = useState<Record<string, number>>({});
  const [seed, setSeed] = useState<number>(() => Math.floor(Math.random() * 1e9));
  const [statsPreview, setStatsPreview] = useState<{
    stats: Record<string, number>;
    total: number;
  } | null>(null);
  const [level, setLevel] = useState(() =>
    clampLevel(initial?.level ?? initialLevel ?? DEFAULT_BUILD_LEVEL)
  );
  // Keep a text draft for the number field so clearing it to type a new value
  // does not immediately snap the controlled input back to a clamped level.
  const [levelDraft, setLevelDraft] = useState(() =>
    String(clampLevel(initial?.level ?? initialLevel ?? DEFAULT_BUILD_LEVEL))
  );
  const [nickname, setNickname] = useState(initial?.nickname ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [moveSearch, setMoveSearch] = useState("");
  const [moveTypeFilter, setMoveTypeFilter] = useState<string | null>(null);
  const [moveClassFilter, setMoveClassFilter] = useState<string | null>(null);

  const [speciesSearch, setSpeciesSearch] = useState("");
  const [speciesTypeFilter, setSpeciesTypeFilter] = useState<string | null>(null);
  const [speciesSort, setSpeciesSort] = useState<SortOrder>("asc");

  const profile = species ? catalog.pokemon[species] : null;
  const hidden = useMemo(() => new Set(profile?.hidden_abilities ?? []), [profile]);
  const budget = useMemo(
    () => (profile ? Object.values(profile.stats).reduce((a, b) => a + b, 0) : 0),
    [profile]
  );

  const weaknesses = useMemo(() => {
    if (!profile) return [];
    const out: string[] = [];
    for (const atk of ALL_TYPES) {
      let mult = 1;
      for (const defType of profile.types) {
        mult *= catalog.type_chart[atk]?.[defType] ?? 1;
      }
      if (mult > 1) out.push(atk);
    }
    return out;
  }, [profile, catalog.type_chart]);

  const requestSeqRef = useRef(0);

  const pickRandomIndividual = (targetProfile: typeof profile) => {
    const abilities = targetProfile?.abilities ?? [];
    const nextAbility = abilities.length
      ? abilities[Math.floor(Math.random() * abilities.length)]
      : "";
    const presets = NATURE_OPTIONS.filter((n) => n.value !== "custom");
    const nextNature = presets[Math.floor(Math.random() * presets.length)].value;
    const nextSeed = Math.floor(Math.random() * 1e9);
    if (nextAbility) setAbility(nextAbility);
    setNature(nextNature);
    setSeed(nextSeed);
  };

  const fetchRecommendation = async (
    sp: string,
    st: string,
    autoSelect: boolean,
    preserveAbility = false,
    levelOverride: number = level
  ) => {
    const seq = ++requestSeqRef.current;
    // Always use the level-gated offline recommender: the legacy backend
    // recommender has no level input and would surface locked moves.
    const res = offlineRecommendMoves(catalog, sp, st, 6, levelOverride);
    if (seq !== requestSeqRef.current) return;
    setRecommended(res.moves);
    if (autoSelect) {
      setSelectedMoves(res.moves.slice(0, 4).map((m) => m.name));
      if (res.ability && !preserveAbility) setAbility(res.ability);
    } else if (res.ability && !preserveAbility) {
      setAbility((prev) => prev || res.ability);
    }
  };

  useEffect(() => {
    if (!species) return;
    const p = catalog.pokemon[species];
    if (!initial && p) {
      setRandomizeIvs(true);
      pickRandomIndividual(p);
      void fetchRecommendation(species, "均衡型", true, true);
      return;
    }
    if (p && !ability) setAbility(p.abilities[0] ?? "");
    void fetchRecommendation(species, "均衡型", !initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickSpecies = (name: string) => {
    setSpecies(name);
    const p = catalog.pokemon[name];
    setRandomizeIvs(true);
    setCustomStats({});
    pickRandomIndividual(p);
    setStyle("均衡型");
    setSelectedMoves([]);
    void fetchRecommendation(name, "均衡型", true, true);
  };

  const changeStyle = (s: string) => {
    setStyle(s);
    if (species) {
      const entry = BUILD_STYLES.find((b) => b.value === s);
      setNotice(t("builder.styleChanged", { style: entry ? t(entry.labelKey) : s }));
      void fetchRecommendation(species, s, true);
    }
  };

  useEffect(() => {
    setLevelDraft(String(level));
  }, [level]);

  const changeLevel = (next: number) => {
    const lv = clampLevel(next);
    if (lv === level) return;
    setLevel(lv);
    if (!species) return;
    const legal = new Set(availableMoveNames(catalog, species, lv));
    setSelectedMoves((prev) => prev.filter((name) => legal.has(name)));
    // Guided mode re-picks legal moves automatically; manual mode keeps the
    // user's choices but refreshes the recommendations for the new level.
    void fetchRecommendation(species, style, mode === "guided", false, lv);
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
    const request = {
      name: species,
      nature,
      randomize_ivs: nature !== "custom" && randomizeIvs,
      custom_stats: nature === "custom" ? customStats : null,
      seed: nature !== "custom" ? seed : null,
    };
    if (level !== DEFAULT_BUILD_LEVEL) {
      // The legacy backend preview has no level input; compute locally so the
      // displayed stats and the built Pokémon always agree at any level.
      setStatsPreview(offlineStatsPreview(catalog, { ...request, level }));
      return;
    }
    api
      .statsPreview({
        ...request,
      })
      .then((res) => {
        if (!cancelled) setStatsPreview(res);
      })
      .catch(() => {
        if (!cancelled) {
          setStatsPreview(
            offlineStatsPreview(catalog, {
              ...request,
              level,
            })
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [species, nature, randomizeIvs, seed, customStats, catalog, level]);

  const refreshIndividual = () => {
    if (!profile) return;
    pickRandomIndividual(profile);
    setNotice(t("builder.refreshed"));
  };

  const toggleMove = (name: string) => {
    setSelectedMoves((prev) => {
      if (prev.includes(name)) return prev.filter((m) => m !== name);
      if (prev.length >= 4) {
        setNotice(t("builder.maxMoves"));
        return prev;
      }
      return [...prev, name];
    });
  };

  const setCustomStat = (key: string, value: number) => {
    setCustomStats((prev) => {
      const next = { ...prev };
      for (const k of STAT_FIELDS) {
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
      STAT_FIELDS.reduce((sum, k) => {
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
      for (const key of STAT_FIELDS) {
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
      const reqBody = {
        name: species,
        level,
        nature,
        nickname: nickname.trim() || undefined,
        ability,
        moves: selectedMoves.length ? selectedMoves : undefined,
        randomize_ivs: !isCustom && randomizeIvs,
        stats_override: override,
      };
      let pokemon: BuiltPokemon;
      try {
        pokemon = await api.buildPokemon(reqBody);
      } catch {
        pokemon = offlineBuildPokemon(catalog, reqBody);
      }
      onBuilt(pokemon);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const learnableNames = useMemo(
    () => (species ? availableMoveNames(catalog, species, level) : []),
    [catalog, species, level]
  );
  const growth = useMemo(
    () => (species ? growthCurveForSpecies(catalog, species, level) : null),
    [catalog, species, level]
  );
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

  const filteredSpecies = useMemo(
    () => filterAndSortSpecies(catalog, speciesSearch, speciesTypeFilter, speciesSort),
    [catalog, speciesSearch, speciesTypeFilter, speciesSort]
  );

  const primaryColor = typeColor(profile?.types[0] ?? "normal");
  const levelControl = (
    <div
      className="card"
      style={{
        marginBottom: 12,
        padding: "10px 14px",
        display: "flex",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <label className="muted" style={{ fontWeight: 800 }} htmlFor="builder-level-range">
        {t("builder.levelLabel")}
      </label>
      <input
        id="builder-level-range"
        type="range"
        min={1}
        max={100}
        value={level}
        onChange={(e) => changeLevel(Number(e.target.value))}
        style={{ flex: 1, minWidth: 120, padding: 0 }}
      />
      <input
        type="number"
        min={1}
        max={100}
        value={levelDraft}
        onChange={(e) => {
          const raw = e.target.value;
          setLevelDraft(raw);
          if (raw !== "" && Number.isFinite(Number(raw))) changeLevel(Number(raw));
        }}
        onBlur={() => setLevelDraft(String(level))}
        aria-label={t("builder.levelLabel")}
        style={{ width: 72 }}
      />
      <span className="muted" style={{ fontSize: "0.78rem", flexBasis: "100%" }}>
        {t("builder.levelHint", { level, count: learnableNames.length })}
      </span>
    </div>
  );

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className={`builder-modal${species ? "" : " picking"}`}
        onClick={(e) => e.stopPropagation()}
      >
        {species && (
          <aside
            className="builder-profile"
            style={{ "--mon-accent": primaryColor } as CSSProperties}
          >
            <div className="builder-portrait-wrap">
              <img
                className="builder-portrait"
                src={getPokemonImage(species, "full")}
                alt={species}
                onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
              />
            </div>

            <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 800 }}>
              #{String(profile?.id ?? 0).padStart(3, "0")}
            </div>
            <h2 className="builder-pokemon-name">{titleCase(species)}</h2>
            <div className="builder-types">
              {profile?.types.map((tp) => (
                <span key={tp} className={`nav-type ${tp}`}>
                  {typeName(tp)}
                </span>
              ))}
            </div>

            {weaknesses.length > 0 && (
              <div className="builder-weakness">
                <span>{t("pokedex.weakTo")}</span>
                <div className="builder-weak-icons">
                  {weaknesses.slice(0, 6).map((tp) => (
                    <TypeIcon key={tp} type={tp} size={20} />
                  ))}
                </div>
              </div>
            )}

            <div className="builder-summary">
              <div className="builder-summary-line">
                <span className="key">{t("common.ability")}</span>
                <span className="val">{titleCase(ability) || "—"}</span>
              </div>
              <div className="builder-summary-line">
                <span className="key">{t("common.nature")}</span>
                <span className="val">
                  {t(NATURE_OPTIONS.find((n) => n.value === nature)?.labelKey ?? "builder.nature.neutral")}
                </span>
              </div>
              <div className="builder-summary-line">
                <span className="key">{t("common.moves")}</span>
                <span className="val">{selectedMoves.length}/4</span>
              </div>
            </div>

            <div className="builder-selected-moves">
              {selectedMoves.map((name) => {
                const mv = catalog.moves[name];
                return (
                  <div key={name} className="builder-selected-move">
                    <span
                      className="mon-move-dot"
                      style={{ background: typeColor(mv?.move_type ?? "normal") }}
                      aria-hidden="true"
                    />
                    <span className="move-label">{titleCase(name)}</span>
                    <button
                      type="button"
                      className="remove"
                      onClick={() => toggleMove(name)}
                      aria-label={t("team.remove")}
                    >
                      <CloseIcon size={14} />
                    </button>
                  </div>
                );
              })}
              {!selectedMoves.length && (
                <div className="muted" style={{ fontSize: "0.8rem" }}>
                  {t("builder.noneSelected")}
                </div>
              )}
            </div>
          </aside>
        )}

        <main className="builder-main">
          <button
            type="button"
            className="builder-close"
            onClick={onCancel}
            aria-label={t("common.cancel")}
          >
            <CloseIcon size={16} />
          </button>

          {species && (
            <header className="builder-main-header">
              <nav className="builder-tabs" aria-label="Editor sections">
                <button
                  type="button"
                  className={`builder-tab${tab === "build" ? " active" : ""}`}
                  onClick={() => setTab("build")}
                >
                  {t("builder.buildTab")}
                </button>
                <button
                  type="button"
                  className={`builder-tab${tab === "stats" ? " active" : ""}`}
                  onClick={() => setTab("stats")}
                >
                  {t("builder.statsTab")}
                </button>
              </nav>
            </header>
          )}

          <div className="builder-content">
            {!species ? (
              <>
                <h2 style={{ marginBottom: 6, paddingRight: 42 }}>{t("builder.newTitle")}</h2>
                <div className="muted" style={{ marginBottom: 14 }}>
                  {t("builder.pickSpecies", { count: catalog.names.length })}
                </div>
                <div className="filter-bar">
                  <div className="search-input-wrap">
                    <SearchIcon size={15} />
                    <input
                      placeholder={t("builder.searchSpecies")}
                      value={speciesSearch}
                      onChange={(e) => setSpeciesSearch(e.target.value)}
                    />
                  </div>
                  <select
                    value={speciesTypeFilter ?? ""}
                    onChange={(e) => setSpeciesTypeFilter(e.target.value || null)}
                  >
                    <option value="">{t("builder.allTypes")}</option>
                    {ALL_TYPES.map((tp) => (
                      <option key={tp} value={tp}>
                        {typeName(tp)}
                      </option>
                    ))}
                  </select>
                  <select
                    value={speciesSort}
                    onChange={(e) => setSpeciesSort(e.target.value as SortOrder)}
                  >
                    <option value="asc">{t("builder.asc")}</option>
                    <option value="desc">{t("builder.desc")}</option>
                  </select>
                  <div className="muted">
                    {t("builder.count", { filtered: filteredSpecies.length, total: catalog.names.length })}
                  </div>
                </div>
                <div className="species-grid">
                  {filteredSpecies.map((name) => {
                    const p = catalog.pokemon[name];
                    return (
                      <div
                        key={name}
                        className="species-cell"
                        style={{ "--type-accent": typeColor(p?.types[0] ?? "normal") } as CSSProperties}
                        onClick={() => pickSpecies(name)}
                      >
                        <div className="species-cell-top">
                          <span className="dex">#{String(p?.id ?? 0).padStart(3, "0")}</span>
                          <span className="species-types-row">
                            {p?.types.map((tp) => (
                              <TypeIcon key={tp} type={tp} size={15} />
                            ))}
                          </span>
                        </div>
                        <img
                          src={getPokemonImage(name, "full")}
                          alt={name}
                          onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
                        />
                        <div className="name">{titleCase(name)}</div>
                      </div>
                    );
                  })}
                </div>
                {!filteredSpecies.length && (
                  <div className="empty-state" style={{ marginTop: 12 }}>
                    {t("builder.noMatchSpecies")}
                    <button
                      type="button"
                      onClick={() => {
                        setSpeciesSearch("");
                        setSpeciesTypeFilter(null);
                      }}
                      style={{ marginLeft: 10 }}
                    >
                      {t("builder.clearFilter")}
                    </button>
                  </div>
                )}
              </>
            ) : tab === "build" ? (
              <>
                <div className="builder-section-label">
                  <SparklesIcon size={16} className="sparkle" />
                  <span>{t("builder.moveBuild")}</span>
                </div>

                {levelControl}

                <div className="seg" style={{ marginBottom: 14 }}>
                  <button
                    type="button"
                    className={mode === "guided" ? "active" : ""}
                    onClick={() => changeMode("guided")}
                  >
                    {t("builder.guided")}
                  </button>
                  <button
                    type="button"
                    className={mode === "manual" ? "active" : ""}
                    onClick={() => changeMode("manual")}
                  >
                    {t("builder.manual")}
                  </button>
                </div>

                {mode === "guided" ? (
                  <>
                    <div className="builder-style-grid">
                      {BUILD_STYLES.map((s) => (
                        <button
                          key={s.value}
                          type="button"
                          className={`builder-style-card${style === s.value ? " active" : ""}`}
                          onClick={() => changeStyle(s.value)}
                        >
                          <span className="style-icon">{s.icon}</span>
                          <span className="style-label">{t(s.labelKey)}</span>
                          <span className="style-desc">{t(s.descKey)}</span>
                        </button>
                      ))}
                    </div>
                    <div className="muted" style={{ margin: "12px 0 8px" }}>
                      {t("builder.recommendedMoves")}
                    </div>
                    <div style={{ display: "grid", gap: 8 }}>
                      {recommended.map((m) => (
                        <MoveCard
                          key={m.name}
                          move={m}
                          selected={selectedMoves.includes(m.name)}
                          reason={m.reason}
                          onToggle={() => toggleMove(m.name)}
                        />
                      ))}
                    </div>
                    {!recommended.length && <div className="muted">{t("builder.fetchingRec")}</div>}
                  </>
                ) : (
                  <>
                    <div className="muted" style={{ marginBottom: 8 }}>
                      {t("builder.learnable", { total: learnableNames.length, count: filteredLearnable.length })}
                    </div>
                    <div className="filter-bar" style={{ marginBottom: 10 }}>
                      <div className="search-input-wrap">
                        <SearchIcon size={15} />
                        <input
                          placeholder={t("builder.searchMoves")}
                          value={moveSearch}
                          onChange={(e) => setMoveSearch(e.target.value)}
                        />
                      </div>
                      <select
                        value={moveTypeFilter ?? ""}
                        onChange={(e) => setMoveTypeFilter(e.target.value || null)}
                      >
                        <option value="">{t("builder.allTypes")}</option>
                        {ALL_TYPES.map((tp) => (
                          <option key={tp} value={tp}>
                            {typeName(tp)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={moveClassFilter ?? ""}
                        onChange={(e) => setMoveClassFilter(e.target.value || null)}
                      >
                        <option value="">{t("builder.allClasses")}</option>
                        {CLASS_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            {moveClassName(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: "grid", gap: 8 }}>
                      {filteredLearnable.map((name) => {
                        const mv = catalog.moves[name];
                        if (!mv) return null;
                        return (
                          <MoveCard
                            key={name}
                            move={mv}
                            selected={selectedMoves.includes(name)}
                            onToggle={() => toggleMove(name)}
                          />
                        );
                      })}
                      {!filteredLearnable.length && (
                        <div className="muted">{t("builder.noMatchMove")}</div>
                      )}
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="builder-section-label">
                  <SlidersIcon size={16} className="sparkle" />
                  <span>{t("builder.individual")}</span>
                  <button
                    type="button"
                    className="nav-btn nav-btn-secondary"
                    style={{ marginLeft: "auto", padding: "7px 12px", fontSize: "0.8rem" }}
                    onClick={refreshIndividual}
                  >
                    <RefreshIcon size={14} />
                    <span>{t("builder.refresh")}</span>
                  </button>
                </div>

                {levelControl}

                <label className="muted" style={{ display: "block", marginBottom: 12 }}>
                  {t("builder.nicknameLabel")}
                  <input
                    value={nickname}
                    placeholder={t("builder.nicknamePlaceholder")}
                    onChange={(e) => setNickname(e.target.value)}
                    style={{ width: "100%", marginTop: 5 }}
                  />
                </label>

                <div className="two-col" style={{ marginBottom: 10 }}>
                  <label className="muted" style={{ display: "block" }}>
                    {t("builder.abilityLabel")}
                    <select
                      value={ability}
                      onChange={(e) => setAbility(e.target.value)}
                      style={{ width: "100%", marginTop: 5 }}
                    >
                      {profile?.abilities.map((a) => (
                        <option key={a} value={a}>
                          {titleCase(a)}
                          {hidden.has(a) ? ` (${t("common.hiddenAbility")})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="muted" style={{ display: "block" }}>
                    {t("builder.natureLabel")}
                    <select
                      value={nature}
                      onChange={(e) => setNature(e.target.value)}
                      style={{ width: "100%", marginTop: 5 }}
                    >
                      {NATURE_OPTIONS.map((n) => (
                        <option key={n.value} value={n.value}>
                          {t(n.labelKey)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {nature === "custom" ? (
                  <div className="card" style={{ marginTop: 10, padding: "12px 16px" }}>
                    <div className="muted" style={{ marginBottom: 8 }}>
                      {t("builder.customStats", { budget })}
                    </div>
                    {STAT_FIELDS.map((key) => {
                      const base = profile?.stats[key] ?? 0;
                      const val = customStats[key] ?? base;
                      return (
                        <div key={key} className="stat-bar">
                          <span className="label">{statName(key)}</span>
                          <input
                            type="range"
                            min={1}
                            max={255}
                            value={val}
                            onChange={(e) => setCustomStat(key, Number(e.target.value))}
                            style={{ flex: 1, padding: 0 }}
                          />
                          <input
                            type="number"
                            min={1}
                            max={255}
                            value={val}
                            onChange={(e) => setCustomStat(key, Number(e.target.value))}
                            style={{ width: 74 }}
                          />
                          <span className="muted" style={{ fontSize: "0.75rem", width: 64 }}>
                            {t("builder.base", { base })}
                          </span>
                        </div>
                      );
                    })}
                    <div className="muted" style={{ marginTop: 6 }}>
                      {t("builder.statTotal", { total: customTotal, budget })}
                    </div>
                  </div>
                ) : (
                  <label className="muted" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
                    <input
                      type="checkbox"
                      checked={randomizeIvs}
                      onChange={(e) => setRandomizeIvs(e.target.checked)}
                    />
                    <span>{t("builder.randomize")}</span>
                  </label>
                )}

                {statsPreview && (
                  <div className="card" style={{ marginTop: 12, padding: "12px 16px" }}>
                    <div className="stat-preview-grid">
                      {([
                        ["hp", statsPreview.stats.hp],
                        ["sp_attack", statsPreview.stats.sp_attack],
                        ["attack", statsPreview.stats.attack],
                        ["sp_defense", statsPreview.stats.sp_defense],
                        ["defense", statsPreview.stats.defense],
                        ["speed", statsPreview.stats.speed],
                      ] as [string, number][]).map(([key, value]) => (
                        <div key={key} className="cell">
                          <div className="label">{statName(key)}</div>
                          <div className="value">{value}</div>
                        </div>
                      ))}
                    </div>
                    <div className="muted">{t("builder.actualTotal", { total: statsPreview.total })}</div>
                    {growth && (
                      <div className="muted" style={{ marginTop: 4 }}>
                        {t("builder.growthInfo", {
                          curve: titleCase(growth.name.replace(/-/g, " ")),
                          exp: growth.experienceForLevel.toLocaleString(),
                          level,
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <footer className="builder-footer">
            <button type="button" className="nav-btn nav-btn-quiet" onClick={() => setSpecies(null)}>
              <ArrowLeftIcon size={15} />
              <span>{t("builder.reselect")}</span>
            </button>
            <div className="muted" style={{ fontSize: "0.8rem", flex: 1, textAlign: "center" }}>
              {notice || error ? (
                <span style={{ color: error ? "var(--danger)" : "var(--text-dim)" }}>
                  {error || notice}
                </span>
              ) : (
                t("builder.moveSet", {
                  count: selectedMoves.length,
                  list: selectedMoves.map((m) => titleCase(m)).join(" / ") || t("builder.noneSelected"),
                })
              )}
            </div>
            <button
              type="button"
              className="nav-btn nav-btn-primary"
              disabled={busy || !species || !selectedMoves.length}
              onClick={build}
            >
              {busy ? t("builder.saving") : initial ? t("builder.update") : t("builder.save")}
            </button>
          </footer>
        </main>
      </div>
    </div>
  );
}
