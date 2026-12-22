// PokemonBuilder.app-inspired Settings Dialog (Desktop & Mobile responsive).
//
// Centralizes Appearance (6 palettes), Language (EN / 中文), Battle Preferences
// (default speed & reduced motion), Offline Cache stats, and Trainer Account access.

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { THEME_META } from "../theme";
import { chooseTheme } from "../theme/actions";
import { useTheme } from "../theme/useTheme";
import { useAccount } from "../store/account";
import { CloseIcon, RefreshIcon, SparklesIcon } from "./Icons";

const SPEED_KEY = "pokemon-battle:default-speed";
const MOTION_KEY = "pokemon-battle:reduce-motion";

export function SettingsModal({
  open,
  onClose,
  onOpenAccount,
}: {
  open: boolean;
  onClose: () => void;
  onOpenAccount: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const theme = useTheme();
  const { account, openModal } = useAccount();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [defaultSpeed, setDefaultSpeed] = useState<"normal" | "fast">(() => {
    try {
      return localStorage.getItem(SPEED_KEY) === "fast" ? "fast" : "normal";
    } catch {
      return "normal";
    }
  });
  const [reduceMotion, setReduceMotion] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MOTION_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [cleared, setCleared] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  const toggleSpeed = (next: "normal" | "fast") => {
    setDefaultSpeed(next);
    try {
      localStorage.setItem(SPEED_KEY, next);
    } catch {
      // ignore storage restrictions
    }
  };

  const toggleMotion = (next: boolean) => {
    setReduceMotion(next);
    try {
      localStorage.setItem(MOTION_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
    if (typeof document !== "undefined") {
      document.documentElement.dataset.reduceMotion = next ? "true" : "false";
    }
  };

  const clearOfflineCache = async () => {
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      setCleared(true);
      window.setTimeout(() => setCleared(false), 2400);
    } catch {
      // ignore
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="vault-dialog"
      aria-label={isZh ? "应用设置" : "Settings"}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="vault-shell">
        <header className="vault-head">
          <div>
            <h2>{isZh ? "偏好设置 · Settings" : "Preferences · Settings"}</h2>
            <small>
              {isZh
                ? "外观主题、语言、对战动画节奏与本地缓存管理"
                : "Appearance, language, battle pacing, and offline storage"}
            </small>
          </div>
          <button
            type="button"
            className="arena-icon-btn"
            onClick={onClose}
            aria-label={isZh ? "关闭设置" : "Close settings"}
          >
            <CloseIcon size={16} />
          </button>
        </header>

        <div className="vault-body">
          {/* 1. Theme Palette (PokemonBuilder-style 6-swatch grid) */}
          <section className="flex flex-col gap-2">
            <strong className="text-xs font-bold uppercase tracking-wider text-fg-secondary">
              {isZh ? "界面主题配色" : "Appearance Theme"}
            </strong>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {THEME_META.map((item) => {
                const active = theme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => chooseTheme(item.id)}
                    className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition-all ${
                      active
                        ? "border-primary bg-primary/10 text-fg shadow-sm"
                        : "border-border bg-surface text-fg-secondary hover:bg-surface-hover"
                    }`}
                  >
                    <span
                      className="h-6 w-6 shrink-0 rounded-full border border-border"
                      style={{ background: item.swatch }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-fg">
                        {t(item.labelKey)}
                      </div>
                      <div className="truncate text-2xs text-fg-secondary">
                        {item.mode === "dark" ? (isZh ? "深色" : "Dark") : isZh ? "浅色" : "Light"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Language & Battle Pacing */}
          <div className="grid gap-4 sm:grid-cols-2">
            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3.5">
              <strong className="text-xs font-bold uppercase tracking-wider text-fg-secondary">
                {isZh ? "显示语言" : "Language"}
              </strong>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={!isZh}
                  onClick={() => void i18n.changeLanguage("en")}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    !isZh
                      ? "border-primary bg-primary/15 text-fg"
                      : "border-border bg-surface-raised text-fg-secondary"
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  aria-pressed={isZh}
                  onClick={() => void i18n.changeLanguage("zh")}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    isZh
                      ? "border-primary bg-primary/15 text-fg"
                      : "border-border bg-surface-raised text-fg-secondary"
                  }`}
                >
                  简体中文
                </button>
              </div>
            </section>

            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3.5">
              <strong className="text-xs font-bold uppercase tracking-wider text-fg-secondary">
                {isZh ? "默认对战播报节奏" : "Default Battle Pacing"}
              </strong>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={defaultSpeed === "normal"}
                  onClick={() => toggleSpeed("normal")}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    defaultSpeed === "normal"
                      ? "border-primary bg-primary/15 text-fg"
                      : "border-border bg-surface-raised text-fg-secondary"
                  }`}
                >
                  {isZh ? "标准演出" : "Normal"}
                </button>
                <button
                  type="button"
                  aria-pressed={defaultSpeed === "fast"}
                  onClick={() => toggleSpeed("fast")}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    defaultSpeed === "fast"
                      ? "border-primary bg-primary/15 text-fg"
                      : "border-border bg-surface-raised text-fg-secondary"
                  }`}
                >
                  {isZh ? "极速结算" : "Fast"}
                </button>
              </div>
            </section>
          </div>

          {/* 3. Accessibility & Offline Cache */}
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <strong className="block text-xs font-semibold text-fg">
                  {isZh ? "减弱动态效果" : "Reduce Battle Animations"}
                </strong>
                <small className="text-2xs text-fg-secondary">
                  {isZh ? "减少闪烁与震动特效，提升低功耗设备流畅度" : "Minimize screen shake and intense motion"}
                </small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={reduceMotion}
                onClick={() => toggleMotion(!reduceMotion)}
                className={`rounded-full border px-3 py-1 text-xs font-bold ${
                  reduceMotion
                    ? "border-primary bg-primary text-on-primary"
                    : "border-border bg-surface-raised text-fg-secondary"
                }`}
              >
                {reduceMotion ? (isZh ? "已开启" : "ON") : isZh ? "已关闭" : "OFF"}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <span className="text-xs text-fg-secondary">
                {account
                  ? isZh
                    ? `当前登录：@${account.username}`
                    : `Signed in as @${account.username}`
                  : isZh
                    ? "尚未登录训练家账号"
                    : "Not signed in"}
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void clearOfflineCache()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3 py-1.5 text-xs font-semibold text-fg hover:bg-surface-hover"
                >
                  <RefreshIcon size={13} />
                  <span>
                    {cleared
                      ? isZh
                        ? "缓存已清理"
                        : "Cache cleared"
                      : isZh
                        ? "清理静态缓存"
                        : "Clear Static Cache"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (account) onOpenAccount();
                    else openModal();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary"
                >
                  <SparklesIcon size={13} />
                  <span>
                    {account
                      ? isZh
                        ? "打开训练家主页"
                        : "Trainer Profile"
                      : isZh
                        ? "登录 / 注册"
                        : "Sign In"}
                  </span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </dialog>
  );
}
