import { useMemo, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { SavedTeamRecord } from "../../data/accountStore";
import { titleCase, typeColor } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { ratePokemon, rateSquadWithDistribution } from "../../utils/teamRating";
import { formatTeamShowdown } from "../../utils/trainerProfile";
import { TypeIcon } from "../TypeIcon";
import { CheckIcon, CopyIcon, PencilIcon, PlusIcon, SwordsIcon, TrashIcon } from "../Icons";

export function SavedTeamDeckCard({
  record,
  typeChart,
  onLoadToSide,
  onDuplicate,
  onRename,
  onDelete,
}: {
  record: SavedTeamRecord;
  typeChart: Record<string, Record<string, number>>;
  onLoadToSide: (side: "player" | "opponent") => void;
  onDuplicate: () => void;
  onRename: (nextName: string) => void;
  onDelete: () => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(record.name);
  const [copied, setCopied] = useState(false);

  const rating = useMemo(
    () => rateSquadWithDistribution(record.entries, typeChart),
    [record.entries, typeChart]
  );

  const leadAccent = typeColor(record.entries[0]?.pokemon.types[0] ?? "normal");
  const slots = Array.from({ length: 6 }, (_, i) => record.entries[i] ?? null);

  const copyShowdown = async () => {
    try {
      await navigator.clipboard.writeText(formatTeamShowdown(record));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in restricted contexts.
    }
  };

  const commitRename = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== record.name) onRename(trimmed);
    setEditing(false);
  };

  return (
    <article
      className="pb-deck-card"
      style={{ "--deck-accent": leadAccent } as CSSProperties}
    >
      <div className="pb-deck-head">
        <div className="pb-deck-title-group">
          {editing ? (
            <span className="team-name-editor">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") {
                    setDraft(record.name);
                    setEditing(false);
                  }
                }}
                maxLength={48}
                autoFocus
                aria-label={isZh ? "重命名队伍" : "Rename team"}
                className="team-name-input"
              />
              <button
                type="button"
                className="nav-btn nav-btn-primary"
                style={{ padding: "4px 8px", fontSize: "0.72rem" }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={commitRename}
                aria-label={isZh ? "保存队伍名称" : "Save team name"}
              >
                <CheckIcon size={13} />
              </button>
            </span>
          ) : (
            <h3
              style={{ cursor: "pointer" }}
              title={isZh ? "点击编辑队伍名称" : "Click to rename team"}
              onClick={() => {
                setDraft(record.name);
                setEditing(true);
              }}
            >
              {record.name}
            </h3>
          )}
          <span className={`pb-side-pill ${record.side}`}>
            {record.side === "opponent" ? (isZh ? "敌方 AI" : "AI Squad") : isZh ? "我方队伍" : "Player"}
          </span>
        </div>

        <div className="pb-score-pill">
          <span>{rating.overallScore}</span>
          <span style={{ opacity: 0.7 }}>·</span>
          <span>
            {rating.grade === "excellent"
              ? "A"
              : rating.grade === "solid"
                ? "B"
                : rating.grade === "fair"
                  ? "C"
                  : rating.grade === "weak"
                    ? "D"
                    : "·"}
          </span>
          <span style={{ opacity: 0.7 }}>· σ {rating.stdDev}</span>
        </div>
      </div>

      {/* Iconic 6-slot pokemonbuilder.app visual team showcase */}
      <div className="pb-six-grid">
        {slots.map((entry, idx) => {
          if (!entry) {
            return (
              <div key={`empty-${idx}`} className="pb-slot empty" aria-label="Empty slot">
                <PlusIcon size={16} />
              </div>
            );
          }
          const mon = entry.pokemon;
          const accent = typeColor(mon.types[0] ?? "normal");
          const ind = ratePokemon(mon, typeChart);
          return (
            <div
              key={entry.id || `${mon.name}-${idx}`}
              className="pb-slot"
              style={{ "--slot-accent": accent } as CSSProperties}
              title={`${titleCase(mon.name)} · ${titleCase(mon.ability)} · ${mon.nature}`}
            >
              <img
                src={getPokemonImage(mon.name, "full")}
                alt={mon.name}
                loading="lazy"
                onError={(e) => {
                  const img = e.target as HTMLImageElement;
                  if (!img.dataset.fb) {
                    img.dataset.fb = "1";
                    img.src = getPokemonImage(mon.name, "thumb");
                  }
                }}
              />
              <span className="pb-slot-name">{titleCase(mon.name)}</span>
              <div className="pb-slot-types">
                {mon.types.map((tp) => (
                  <TypeIcon key={tp} type={tp} size={13} />
                ))}
              </div>
              <span className="pb-slot-score">
                {ind.tier} · {ind.score}
              </span>
            </div>
          );
        })}
      </div>

      <div className="pb-deck-foot">
        <span className="pb-deck-meta">
          {record.entries.length}/6 · {isZh ? "均分" : "Avg"} {rating.meanIndividual} ·{" "}
          {isZh ? "联防" : "Cov"} {rating.coverageScore} ·{" "}
          {new Date(record.savedAt).toLocaleDateString()}
        </span>

        <div className="pb-deck-actions">
          <button
            type="button"
            className="nav-btn nav-btn-primary"
            onClick={() => onLoadToSide("player")}
          >
            <SwordsIcon size={13} />
            <span>{isZh ? "载入我方" : "Load Player"}</span>
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            onClick={() => onLoadToSide("opponent")}
          >
            <span>{isZh ? "载入敌方" : "Load AI"}</span>
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            title={isZh ? "复制队伍" : "Duplicate"}
            onClick={onDuplicate}
          >
            <CopyIcon size={13} />
            <span>{isZh ? "复制" : "Clone"}</span>
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            title={isZh ? "导出 Showdown 文本" : "Copy Showdown export"}
            onClick={() => void copyShowdown()}
          >
            <span>{copied ? (isZh ? "已复制" : "Copied!") : "Export"}</span>
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            title={isZh ? "重命名" : "Rename"}
            onClick={() => {
              setDraft(record.name);
              setEditing(true);
            }}
          >
            <PencilIcon size={13} />
          </button>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            aria-label={isZh ? `删除 ${record.name}` : `Delete ${record.name}`}
            onClick={onDelete}
          >
            <TrashIcon size={13} />
          </button>
        </div>
      </div>
    </article>
  );
}
