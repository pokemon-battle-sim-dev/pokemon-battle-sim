// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
export function BattleHeader({
  mode,
  onModeChange,
  onExit,
}: {
  mode: "fast" | "normal";
  onModeChange: (m: "fast" | "normal") => void;
  onExit: () => void;
}) {
  return (
    <div className="topbar">
      <h1>⚔️ 宝可梦对战</h1>
      <div className="row">
        <div className="seg">
          <button
            className={mode === "fast" ? "active" : ""}
            onClick={() => onModeChange("fast")}
          >
            ⚡ 快速
          </button>
          <button
            className={mode === "normal" ? "active" : ""}
            onClick={() => onModeChange("normal")}
          >
            🎬 正常速度
          </button>
        </div>
        <button className="danger" onClick={onExit}>
          🚪 退出
        </button>
      </div>
    </div>
  );
}
