// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useEffect, useState } from "react";
import type { BattleStateResponse } from "../../types";
import { MoveSelector } from "./MoveSelector";
import { SwitchSelector } from "./SwitchSelector";

type View = "main" | "move" | "bag" | "pokemon";

export function ActionSelector({
  state,
  busy,
  onMove,
  onSwitch,
}: {
  state: BattleStateResponse;
  busy: boolean;
  onMove: (index: number) => void;
  onSwitch: (index: number) => void;
}) {
  const [view, setView] = useState<View>("main");
  const [notice, setNotice] = useState<string | null>(null);

  // Reset to the main menu whenever a turn resolves (or a switch is required).
  useEffect(() => {
    setView("main");
    setNotice(null);
  }, [state.turn_count, state.needs_switch]);

  if (view === "move") {
    return (
      <MoveSelector
        moves={state.player_active.moves}
        busy={busy}
        onBack={() => setView("main")}
        onUse={onMove}
      />
    );
  }

  if (view === "bag") {
    return (
      <div className="card">
        <h4>🎒 背包</h4>
        <div className="muted">当前版本尚未实现在战斗中使用道具，背包为空。</div>
        <button onClick={() => setView("main")}>← 返回</button>
      </div>
    );
  }

  if (view === "pokemon") {
    return (
      <SwitchSelector
        team={state.player_team}
        activeIdx={state.player_idx}
        forced={false}
        busy={busy}
        onSwitch={onSwitch}
        onBack={() => setView("main")}
      />
    );
  }

  const items: { key: View; icon: string; label: string; desc: string }[] = [
    { key: "move", icon: "⚔️", label: "Fight", desc: "选择招式进行攻击" },
    { key: "bag", icon: "🎒", label: "Bag", desc: "使用背包中的道具" },
    { key: "pokemon", icon: "🔄", label: "Pokémon", desc: "替换上场的宝可梦" },
    { key: "main", icon: "🏃", label: "Run", desc: "尝试逃离战斗" },
  ];

  return (
    <div className="card">
      <h4>选择行动</h4>
      {notice && <div className="error-banner">{notice}</div>}
      <div className="btn-grid">
        {items.map((it) => (
          <div key={it.label} className="btn-cell">
            <button
              onClick={() => {
                if (it.key === "main") {
                  setNotice("这是训练家对战，无法逃跑！");
                } else {
                  setNotice(null);
                  setView(it.key);
                }
              }}
            >
              {it.icon} {it.label}
            </button>
            <div className="muted">{it.desc}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
