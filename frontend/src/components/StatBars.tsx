// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
const STAT_LABELS: [string, string, string?][] = [
  ["hp", "HP"],
  ["attack", "攻击"],
  ["defense", "防御"],
  ["sp_attack", "特攻", "special-attack"],
  ["sp_defense", "特防", "special-defense"],
  ["speed", "速度"],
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
  const max = 160;
  return (
    <div>
      {STAT_LABELS.map(([key, label, altKey]) => {
        // Pokédex profiles use PokéAPI keys ("special-attack"); built battle
        // Pokémon use normalized keys ("sp_attack"). Support both.
        const val = Number(stats?.[key] ?? stats?.[altKey ?? ""] ?? 0);
        const pct = Math.max(2, Math.min(100, (val / max) * 100));
        return (
          <div key={key} className="stat-bar">
            <span className="label">{label}</span>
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
