import { useTranslation } from "react-i18next";
import { MAX_TEAM_SIZE } from "../../../store/teamBuilder";
import {
  ArrowRightIcon,
  BookIcon,
  LayersIcon,
  SparklesIcon,
  SwordsIcon,
  TrashIcon,
} from "../../Icons";

/**
 * Clean, user-friendly Team Builder command bar (battle mode, AI difficulty,
 * and opponent setup live inside the dedicated Battle Arena lobby).
 */
export function BuilderHeaderBar({
  teamCount = 0,
  teamEmpty,
  starterBusy,
  onOpenPokedex,
  onSaveSquad,
  onOpenVault,
  onQuickStarter,
  onClearSquad,
  onOpenBattle,
}: {
  teamCount?: number;
  teamEmpty: boolean;
  starterBusy: boolean;
  onOpenPokedex: () => void;
  onSaveSquad: () => void;
  onOpenVault: () => void;
  onQuickStarter: () => void;
  onClearSquad: () => void;
  onOpenBattle?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");

  const ghostButton = "tb-btn tb-btn--ghost";

  return (
    <header className="tb-header">
      <div className="tb-header__row">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-display text-2xs font-bold uppercase tracking-wider text-primary-text">
              <LayersIcon size={12} />
              <span>{t("nav.team")}</span>
            </span>
            <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-mono text-2xs font-bold text-fg-secondary">
              {teamCount} / {MAX_TEAM_SIZE}
            </span>
          </div>
          <p className="m-0 text-xs text-fg-secondary">
            {isZh
              ? "从右侧图鉴池点击添加宝可梦，支持拖拽调整首发顺序、保存至仓库及实时联防评分。"
              : "Pick species from the pool to build your squad — drag to reorder, inspect coverage & save to Vault."}
          </p>
        </div>

        <div className="tb-header__actions">
          <button
            type="button"
            disabled={starterBusy || !teamEmpty}
            onClick={onQuickStarter}
            className="tb-btn tb-btn--save"
          >
            <SparklesIcon size={14} />
            <span>{starterBusy ? t("team.buildingStarter") : t("team.quickStarter")}</span>
          </button>
          <button
            type="button"
            disabled={teamEmpty}
            onClick={onSaveSquad}
            className={ghostButton}
          >
            <span>{t("builderUi.actions.save")}</span>
          </button>
          <button type="button" onClick={onOpenVault} className={ghostButton}>
            <LayersIcon size={14} />
            <span>{t("builderUi.actions.vault")}</span>
          </button>
          <button
            type="button"
            disabled={teamEmpty}
            onClick={onClearSquad}
            aria-label={t("team.clearTeam")}
            title={t("team.clearTeam")}
            className="tb-btn tb-btn--ghost text-danger disabled:opacity-40"
          >
            <TrashIcon size={14} />
            <span className="hidden sm:inline">{t("team.clearTeam")}</span>
          </button>
          <button type="button" onClick={onOpenPokedex} className={ghostButton}>
            <BookIcon size={15} />
            <span className="hidden sm:inline">{t("team.openPokedex")}</span>
          </button>
          {onOpenBattle && (
            <button
              type="button"
              onClick={onOpenBattle}
              className="tb-btn tb-btn--primary tb-header__start"
            >
              <SwordsIcon size={16} />
              <span>{isZh ? "前往对战竞技场" : "Battle Arena"}</span>
              <ArrowRightIcon size={14} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
