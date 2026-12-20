import type { PvpConnection } from "../../hooks/usePvpBattle";
import { useTranslation } from "react-i18next";

const DOT_CLASS: Record<PvpConnection, string> = {
  connecting: "bg-accent animate-pulse",
  live: "bg-success",
  waiting: "bg-accent animate-pulse",
  reconnecting: "bg-warning animate-pulse",
  paused: "bg-warning",
  blocked: "bg-danger",
  finished: "bg-fg-secondary",
};

const TEXT_CLASS: Record<PvpConnection, string> = {
  connecting: "text-fg-secondary",
  live: "text-success",
  waiting: "text-accent",
  reconnecting: "text-warning",
  paused: "text-warning",
  blocked: "text-danger",
  finished: "text-fg-secondary",
};

export function PvpConnectionChip({ connection }: { connection: PvpConnection }) {
  const { t } = useTranslation();
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 font-display text-2xs font-semibold uppercase tracking-wider ${TEXT_CLASS[connection]}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-1.5 w-1.5 rounded-full ${DOT_CLASS[connection]}`}
      />
      {t(`pvp.connection.${connection}`)}
    </span>
  );
}
