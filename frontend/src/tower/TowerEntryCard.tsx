import { useTranslation } from "react-i18next";
import { ArrowRightIcon, LayersIcon, SparklesIcon } from "../components/Icons";

export interface TowerEntryStatus {
  activeFloor: number | null;
  maxFloors: number;
  bestFloor: number;
}

/**
 * Landing-page entry for the Battle Tower. Displays live progress (active
 * floor or personal best) when signed in, falling back to static metadata.
 */
export function TowerEntryCard({
  onOpen,
  towerStatus,
}: {
  onOpen: () => void;
  towerStatus?: TowerEntryStatus | null;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const maxFloors = towerStatus?.maxFloors ?? 10;
  const currentBarFloor = towerStatus?.activeFloor ?? towerStatus?.bestFloor ?? 0;
  const statusPill = towerStatus?.activeFloor
    ? isZh
      ? `当前第 ${towerStatus.activeFloor} / ${maxFloors} 层 · 进行中`
      : `Floor ${towerStatus.activeFloor} / ${maxFloors} · In progress`
    : towerStatus && towerStatus.bestFloor > 0
      ? isZh
        ? `最高第 ${towerStatus.bestFloor} / ${maxFloors} 层`
        : `Best: Floor ${towerStatus.bestFloor} / ${maxFloors}`
      : t("tower.entry.meta");
  const ctaLabel = towerStatus?.activeFloor
    ? isZh
      ? `继续第 ${towerStatus.activeFloor} 层`
      : `Resume Floor ${towerStatus.activeFloor}`
    : t("tower.entry.cta");

  return (
    <section
      className="tower-entry relative overflow-hidden rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6 lg:p-7"
      aria-labelledby="tower-entry-title"
      data-testid="tower-entry-card"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-28 h-64 w-64 rounded-full bg-primary opacity-20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 right-1/4 h-64 w-64 rounded-full bg-info opacity-10 blur-3xl"
      />

      <div className="relative grid items-center gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-primary">
              <LayersIcon size={12} aria-hidden="true" />
              {t("tower.entry.eyebrow")}
            </span>
            <span className="inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-1 font-display text-2xs font-semibold uppercase tracking-[0.1em] text-fg-secondary">
              {statusPill}
            </span>
          </div>
          <h2
            id="tower-entry-title"
            className="m-0 font-heading text-xl font-semibold leading-tight tracking-tight text-fg sm:text-2xl"
          >
            {t("tower.entry.title")}
          </h2>
          <p className="mb-5 mt-2 max-w-xl text-sm leading-relaxed text-fg-secondary">
            {t("tower.entry.body")}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="tower-entry__cta group inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              onClick={onOpen}
            >
              <span>{ctaLabel}</span>
              <ArrowRightIcon size={15} aria-hidden="true" />
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-accent">
              <SparklesIcon size={13} aria-hidden="true" />
              {t("tower.entry.cpWin")}
            </span>
          </div>
        </div>

        <div
          className="tower-entry__visual relative min-w-0 overflow-hidden rounded-2xl border border-border bg-surface/80 p-4 backdrop-blur-sm"
          aria-hidden="true"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-muted">
              {t("tower.entry.visualTop")}
            </span>
            <span className="tower-entry__cp rounded-full bg-primary/15 px-2.5 py-1 font-heading text-xs font-semibold text-primary">
              {t("tower.entry.cpBadge")}
            </span>
          </div>
          <div className="tower-entry__bars mt-4 flex h-24 items-end gap-1.5 sm:gap-2">
            {[26, 32, 38, 46, 54, 62, 70, 80, 88, 100].map((height, index) => {
              const floorNum = index + 1;
              const isReached = currentBarFloor > 0 && floorNum <= currentBarFloor;
              return (
                <span
                  key={height}
                  className={`tower-entry__bar${index >= 9 ? " is-top" : index >= 6 ? " is-hard" : index >= 2 ? " is-normal" : ""}${isReached ? " ring-2 ring-primary/80" : ""}`}
                  style={{ height: `${height}%`, opacity: currentBarFloor > 0 && !isReached ? 0.35 : 1 }}
                />
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] font-medium text-fg-secondary">
            <span>{t("tower.entry.visualBottom")}</span>
            <span className="tower-entry__node">{t("tower.entry.visualTopNode")}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
