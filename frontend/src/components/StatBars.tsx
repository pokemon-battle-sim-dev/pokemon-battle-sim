import { useTranslation } from "react-i18next";
import { statName } from "../utils/format";

// PokéAPI stat keys in display order.
const STAT_KEYS: [string, string?][] = [
  ["hp"],
  ["attack"],
  ["defense"],
  ["sp_attack", "special-attack"],
  ["sp_defense", "special-defense"],
  ["speed"],
];

const STAT_COLORS: Record<string, string> = {
  hp: "#22c55e",
  attack: "#e8754d",
  defense: "#4f8edb",
  sp_attack: "#cf5e89",
  sp_defense: "#56aeb2",
  speed: "#d6a91d",
};

export function StatBars({ stats }: { stats: Record<string, number> }) {
  const { t } = useTranslation();
  void t; // subscribe to language changes (labels resolve via statName)
  const max = 160;
  return (
    <div>
      {STAT_KEYS.map(([key, altKey]) => {
        // Pokédex profiles use PokéAPI keys ("special-attack"); built battle
        // Pokémon use normalized keys ("sp_attack"). Support both.
        const val = Number(stats?.[key] ?? stats?.[altKey ?? ""] ?? 0);
        const pct = Math.max(2, Math.min(100, (val / max) * 100));
        return (
          <div key={key} className="stat-bar">
            <span className="label">{statName(key)}</span>
            <div className="track">
              <div
                className="fill"
                style={{ width: `${pct}%`, background: STAT_COLORS[key] ?? "var(--accent-2)" }}
              />
            </div>
            <span className="value">{val}</span>
          </div>
        );
      })}
    </div>
  );
}
