import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import {
  DEFAULT_LEVEL,
  MAX_LEVEL,
  MIN_LEVEL,
  SCREEN_OPTIONS,
  STAGE_STATS,
  TERRAIN_OPTIONS,
  WEATHER_OPTIONS,
  abilityChoices,
  calculateMatchup,
  clampLevel,
  clampStage,
  defaultMatchup,
  defaultMoveFor,
  defaultSide,
  multiplierLabel,
  neutralStats,
  selectableMovesFor,
  type AttackerStatus,
  type MatchupResult,
  type ScreenSetting,
  type SideState,
  type StageStat,
  type TerrainSetting,
  type WeatherSetting,
} from "../components/damageCalc/damageCalcModel";
import { TypeIcon } from "../components/TypeIcon";
import {
  ChevronDownIcon,
  RefreshIcon,
  ShieldIcon,
  SwordsIcon,
  SwapIcon,
  ZapIcon,
} from "../components/Icons";
import { getPokemonImage } from "../utils/pokemonAssets";
import { moveClassName, titleCase, typeName } from "../utils/format";

const INPUT_CLASS =
  "h-10 w-full rounded-xl border border-border bg-surface-sunken/70 px-3 text-sm font-semibold text-fg outline-none transition placeholder:font-normal placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/30";

const PILL_BASE =
  "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

const STAT_FIELDS: { key: keyof SideState["stats"]; labelKey: string; max: number }[] = [
  { key: "hp", labelKey: "hp", max: 9999 },
  { key: "attack", labelKey: "attack", max: 9999 },
  { key: "defense", labelKey: "defense", max: 9999 },
  { key: "sp_attack", labelKey: "spAttack", max: 9999 },
  { key: "sp_defense", labelKey: "spDefense", max: 9999 },
];

const STAGE_LABEL_KEYS: Record<StageStat, string> = {
  attack: "attack",
  defense: "defense",
  sp_attack: "spAttack",
  sp_defense: "spDefense",
};

function ChoicePill({
  active,
  label,
  onClick,
  testId,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      onClick={onClick}
      className={`${PILL_BASE} ${
        active
          ? "border-primary bg-primary text-on-primary shadow-[0_10px_24px_-12px_var(--color-primary)]"
          : "border-border bg-surface-sunken/60 text-fg-secondary hover:border-primary/50 hover:text-fg"
      }`}
    >
      {label}
    </button>
  );
}

function TypeBadges({ types }: { types: readonly string[] }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {types.map((type) => (
        <span
          key={type}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-sunken/70 px-2.5 py-1 text-2xs font-semibold text-fg"
        >
          <TypeIcon type={type} size={14} />
          {typeName(type)}
        </span>
      ))}
    </span>
  );
}

function StageStepper({
  side,
  stat,
  value,
  onChange,
}: {
  side: "attacker" | "defender";
  stat: StageStat;
  value: number;
  onChange: (next: number) => void;
}) {
  const { t } = useTranslation();
  const label = t(`damageCalc.${STAGE_LABEL_KEYS[stat]}`);
  const testBase = `damage-stage-${side}-${stat}`;
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-border/80 bg-surface-sunken/45 px-2.5 py-2">
      <span className="text-2xs font-semibold uppercase tracking-[0.12em] text-muted">
        {label}
      </span>
      <span className="flex items-center justify-between gap-1">
        <button
          type="button"
          data-testid={`${testBase}-minus`}
          aria-label={`${t("damageCalc.decreaseStage")} ${label}`}
          disabled={value <= -6}
          onClick={() => onChange(clampStage(value - 1))}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface p-0 text-sm font-bold text-fg transition hover:border-primary/60 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          −
        </button>
        <span
          data-testid={testBase}
          className="w-8 text-center font-display text-xs font-bold tabular-nums text-fg"
        >
          {value > 0 ? `+${value}` : value}
        </span>
        <button
          type="button"
          data-testid={`${testBase}-plus`}
          aria-label={`${t("damageCalc.increaseStage")} ${label}`}
          disabled={value >= 6}
          onClick={() => onChange(clampStage(value + 1))}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface p-0 text-sm font-bold text-fg transition hover:border-primary/60 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          +
        </button>
      </span>
    </div>
  );
}

function SideCard({
  role,
  step,
  side,
  catalog,
  onSideChange,
  onSpeciesChange,
}: {
  role: "attacker" | "defender";
  step: string;
  side: SideState;
  catalog: PokedexCatalog;
  onSideChange: (next: SideState) => void;
  onSpeciesChange: (species: string) => void;
}) {
  const { t } = useTranslation();
  const profile = catalog.pokemon[side.species];
  const abilities = abilityChoices(catalog, side.species);
  const title = role === "attacker" ? t("damageCalc.attacker") : t("damageCalc.defender");
  const stepTone =
    role === "attacker"
      ? "border-primary/35 bg-primary/15 text-primary"
      : "border-accent/35 bg-accent/15 text-accent";

  const setStage = (stat: StageStat, next: number) => {
    onSideChange({ ...side, stages: { ...side.stages, [stat]: next } });
  };
  const setStat = (key: keyof SideState["stats"], raw: string) => {
    if (raw === "") return;
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return;
    const value = Math.max(1, Math.min(9999, Math.round(numeric)));
    onSideChange({ ...side, stats: { ...side.stats, [key]: value } });
  };

  return (
    <section
      data-testid={`damage-${role}-card`}
      className="rounded-3xl border border-border bg-surface-raised p-4 shadow-lg sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex h-8 min-w-8 items-center justify-center rounded-xl border px-2 font-display text-2xs font-bold tracking-wider ${stepTone}`}
          >
            {step}
          </span>
          <h2 className="font-heading text-lg font-bold tracking-tight text-fg">{title}</h2>
        </div>
        {profile && <TypeBadges types={profile.types} />}
      </div>

      <div className="mt-4 flex items-start gap-3.5">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-surface-sunken/70">
          {side.species ? (
            <img
              src={getPokemonImage(side.species, "thumb")}
              alt={titleCase(side.species)}
              loading="lazy"
              decoding="async"
              className="h-16 w-16 object-contain"
            />
          ) : null}
        </div>
        <div className="grid min-w-0 flex-1 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
              {t("damageCalc.species")}
            </span>
            <select
              data-testid={`damage-${role}-species`}
              aria-label={`${title} ${t("damageCalc.species")}`}
              value={side.species}
              onChange={(event) => onSpeciesChange(event.target.value)}
              className={INPUT_CLASS}
            >
              {catalog.names.map((name) => (
                <option key={name} value={name}>
                  {titleCase(name)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
              {t("damageCalc.ability")}
            </span>
            <select
              data-testid={`damage-${role}-ability`}
              aria-label={`${title} ${t("damageCalc.ability")}`}
              value={side.ability}
              onChange={(event) => onSideChange({ ...side, ability: event.target.value })}
              className={INPUT_CLASS}
            >
              {abilities.length === 0 && <option value="">—</option>}
              {abilities.map((ability) => (
                <option key={ability} value={ability}>
                  {titleCase(ability)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
            {t("damageCalc.level")}
          </span>
          <input
            data-testid={`damage-${role}-level`}
            aria-label={`${title} ${t("damageCalc.level")}`}
            type="number"
            inputMode="numeric"
            min={MIN_LEVEL}
            max={MAX_LEVEL}
            value={side.level}
            onChange={(event) => {
              if (event.target.value === "") return;
              const nextLevel = clampLevel(Number(event.target.value));
              onSideChange({
                ...side,
                level: nextLevel,
                stats: neutralStats(catalog, side.species, nextLevel),
              });
            }}
            className={INPUT_CLASS}
          />
        </label>
        {STAT_FIELDS.map((field) => (
          <label key={field.key} className="block">
            <span className="mb-1 block text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
              {t(`damageCalc.${field.labelKey}`)}
            </span>
            <input
              data-testid={`damage-${role}-stat-${field.key}`}
              aria-label={`${title} ${t(`damageCalc.${field.labelKey}`)}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={field.max}
              value={side.stats[field.key]}
              onChange={(event) => setStat(field.key, event.target.value)}
              className={INPUT_CLASS}
            />
          </label>
        ))}
      </div>
      <p className="mt-2.5 text-2xs leading-relaxed text-muted">{t("damageCalc.statsHint")}</p>

      <div className="mt-4 border-t border-border/70 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-secondary">
            {t("damageCalc.stages")}
          </h3>
          <span className="text-2xs text-muted">{t("damageCalc.stagesHint")}</span>
        </div>
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {STAGE_STATS.map((stat) => (
            <StageStepper
              key={stat}
              side={role}
              stat={stat}
              value={side.stages[stat]}
              onChange={(next) => setStage(stat, next)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function ResultPanel({
  result,
  attackerName,
  defenderName,
  weather,
  terrain,
  critical,
  screens,
  attackerStatus,
  attackerLowHp,
}: {
  result: MatchupResult;
  attackerName: string;
  defenderName: string;
  weather: WeatherSetting;
  terrain: TerrainSetting;
  critical: boolean;
  screens: readonly ScreenSetting[];
  attackerStatus: AttackerStatus;
  attackerLowHp: boolean;
}) {
  const { t } = useTranslation();
  const isImmune = result.outcome === "immune";
  const rangeText =
    result.damageMin === result.damageMax
      ? String(result.damageMin)
      : `${result.damageMin}–${result.damageMax}`;
  const percentText = `${result.minPercent.toFixed(1)}%–${result.maxPercent.toFixed(1)}%`;
  const koText = isImmune
    ? t("damageCalc.koImmune")
    : result.koRolls >= result.totalRolls
      ? t("damageCalc.koGuaranteed")
      : result.koRolls === 0
        ? t("damageCalc.koNone")
        : t("damageCalc.koSome", { count: result.koRolls });
  const screenLabels = {
    reflect: t("damageCalc.screenReflect"),
    "light-screen": t("damageCalc.screenLightScreen"),
    "aurora-veil": t("damageCalc.screenAuroraVeil"),
  } as const;
  const screenText =
    screens.length > 0 ? screens.map((screen) => screenLabels[screen]).join(", ") : t("damageCalc.none");
  return (
    <aside
      data-testid="damage-result"
      aria-live="polite"
      className="h-fit rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6 xl:sticky xl:top-6"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-display text-2xs font-semibold uppercase tracking-[0.18em] text-accent">
          {t("damageCalc.resultKicker")}
        </p>
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-surface text-primary shadow-sm">
          <ZapIcon size={18} />
        </span>
      </div>
      <h2 className="mt-3 font-heading text-xl font-bold tracking-tight text-fg">
        {titleCase(result.moveName)}
      </h2>
      <p className="mt-1 text-xs text-fg-secondary">
        {attackerName} <span aria-hidden="true">→</span> {defenderName}
      </p>

      <div className="mt-5 rounded-2xl border border-border bg-surface-sunken/60 p-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div
              data-testid="damage-range"
              className="whitespace-nowrap font-heading text-4xl font-bold leading-none tracking-tight text-fg sm:text-5xl xl:text-4xl 2xl:text-5xl"
            >
              {rangeText}
            </div>
            <p data-testid="damage-percent" className="mt-2 text-xs font-medium text-fg-secondary">
              {t("damageCalc.percentOfHp", { percent: percentText, hp: result.defenderMaxHp })}
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-full border border-border bg-surface px-2.5 py-1 text-2xs font-semibold uppercase tracking-wider text-muted">
            {t("damageCalc.rollsBadge", { count: result.totalRolls })}
          </span>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-active/80" aria-hidden="true">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${Math.min(100, Math.max(isImmune ? 0 : 2, result.maxPercent))}%` }}
          />
        </div>
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-border/80 bg-surface/65 px-3 py-2.5">
          <ShieldIcon size={16} className="mt-0.5 shrink-0 text-primary" />
          <p data-testid="damage-ko" className="text-xs font-semibold leading-relaxed text-fg">
            {koText}
          </p>
        </div>
      </div>

      <div className="mt-5" aria-hidden="true">
        <div className="flex h-11 items-end gap-1">
          {result.rolls.map((entry) => {
            const spread = Math.max(1, result.damageMax - result.damageMin);
            const ratio =
              result.outcome === "damage" ? (entry.damage - result.damageMin) / spread : 0;
            return (
              <span
                key={entry.roll}
                className="flex-1 rounded-t-sm bg-primary/70"
                style={{ height: `${Math.round(12 + ratio * 28)}px` }}
              />
            );
          })}
        </div>
        <div className="mt-1.5 flex justify-between text-2xs font-medium text-muted">
          <span>85%</span>
          <span>{t("damageCalc.rollSpread")}</span>
          <span>100%</span>
        </div>
      </div>

      <dl className="mt-5 divide-y divide-border/70 border-t border-border/70">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.moveLabel")}</dt>
          <dd className="text-right text-xs font-semibold text-fg">
            {titleCase(result.moveName)} · {t("damageCalc.powerShort", { power: result.movePower })}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.typeEffectiveness")}</dt>
          <dd className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <TypeIcon type={result.effectiveMoveType} size={14} />
            {multiplierLabel(result.typeMultiplier)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.stab")}</dt>
          <dd className="text-xs font-semibold text-fg">×{result.stab.toFixed(1)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.critical")}</dt>
          <dd className="text-xs font-semibold text-fg">
            {critical ? "×1.5" : "×1"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.weather")}</dt>
          <dd className="text-xs font-semibold text-fg">
            {t(`damageCalc.weatherOptions.${weather}`)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.terrain")}</dt>
          <dd className="text-xs font-semibold text-fg">
            {t(`damageCalc.terrainOptions.${terrain}`)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.screens")}</dt>
          <dd className="max-w-[65%] text-right text-xs font-semibold text-fg">{screenText}</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.attackerStatus")}</dt>
          <dd className="text-xs font-semibold text-fg">
            {attackerStatus === "burn" ? t("damageCalc.burn") : t("damageCalc.none")}
            {attackerLowHp ? ` · ${t("damageCalc.lowHp")}` : ""}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-xs text-muted">{t("damageCalc.defenderHp")}</dt>
          <dd className="text-xs font-semibold text-fg">{result.defenderMaxHp} HP</dd>
        </div>
      </dl>

      <p className="mt-4 text-2xs leading-relaxed text-muted">{t("damageCalc.disclaimer")}</p>
    </aside>
  );
}

function DamageCalcLab({ catalog }: { catalog: PokedexCatalog }) {
  const { t } = useTranslation();
  const initial = useMemo(() => defaultMatchup(catalog), [catalog]);
  const [attacker, setAttacker] = useState<SideState>(() =>
    defaultSide(catalog, initial.attacker, DEFAULT_LEVEL)
  );
  const [defender, setDefender] = useState<SideState>(() =>
    defaultSide(catalog, initial.defender, DEFAULT_LEVEL)
  );
  const [moveName, setMoveName] = useState(initial.moveName);
  const [moveQuery, setMoveQuery] = useState("");
  const [weather, setWeather] = useState<WeatherSetting>("none");
  const [terrain, setTerrain] = useState<TerrainSetting>("none");
  const [critical, setCritical] = useState(false);
  const [screens, setScreens] = useState<ScreenSetting[]>([]);
  const [attackerStatus, setAttackerStatus] = useState<AttackerStatus>("none");
  const [attackerLowHp, setAttackerLowHp] = useState(false);

  const attackerMoves = useMemo(
    () => selectableMovesFor(catalog, attacker.species),
    [catalog, attacker.species]
  );
  const visibleMoves = useMemo(() => {
    const query = moveQuery.trim().toLowerCase();
    if (!query) return attackerMoves;
    return attackerMoves.filter(
      (name) => name === moveName || titleCase(name).toLowerCase().includes(query)
    );
  }, [attackerMoves, moveName, moveQuery]);
  const moveProfile = moveName ? catalog.moves[moveName] : undefined;
  const result = useMemo(
    () =>
      moveName
        ? calculateMatchup(catalog, attacker, defender, moveName, {
            weather,
            terrain,
            critical,
            screens,
            attackerStatus,
            attackerLowHp,
          })
        : null,
    [
      catalog,
      attacker,
      defender,
      moveName,
      weather,
      terrain,
      critical,
      screens,
      attackerStatus,
      attackerLowHp,
    ]
  );

  const changeAttackerSpecies = (species: string) => {
    setAttacker(defaultSide(catalog, species, attacker.level));
    setMoveName(defaultMoveFor(catalog, species));
    setMoveQuery("");
  };
  const changeDefenderSpecies = (species: string) => {
    setDefender(defaultSide(catalog, species, defender.level));
  };
  const swapSides = () => {
    const nextAttacker = defender;
    setAttacker(nextAttacker);
    setDefender(attacker);
    setMoveName(defaultMoveFor(catalog, nextAttacker.species));
    setMoveQuery("");
    setAttackerStatus("none");
    setAttackerLowHp(false);
  };
  const resetAll = () => {
    const fresh = defaultMatchup(catalog);
    setAttacker(defaultSide(catalog, fresh.attacker, DEFAULT_LEVEL));
    setDefender(defaultSide(catalog, fresh.defender, DEFAULT_LEVEL));
    setMoveName(fresh.moveName);
    setMoveQuery("");
    setWeather("none");
    setTerrain("none");
    setCritical(false);
    setScreens([]);
    setAttackerStatus("none");
    setAttackerLowHp(false);
  };
  const viewResult = () => {
    const target = document.querySelector('[data-testid="damage-result"]');
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  const toggleScreen = (screen: ScreenSetting) => {
    setScreens((current) =>
      current.includes(screen) ? current.filter((item) => item !== screen) : [...current, screen]
    );
  };

  const attackerName = titleCase(attacker.species);
  const defenderName = titleCase(defender.species);

  return (
    <div data-testid="damage-page" className="mx-auto w-full max-w-[1320px] pb-16">
      <section className="relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-8 lg:p-10">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-primary/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-1/3 h-56 w-56 rounded-full bg-accent/10 blur-3xl" />
        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-surface text-primary shadow-sm">
                <SwordsIcon size={18} />
              </span>
              <p className="font-display text-2xs font-semibold uppercase tracking-[0.18em] text-accent">
                {t("damageCalc.kicker")}
              </p>
            </div>
            <h1
              data-testid="damage-title"
              className="mt-4 max-w-xl font-heading text-3xl font-bold leading-tight tracking-tight text-fg sm:text-4xl lg:text-[2.7rem]"
            >
              {t("damageCalc.title")}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fg-secondary sm:text-base">
              {t("damageCalc.lead")}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-2xs font-semibold text-fg">
                <ZapIcon size={14} className="text-primary" />
                {t("damageCalc.badgeLocal")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-2xs font-semibold text-fg">
                <ShieldIcon size={14} className="text-accent" />
                {t("damageCalc.badgeRolls")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-2xs font-semibold text-fg">
                {t("damageCalc.badgeEngine")}
              </span>
            </div>
          </div>
          <div className="w-full shrink-0 rounded-2xl border border-border bg-surface/70 p-4 backdrop-blur-sm lg:w-[280px]">
            <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
              {t("damageCalc.heroCardKicker")}
            </p>
            <p className="mt-2 font-heading text-xl font-semibold text-fg">
              {attackerName} <span aria-hidden="true">→</span> {defenderName}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-fg-secondary">
              {moveName ? titleCase(moveName) : t("damageCalc.noMoves")}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1 text-2xs font-semibold text-fg">
                Lv. {attacker.level} / {defender.level}
              </span>
              {moveProfile && (
                <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1 text-2xs font-semibold text-fg">
                  {t("damageCalc.powerShort", { power: moveProfile.power ?? 0 })}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="mt-5 grid gap-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs leading-relaxed text-muted">{t("damageCalc.labHint")}</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="damage-view-result"
                onClick={viewResult}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/15 px-3 text-xs font-semibold text-primary transition hover:border-primary/70 hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary xl:hidden"
              >
                {t("damageCalc.viewResult")}
                <ChevronDownIcon size={15} />
              </button>
              <button
                type="button"
                data-testid="damage-swap"
                onClick={swapSides}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3 text-xs font-semibold text-fg transition hover:border-primary/50 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <SwapIcon size={15} />
                {t("damageCalc.swap")}
              </button>
              <button
                type="button"
                data-testid="damage-reset"
                onClick={resetAll}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3 text-xs font-semibold text-fg transition hover:border-primary/50 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <RefreshIcon size={15} />
                {t("damageCalc.reset")}
              </button>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SideCard
              role="attacker"
              step="01"
              side={attacker}
              catalog={catalog}
              onSideChange={setAttacker}
              onSpeciesChange={changeAttackerSpecies}
            />
            <SideCard
              role="defender"
              step="02"
              side={defender}
              catalog={catalog}
              onSideChange={setDefender}
              onSpeciesChange={changeDefenderSpecies}
            />
          </div>

          <section
            data-testid="damage-field-card"
            className="rounded-3xl border border-border bg-surface-raised p-4 shadow-lg sm:p-5"
          >
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-xl border border-primary/35 bg-primary/15 px-2 font-display text-2xs font-bold tracking-wider text-primary">
                03
              </span>
              <h2 className="font-heading text-lg font-bold tracking-tight text-fg">
                {t("damageCalc.moveAndField")}
              </h2>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
              <label className="block">
                <span className="mb-1 block text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
                  {t("damageCalc.findMove")}
                </span>
                <input
                  data-testid="damage-move-search"
                  type="search"
                  value={moveQuery}
                  onChange={(event) => setMoveQuery(event.target.value)}
                  placeholder={t("damageCalc.moveSearchPlaceholder")}
                  className={INPUT_CLASS}
                />
              </label>
              <label className="block">
                <span className="mb-1 flex items-center justify-between gap-2 text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
                  <span>{t("damageCalc.move")}</span>
                  <span className="normal-case tracking-normal">
                    {t("damageCalc.moveCount", { count: attackerMoves.length })}
                  </span>
                </span>
                <select
                  data-testid="damage-move"
                  aria-label={t("damageCalc.move")}
                  value={moveName}
                  onChange={(event) => setMoveName(event.target.value)}
                  disabled={attackerMoves.length === 0}
                  className={INPUT_CLASS}
                >
                  {attackerMoves.length === 0 && <option value="">{t("damageCalc.noMoves")}</option>}
                  {visibleMoves.map((name) => (
                    <option key={name} value={name}>
                      {titleCase(name)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {moveProfile ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface-sunken/40 px-3 py-3">
                <TypeBadges types={[moveProfile.move_type]} />
                <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1 text-2xs font-semibold text-fg">
                  {moveClassName(moveProfile.damage_class)}
                </span>
                <span className="text-2xs font-medium text-fg-secondary">
                  {t("damageCalc.powerShort", { power: moveProfile.power ?? 0 })}
                </span>
                <span className="text-2xs font-medium text-fg-secondary">
                  {t("damageCalc.accuracyShort", { accuracy: moveProfile.accuracy ?? "—" })}
                </span>
                {moveQuery.trim() && (
                  <span className="ml-auto text-2xs text-muted">
                    {t("damageCalc.filteredMoves", { count: visibleMoves.length })}
                  </span>
                )}
              </div>
            ) : (
              <p className="mt-3 rounded-2xl border border-dashed border-border bg-surface-sunken/40 px-4 py-5 text-center text-sm text-muted">
                {t("damageCalc.noMoves")}
              </p>
            )}

            <div className="mt-5 grid gap-4 border-t border-border/70 pt-4 lg:grid-cols-2">
              <div>
                <p className="mb-2 text-2xs font-semibold uppercase tracking-[0.16em] text-fg-secondary">
                  {t("damageCalc.weather")}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label={t("damageCalc.weather")}>
                  {WEATHER_OPTIONS.map((option) => (
                    <ChoicePill
                      key={option}
                      testId={`damage-weather-${option}`}
                      active={weather === option}
                      label={t(`damageCalc.weatherOptions.${option}`)}
                      onClick={() => setWeather(option)}
                    />
                  ))}
                </div>
                <p className="mb-2 mt-4 text-2xs font-semibold uppercase tracking-[0.16em] text-fg-secondary">
                  {t("damageCalc.terrain")}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label={t("damageCalc.terrain")}>
                  {TERRAIN_OPTIONS.map((option) => (
                    <ChoicePill
                      key={option}
                      testId={`damage-terrain-${option}`}
                      active={terrain === option}
                      label={t(`damageCalc.terrainOptions.${option}`)}
                      onClick={() => setTerrain(option)}
                    />
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-2xs font-semibold uppercase tracking-[0.16em] text-fg-secondary">
                  {t("damageCalc.modifiers")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <ChoicePill
                    testId="damage-toggle-critical"
                    active={critical}
                    label={t("damageCalc.criticalToggle")}
                    onClick={() => setCritical((value) => !value)}
                  />
                  {SCREEN_OPTIONS.map((screen) => (
                    <ChoicePill
                      key={screen}
                      testId={`damage-toggle-${screen}`}
                      active={screens.includes(screen)}
                      label={
                        screen === "reflect"
                          ? t("damageCalc.screenReflect")
                          : screen === "light-screen"
                            ? t("damageCalc.screenLightScreen")
                            : t("damageCalc.screenAuroraVeil")
                      }
                      onClick={() => toggleScreen(screen)}
                    />
                  ))}
                  <ChoicePill
                    testId="damage-toggle-burn"
                    active={attackerStatus === "burn"}
                    label={t("damageCalc.burn")}
                    onClick={() =>
                      setAttackerStatus((status) => (status === "burn" ? "none" : "burn"))
                    }
                  />
                  <ChoicePill
                    testId="damage-toggle-low-hp"
                    active={attackerLowHp}
                    label={t("damageCalc.lowHp")}
                    onClick={() => setAttackerLowHp((value) => !value)}
                  />
                </div>
                <p className="mt-3 text-2xs leading-relaxed text-muted">
                  {t("damageCalc.modifiersHint")}
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="xl:col-span-4">
          {result ? (
            <ResultPanel
              result={result}
              attackerName={attackerName}
              defenderName={defenderName}
              weather={weather}
              terrain={terrain}
              critical={critical}
              screens={screens}
              attackerStatus={attackerStatus}
              attackerLowHp={attackerLowHp}
            />
          ) : (
            <aside className="rounded-3xl border border-border bg-surface-raised p-6 text-sm text-muted shadow-lg">
              {t("damageCalc.noMoves")}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

export function DamageCalcPage({ catalog }: { catalog: PokedexCatalog | null }) {
  const { t } = useTranslation();

  if (!catalog || !catalog.names || catalog.names.length === 0) {
    return (
      <div data-testid="damage-page-loading" className="mx-auto w-full max-w-[1320px]">
        <section className="rounded-3xl border border-border bg-surface-raised p-8 shadow-lg">
          <p className="font-display text-2xs font-semibold uppercase tracking-[0.18em] text-accent">
            {t("damageCalc.kicker")}
          </p>
          <h1 className="mt-3 font-heading text-3xl font-bold tracking-tight text-fg">
            {t("damageCalc.title")}
          </h1>
          <p className="mt-3 text-sm text-fg-secondary">{t("damageCalc.loading")}</p>
        </section>
      </div>
    );
  }

  return <DamageCalcLab catalog={catalog} />;
}

export default DamageCalcPage;
