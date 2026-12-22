// Visual Saved Team Picker replacing raw <select> dropdowns across
// BattleLobbyPage and PvpPage (responsive Desktop & Mobile).

import { useTranslation } from "react-i18next";
import type { SavedTeamRecord } from "../../data/accountStore";
import { titleCase } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { CheckIcon, LayersIcon } from "../Icons";

export function SavedTeamPicker({
  teams,
  selectedId,
  onSelect,
}: {
  teams: SavedTeamRecord[];
  selectedId: string | null;
  onSelect: (team: SavedTeamRecord) => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;

  if (teams.length === 0) return null;

  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs font-semibold text-fg-secondary">
        <span className="inline-flex items-center gap-1.5">
          <LayersIcon size={13} />
          <span>{isZh ? "快速切换已保存队伍" : "Quick Switch Saved Squad"}</span>
        </span>
        <span>{teams.length}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {teams.map((tm) => {
          const active = tm.id === selectedId;
          return (
            <button
              key={tm.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(tm)}
              className={`flex flex-col gap-1.5 rounded-2xl border p-2.5 text-left transition-all ${
                active
                  ? "border-primary bg-primary/10 shadow-sm"
                  : "border-border bg-surface hover:border-primary/40 hover:bg-surface-hover"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-fg">{tm.name}</span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-raised px-2 py-0.5 text-2xs font-semibold text-fg-secondary">
                  {active && <CheckIcon size={11} className="text-primary-text" />}
                  <span>{tm.entries.length}/6</span>
                </span>
              </div>
              <div className="flex items-center gap-1 overflow-hidden">
                {tm.entries.slice(0, 6).map((entry, idx) => (
                  <img
                    key={`${tm.id}-${idx}`}
                    src={getPokemonImage(entry.pokemon.name, "thumb")}
                    alt={titleCase(entry.pokemon.name)}
                    title={titleCase(entry.pokemon.name)}
                    className="h-7 w-7 shrink-0 rounded-lg bg-surface-raised object-contain p-0.5"
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
