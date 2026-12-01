// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useMemo, useState } from "react";
import type { PokedexCatalog, PokemonProfile } from "../../types";
import { titleCase, typeColor, typeMatchups, ALL_TYPES } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { StatBars } from "../StatBars";

const CLASS_LABELS: Record<string, string> = {
  physical: "物理",
  special: "特殊",
  status: "变化",
};

export function PokedexDetail({
  name,
  catalog,
  onBack,
  onBuild,
}: {
  name: string;
  catalog: PokedexCatalog;
  onBack: () => void;
  onBuild: (species: string) => void;
}) {
  const profile: PokemonProfile = catalog.pokemon[name];
  const [moveQuery, setMoveQuery] = useState("");
  const [moveType, setMoveType] = useState<string | null>(null);
  const [moveClass, setMoveClass] = useState<string | null>(null);

  const matchups = useMemo(
    () => typeMatchups(profile.types, catalog.type_chart),
    [profile.types, catalog.type_chart]
  );

  const moves = useMemo(() => {
    return (profile.move_names ?? [])
      .map((mn) => ({ name: mn, move: catalog.moves[mn] }))
      .filter(({ move }) => move)
      .filter(({ name: mn, move }) => {
        const q = moveQuery.trim().toLowerCase();
        if (q && !mn.includes(q)) return false;
        if (moveType && move.move_type !== moveType) return false;
        if (moveClass && move.damage_class !== moveClass) return false;
        return true;
      });
  }, [profile.move_names, catalog.moves, moveQuery, moveType, moveClass]);

  const heightM = (profile.height ?? 0) / 10;
  const weightKg = (profile.weight ?? 0) / 10;

  return (
    <div className="app">
      <button onClick={onBack}>← 返回图鉴列表</button>

      <div className="card" style={{ marginTop: 12 }}>
        <div className="detail-head">
          <img
            className="big"
            src={getPokemonImage(profile.name, "full")}
            alt={profile.name}
            onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
          />
          <div style={{ flex: 1 }}>
            <div className="muted" style={{ fontWeight: 800 }}>
              #{String(profile.id).padStart(3, "0")}
            </div>
            <h1 style={{ fontSize: "1.9rem", margin: "2px 0 6px" }}>{titleCase(profile.name)}</h1>
            <div>
              {profile.types.map((t) => (
                <span key={t} className="type-chip" style={{ background: typeColor(t) }}>
                  {titleCase(t)}
                </span>
              ))}
            </div>
            <div className="muted" style={{ marginTop: 10 }}>
              身高 {heightM.toFixed(1)} m · 体重 {weightKg.toFixed(1)} kg · 基础经验{" "}
              {profile.base_experience ?? "—"}
            </div>
            <div className="muted">
              特性：{profile.abilities.map(titleCase).join(" / ")}
              {profile.hidden_abilities.length > 0 && (
                <> · 隐藏特性：{profile.hidden_abilities.map(titleCase).join(" / ")}</>
              )}
            </div>
            <button className="primary" style={{ marginTop: 14 }} onClick={() => onBuild(profile.name)}>
              ⚔️ 选为出战宝可梦并去构筑
            </button>
          </div>
        </div>
      </div>

      <div className="two-col" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>基础能力值</h3>
          <StatBars stats={profile.stats} />
        </div>
        <div className="card">
          <h3>属性克制</h3>
          <div className="muted">弱于（2×）</div>
          <div className="matchup-group">
            {(matchups.weak.length
              ? matchups.weak
              : []
            ).map((t) => (
              <span key={t} className="type-chip" style={{ background: typeColor(t) }}>
                {titleCase(t)}
              </span>
            ))}
            {!matchups.weak.length && <span className="muted">无</span>}
          </div>
          <div className="muted">抵抗（½×）</div>
          <div className="matchup-group">
            {matchups.resistant.map((t) => (
              <span key={t} className="type-chip" style={{ background: typeColor(t) }}>
                {titleCase(t)}
              </span>
            ))}
            {!matchups.resistant.length && <span className="muted">无</span>}
          </div>
          <div className="muted">免疫（0×）</div>
          <div className="matchup-group">
            {matchups.immune.map((t) => (
              <span key={t} className="type-chip" style={{ background: typeColor(t) }}>
                {titleCase(t)}
              </span>
            ))}
            {!matchups.immune.length && <span className="muted">无</span>}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>可学习招式（{moves.length}）</h3>
        <div className="filter-bar">
          <input
            placeholder="搜索招式…"
            value={moveQuery}
            onChange={(e) => setMoveQuery(e.target.value)}
          />
          <select value={moveType ?? ""} onChange={(e) => setMoveType(e.target.value || null)}>
            <option value="">全部属性</option>
            {ALL_TYPES.map((t) => (
              <option key={t} value={t}>{titleCase(t)}</option>
            ))}
          </select>
          <select value={moveClass ?? ""} onChange={(e) => setMoveClass(e.target.value || null)}>
            <option value="">全部类别</option>
            <option value="physical">物理</option>
            <option value="special">特殊</option>
            <option value="status">变化</option>
          </select>
        </div>
        <table className="move-table">
          <thead>
            <tr>
              <th>招式</th>
              <th>属性</th>
              <th>类别</th>
              <th>威力</th>
              <th>命中</th>
              <th>PP</th>
            </tr>
          </thead>
          <tbody>
            {moves.map(({ name: mn, move }) => (
              <tr key={mn}>
                <td style={{ fontWeight: 700 }}>{titleCase(mn)}</td>
                <td>
                  <span className="type-chip" style={{ background: typeColor(move.move_type) }}>
                    {titleCase(move.move_type)}
                  </span>
                </td>
                <td>{CLASS_LABELS[move.damage_class] ?? move.damage_class}</td>
                <td>{move.power || "—"}</td>
                <td>{move.accuracy}%</td>
                <td>{move.pp}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!moves.length && <div className="empty-state">没有找到匹配的招式。</div>}
      </div>
    </div>
  );
}
