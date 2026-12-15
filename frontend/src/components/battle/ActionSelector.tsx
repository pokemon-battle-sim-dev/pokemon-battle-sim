import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BattleStateResponse } from "../../types";
import { titleCase } from "../../utils/format";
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
  const { t } = useTranslation();
  const [view, setView] = useState<View>("main");
  const [notice, setNotice] = useState<string | null>(null);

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
      <div>
        <div className="command-head">
          <div>
            <div className="command-eyebrow">BAG</div>
            <h2>{t("battle.bag")}</h2>
          </div>
        </div>
        <div className="muted">{t("battle.bagEmpty")}</div>
        <button className="nav-btn nav-btn-secondary" onClick={() => setView("main")} style={{ marginTop: 12 }}>
          {t("common.back")}
        </button>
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

  const items: { key: View; icon: string; label: string; desc: string; cls: string }[] = [
    { key: "move", icon: "⚔", label: t("battle.fight"), desc: t("battle.fightDesc"), cls: "command-fight" },
    { key: "bag", icon: "🎒", label: t("battle.bagLabel"), desc: t("battle.bagDesc"), cls: "command-bag" },
    { key: "pokemon", icon: "⇄", label: t("battle.pokemon"), desc: t("battle.pokemonDesc"), cls: "command-switch" },
    { key: "main", icon: "➜", label: t("battle.run"), desc: t("battle.runDesc"), cls: "command-run" },
  ];

  return (
    <div>
      <div className="command-head">
        <div>
          <div className="command-eyebrow">YOUR TURN · COMMAND SELECT</div>
          <h2>What will <em>{titleCase(state.player_active.name)}</em> do?</h2>
        </div>
      </div>
      {notice && <div className="error-banner">{notice}</div>}
      <div className="command-grid-pro">
        {items.map((it) => (
          <button
            key={it.key}
            className={`command-card ${it.cls}`}
            onClick={() => {
              if (it.key === "main") {
                setNotice(t("battle.noRun"));
              } else {
                setNotice(null);
                setView(it.key);
              }
            }}
          >
            <span className="command-icon">{it.icon}</span>
            <span className="command-copy">
              <strong>{it.label}</strong>
              <small>{it.desc}</small>
            </span>
            <span className="command-arrow">↗</span>
          </button>
        ))}
      </div>
    </div>
  );
}
