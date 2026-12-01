// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
export function TurnInfo({
  turnCount,
  needsSwitch,
  winner,
}: {
  turnCount: number;
  needsSwitch: boolean;
  winner: string | null;
}) {
  if (winner) {
    const text =
      winner === "player"
        ? "🏁 战斗结束！你获胜了！"
        : winner === "opponent"
          ? "🏁 战斗结束！对手获胜！"
          : "🏁 战斗结束！平局！";
    return <div className="turn-banner result">{text}</div>;
  }
  const label = needsSwitch ? "选择替补" : "选择行动";
  return (
    <div className="turn-banner">
      第 {turnCount} 回合 · {label}
    </div>
  );
}
