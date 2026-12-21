import {
  useDeferredValue,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { useTranslation } from "react-i18next";
import type { MoveProfile, PokedexCatalog, PokemonProfile } from "../types";
import { titleCase, typeColor, typeName } from "../utils/format";
import { TypeIcon } from "../components/TypeIcon";
import { BookIcon, ShieldIcon, SparklesIcon, SwordsIcon } from "../components/Icons";

const PAGE_SIZE = 40;

const BASE_TYPES: string[] = [
  "normal",
  "fire",
  "water",
  "electric",
  "grass",
  "ice",
  "fighting",
  "poison",
  "ground",
  "flying",
  "psychic",
  "bug",
  "rock",
  "ghost",
  "dragon",
  "dark",
  "steel",
  "fairy",
];
const BASE_TYPE_SET = new Set(BASE_TYPES);

export type LibraryTab = "moves" | "abilities" | "items";
export type MoveCategory = "physical" | "special" | "status";
export type AbilityCategory = "standard" | "hidden";
export type CategoryValue = "all" | MoveCategory | AbilityCategory;

export interface MoveRow {
  key: string;
  name: string;
  display: string;
  type: string;
  category: MoveCategory;
  power: number | null;
  accuracy: number | null;
  pp: number | null;
  effect: string;
}

export interface AbilityHolder {
  id: number;
  name: string;
  types: string[];
  standard: boolean;
  hidden: boolean;
}

export interface AbilityRow {
  key: string;
  display: string;
  holders: AbilityHolder[];
  standard: boolean;
  hidden: boolean;
}

const TAB_IDS: LibraryTab[] = ["moves", "abilities", "items"];

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
const TYPE_CHIP =
  `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${FOCUS_RING}`;
const SECONDARY_ACTION =
  `inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-fg transition-colors hover:border-border-strong hover:bg-surface-hover ${FOCUS_RING}`;
const ACTIVE_TYPE_STYLE: CSSProperties = {
  borderColor: "var(--type-accent)",
  backgroundColor:
    "color-mix(in srgb, var(--type-accent) 24%, var(--color-surface-raised))",
};
const MOVE_CLASS_TONE: Record<MoveCategory, string> = {
  physical: "border-danger/30 bg-danger/10 text-danger",
  special: "border-info/30 bg-info/10 text-info",
  status: "border-border-strong bg-surface-active text-fg-secondary",
};
const MOVE_CATEGORIES: MoveCategory[] = ["physical", "special", "status"];
const ABILITY_CATEGORIES: AbilityCategory[] = ["standard", "hidden"];

function asMoveCategory(value: unknown): MoveCategory {
  return MOVE_CATEGORIES.includes(value as MoveCategory)
    ? (value as MoveCategory)
    : "physical";
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function displayNumber(value: number | null): string {
  return value === null || value <= 0 ? "—" : String(value);
}

function cleanLabel(raw: string): string {
  return titleCase(raw.replace(/--/g, " ")).replace(/\s+/g, " ").trim();
}

function shorten(text: string, maxLength = 170): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

export function buildMoveRows(catalog: PokedexCatalog | null): MoveRow[] {
  if (!catalog) return [];
  return Object.entries(catalog.moves).map(([key, move]: [string, MoveProfile]) => {
    const rawName = move.name || key;
    return {
      key,
      name: rawName,
      display: cleanLabel(rawName),
      type: (move.move_type || "normal").toLowerCase(),
      category: asMoveCategory(move.damage_class),
      power: finiteOrNull(move.power),
      accuracy: finiteOrNull(move.accuracy),
      pp: finiteOrNull(move.pp),
      effect:
        (move.effect_entries ?? []).find(
          (entry) => typeof entry === "string" && entry.trim().length > 0
        ) ?? "",
    };
  }).sort((a, b) => a.display.localeCompare(b.display, "en"));
}

export function buildAbilityRows(catalog: PokedexCatalog | null): AbilityRow[] {
  if (!catalog) return [];
  const rows = new Map<string, AbilityRow>();
  const add = (profile: PokemonProfile, ability: string, hidden: boolean) => {
    if (!ability) return;
    let row = rows.get(ability);
    if (!row) {
      row = {
        key: ability,
        display: cleanLabel(ability),
        holders: [],
        standard: false,
        hidden: false,
      };
      rows.set(ability, row);
    }
    let holder = row.holders.find((entry) => entry.id === profile.id);
    if (!holder) {
      holder = {
        id: profile.id,
        name: profile.name,
        types: (profile.types ?? []).map((type) => type.toLowerCase()),
        standard: false,
        hidden: false,
      };
      row.holders.push(holder);
    }
    if (hidden) {
      holder.hidden = true;
      row.hidden = true;
    } else {
      holder.standard = true;
      row.standard = true;
    }
  };
  for (const profile of Object.values(catalog.pokemon)) {
    for (const ability of profile.abilities ?? []) add(profile, ability, false);
    for (const ability of profile.hidden_abilities ?? []) add(profile, ability, true);
  }
  const list = Array.from(rows.values());
  for (const row of list) {
    row.holders.sort((a, b) => a.name.localeCompare(b.name, "en"));
  }
  return list.sort((a, b) => a.display.localeCompare(b.display, "en"));
}

export function filterMoveRows(
  moves: MoveRow[],
  query: string,
  typeFilter: string | null,
  category: CategoryValue
): MoveRow[] {
  const normalized = query.trim().toLowerCase();
  return moves.filter((move) => {
    if (typeFilter && move.type !== typeFilter) return false;
    if (category !== "all" && move.category !== category) return false;
    if (!normalized) return true;
    return (
      move.display.toLowerCase().includes(normalized) ||
      move.name.toLowerCase().includes(normalized) ||
      move.effect.toLowerCase().includes(normalized)
    );
  });
}

export function filterAbilityRows(
  abilities: AbilityRow[],
  query: string,
  typeFilter: string | null,
  category: CategoryValue
): AbilityRow[] {
  const normalized = query.trim().toLowerCase();
  return abilities.filter((row) => {
    if (
      typeFilter &&
      !row.holders.some((holder) => holder.types.includes(typeFilter))
    ) {
      return false;
    }
    if (category === "standard" && !row.standard) return false;
    if (category === "hidden" && !row.hidden) return false;
    if (!normalized) return true;
    return (
      row.display.toLowerCase().includes(normalized) ||
      row.key.toLowerCase().includes(normalized) ||
      row.holders.some((holder) =>
        holder.name.toLowerCase().includes(normalized)
      )
    );
  });
}

function MovesTable({ moves }: { moves: MoveRow[] }) {
  const { t } = useTranslation();
  return (
    <div
      className="mt-4 hidden overflow-hidden rounded-2xl border border-border bg-surface md:block"
      data-testid="library-moves-table-wrap"
    >
      <table
        className="w-full border-collapse text-left text-sm"
        data-testid="library-moves-table"
      >
        <caption className="sr-only">{t("library.tabs.moves")}</caption>
        <colgroup>
          <col style={{ width: "40%" }} />
          <col style={{ width: "14%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "12%" }} />
        </colgroup>
        <thead>
          <tr className="border-b border-border bg-surface-raised">
            {[
              "moveEffect",
              "type",
              "category",
              "power",
              "accuracy",
              "pp",
            ].map((key, index) => (
              <th
                key={key}
                scope="col"
                className={`px-4 py-3 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-fg-secondary ${
                  index >= 3 ? "text-right" : ""
                }`}
              >
                {t(`library.table.${key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {moves.map((move) => (
            <tr
              key={move.key}
              className="border-b border-border align-top transition-colors last:border-b-0 hover:bg-surface-hover"
            >
              <td className="px-4 py-3.5">
                <div className="font-semibold text-fg">{move.display}</div>
                <p
                  className={`m-0 mt-1 text-xs leading-relaxed ${
                    move.effect ? "text-fg-secondary" : "italic text-muted"
                  }`}
                >
                  {move.effect
                    ? shorten(move.effect)
                    : t("library.table.noEffect")}
                </p>
              </td>
              <td className="px-4 py-3.5">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-fg">
                  <TypeIcon type={move.type} size={18} />
                  <span>{typeName(move.type)}</span>
                </span>
              </td>
              <td className="px-4 py-3.5">
                <span
                  className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${
                    MOVE_CLASS_TONE[move.category]
                  }`}
                >
                  {t(`library.moveCategories.${move.category}`)}
                </span>
              </td>
              <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums text-fg">
                {displayNumber(move.power)}
              </td>
              <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums text-fg">
                {displayNumber(move.accuracy)}
              </td>
              <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums text-fg">
                {displayNumber(move.pp)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MovesCards({ moves }: { moves: MoveRow[] }) {
  const { t } = useTranslation();
  return (
    <ul
      className="m-0 mt-4 grid list-none gap-3 p-0 md:hidden"
      data-testid="library-moves-cards"
    >
      {moves.map((move) => (
        <li
          key={move.key}
          className="rounded-2xl border border-border bg-surface p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="m-0 font-heading text-base leading-snug text-fg">
                {move.display}
              </h3>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised py-0.5 pl-1.5 pr-2.5 text-2xs font-semibold text-fg">
                  <TypeIcon type={move.type} size={16} />
                  {typeName(move.type)}
                </span>
                <span
                  className={`inline-flex rounded-full border px-2.5 py-0.5 text-2xs font-semibold ${
                    MOVE_CLASS_TONE[move.category]
                  }`}
                >
                  {t(`library.moveCategories.${move.category}`)}
                </span>
              </div>
            </div>
          </div>
          <dl className="m-0 mt-3 grid grid-cols-3 gap-2 rounded-xl border border-border bg-surface-raised px-2 py-2.5 text-center">
            {(
              [
                ["power", move.power],
                ["accuracy", move.accuracy],
                ["pp", move.pp],
              ] as const
            ).map(([key, value]) => (
              <div key={key}>
                <dt className="font-display text-2xs font-semibold uppercase tracking-[0.1em] text-fg-secondary">
                  {t(`library.table.${key}`)}
                </dt>
                <dd className="m-0 mt-0.5 font-mono text-sm font-semibold tabular-nums text-fg">
                  {displayNumber(value)}
                </dd>
              </div>
            ))}
          </dl>
          <p
            className={`m-0 mt-3 text-xs leading-relaxed ${
              move.effect ? "text-fg-secondary" : "italic text-muted"
            }`}
          >
            {move.effect
              ? shorten(move.effect, 140)
              : t("library.table.noEffect")}
          </p>
        </li>
      ))}
    </ul>
  );
}

function AbilityTags({ row }: { row: AbilityRow }) {
  const { t } = useTranslation();
  return (
    <>
      {row.standard && (
        <span className="inline-flex whitespace-nowrap rounded-full border border-primary/30 bg-primary-soft px-2.5 py-0.5 text-2xs font-semibold text-fg">
          {t("library.table.standard")}
        </span>
      )}
      {row.hidden && (
        <span className="inline-flex whitespace-nowrap rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-2xs font-semibold text-fg">
          {t("library.table.hidden")}
        </span>
      )}
    </>
  );
}

function AbilitiesTable({ abilities }: { abilities: AbilityRow[] }) {
  const { t } = useTranslation();
  return (
    <div
      className="mt-4 hidden overflow-hidden rounded-2xl border border-border bg-surface md:block"
      data-testid="library-abilities-table-wrap"
    >
      <table
        className="w-full border-collapse text-left text-sm"
        data-testid="library-abilities-table"
      >
        <caption className="sr-only">{t("library.tabs.abilities")}</caption>
        <colgroup>
          <col style={{ width: "30%" }} />
          <col style={{ width: "18%" }} />
          <col style={{ width: "13%" }} />
          <col style={{ width: "39%" }} />
        </colgroup>
        <thead>
          <tr className="border-b border-border bg-surface-raised">
            {["ability", "availability", "species", "holders"].map((key) => (
              <th
                key={key}
                scope="col"
                className="px-4 py-3 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-fg-secondary"
              >
                {t(`library.table.${key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {abilities.map((row) => {
            const names = row.holders.map((holder) => cleanLabel(holder.name));
            const extra = names.length - 4;
            return (
              <tr
                key={row.key}
                className="border-b border-border align-top transition-colors last:border-b-0 hover:bg-surface-hover"
              >
                <td className="px-4 py-3.5">
                  <div className="font-semibold text-fg">{row.display}</div>
                  <div className="mt-0.5 font-mono text-2xs text-muted">
                    {row.key}
                  </div>
                </td>
                <td className="px-4 py-3.5">
                  <div className="flex flex-wrap gap-1">
                    <AbilityTags row={row} />
                  </div>
                </td>
                <td className="px-4 py-3.5 font-mono text-xs font-semibold tabular-nums text-fg">
                  {row.holders.length}
                </td>
                <td className="px-4 py-3.5 text-xs leading-relaxed text-fg-secondary">
                  {names.slice(0, 4).join(", ")}
                  {extra > 0 ? ` +${extra}` : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AbilitiesCards({ abilities }: { abilities: AbilityRow[] }) {
  const { t } = useTranslation();
  return (
    <ul
      className="m-0 mt-4 grid list-none gap-3 p-0 md:hidden sm:grid-cols-2"
      data-testid="library-abilities-cards"
    >
      {abilities.map((row) => {
        const names = row.holders.map((holder) => cleanLabel(holder.name));
        const extra = names.length - 5;
        return (
          <li
            key={row.key}
            className="rounded-2xl border border-border bg-surface p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="m-0 font-heading text-base leading-snug text-fg">
                  {row.display}
                </h3>
                <div className="mt-0.5 font-mono text-2xs text-muted">
                  {row.key}
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-border bg-surface-raised px-2.5 py-1 font-display text-2xs font-semibold text-fg-secondary">
                {t("library.table.speciesCount", { count: row.holders.length })}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1">
              <AbilityTags row={row} />
            </div>
            <p className="m-0 mt-3 text-xs leading-relaxed text-fg-secondary">
              <span className="font-semibold text-fg">
                {t("library.table.holders")}:
              </span>{" "}
              {names.slice(0, 5).join(", ")}
              {extra > 0 ? ` +${extra}` : ""}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function LibraryPage({ catalog }: { catalog: PokedexCatalog | null }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<LibraryTab>("moves");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryValue>("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const deferredQuery = useDeferredValue(query);

  const moves = useMemo(() => buildMoveRows(catalog), [catalog]);
  const abilities = useMemo(() => buildAbilityRows(catalog), [catalog]);

  const typeOptions = useMemo(() => {
    const present = new Set<string>();
    for (const move of moves) present.add(move.type);
    for (const row of abilities) {
      for (const holder of row.holders) {
        for (const type of holder.types) present.add(type);
      }
    }
    const extras = Array.from(present)
      .filter((type) => !BASE_TYPE_SET.has(type))
      .sort((a, b) => a.localeCompare(b));
    return [...BASE_TYPES, ...extras];
  }, [moves, abilities]);

  const filteredMoves = useMemo(() => {
    return filterMoveRows(moves, deferredQuery, typeFilter, category);
  }, [moves, typeFilter, category, deferredQuery]);

  const filteredAbilities = useMemo(() => {
    return filterAbilityRows(abilities, deferredQuery, typeFilter, category);
  }, [abilities, typeFilter, category, deferredQuery]);

  const counts: Record<LibraryTab, number> | null = catalog
    ? { moves: moves.length, abilities: abilities.length, items: 0 }
    : null;

  const resultTotal =
    tab === "moves" ? filteredMoves.length : filteredAbilities.length;
  const shownCount = Math.min(visibleCount, resultTotal);
  const shownMoves = filteredMoves.slice(0, visibleCount);
  const shownAbilities = filteredAbilities.slice(0, visibleCount);
  const hasActiveFilters =
    query.trim().length > 0 || typeFilter !== null || category !== "all";
  const categoryOptions: CategoryValue[] =
    tab === "moves"
      ? ["all", ...MOVE_CATEGORIES]
      : ["all", ...ABILITY_CATEGORIES];

  const resetPaging = () => setVisibleCount(PAGE_SIZE);

  const selectTab = (next: LibraryTab) => {
    if (next === tab) return;
    setTab(next);
    setQuery("");
    setTypeFilter(null);
    setCategory("all");
    resetPaging();
  };

  const clearFilters = () => {
    setQuery("");
    setTypeFilter(null);
    setCategory("all");
    resetPaging();
  };

  const categoryLabel = (value: CategoryValue): string => {
    if (value === "all") return t("library.categoryAll");
    if (tab === "moves") {
      return t(`library.moveCategories.${value as MoveCategory}`);
    }
    return t(`library.abilityCategories.${value as AbilityCategory}`);
  };

  return (
    <div
      className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 pb-28 pt-4 sm:gap-6 sm:px-6 lg:px-8 lg:pt-6"
      data-testid="library-page"
    >
      <header className="relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-primary/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-accent/10 blur-3xl"
        />
        <div className="relative flex items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="m-0 font-display text-2xs font-semibold uppercase tracking-[0.18em] text-accent">
              {t("library.kicker")}
            </p>
            <h1 className="m-0 mt-3 font-heading text-3xl leading-tight text-fg sm:text-4xl">
              {t("library.title")}
            </h1>
            <p className="m-0 mt-3 max-w-2xl text-sm leading-relaxed text-fg-secondary sm:text-base">
              {t("library.subtitle")}
            </p>
          </div>
          <span
            aria-hidden="true"
            className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-surface text-primary shadow-sm sm:inline-flex"
          >
            <BookIcon size={26} />
          </span>
        </div>
        <div className="relative mt-5 flex flex-wrap gap-2">
          {TAB_IDS.map((item) => (
            <span
              key={item}
              data-testid={`library-count-${item}`}
              className="inline-flex items-center rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-fg-secondary"
            >
              {counts ? t(`library.counts.${item}`, { count: counts[item] }) : "…"}
            </span>
          ))}
        </div>
        <p
          className="relative m-0 mt-4 flex max-w-3xl items-start gap-2 text-xs leading-relaxed text-fg-secondary sm:text-sm"
          data-testid="library-catalog-note"
        >
          <span aria-hidden="true" className="mt-0.5 text-primary">
            ⓘ
          </span>
          <span>{t("library.catalogNote")}</span>
        </p>
      </header>

      <section className="rounded-3xl border border-border bg-surface-raised p-4 shadow-lg sm:p-6">
        <div
          role="tablist"
          aria-label={t("library.tabsLabel")}
          className="flex flex-wrap gap-1.5 rounded-2xl border border-border bg-surface p-1.5"
        >
          {TAB_IDS.map((item) => {
            const active = tab === item;
            return (
              <button
                key={item}
                id={`library-tab-${item}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="library-panel"
                data-testid={`library-tab-${item}`}
                onClick={() => selectTab(item)}
                className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${FOCUS_RING} ${
                  active
                    ? "border-primary bg-surface-raised text-fg shadow-sm"
                    : "border-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg"
                }`}
              >
                {item === "moves" ? (
                  <SwordsIcon size={16} />
                ) : item === "abilities" ? (
                  <SparklesIcon size={16} />
                ) : (
                  <ShieldIcon size={16} />
                )}
                <span>{t(`library.tabs.${item}`)}</span>
                <span
                  data-testid={`library-tab-count-${item}`}
                  className={`rounded-full px-2 py-0.5 font-mono text-2xs font-semibold tabular-nums ${
                    active
                      ? "bg-primary text-on-primary"
                      : "bg-surface-active text-fg-secondary"
                  }`}
                >
                  {counts ? counts[item] : "…"}
                </span>
              </button>
            );
          })}
        </div>

        <div id="library-panel" role="tabpanel" aria-labelledby={`library-tab-${tab}`}>
          {!catalog ? (
            <div
              className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center"
              role="status"
              aria-live="polite"
              data-testid="library-loading"
            >
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-surface-raised text-fg-secondary">
                <BookIcon size={24} className="animate-pulse" />
              </span>
              <h2 className="m-0 mt-4 font-heading text-xl text-fg">
                {t("library.loadingTitle")}
              </h2>
              <p className="m-0 mt-2 max-w-md text-sm leading-relaxed text-fg-secondary">
                {t("library.loadingBody")}
              </p>
              <div className="mt-5 flex w-full max-w-sm flex-col gap-2" aria-hidden="true">
                <span className="h-3 w-full animate-pulse rounded-full bg-surface-active" />
                <span className="h-3 w-4/5 animate-pulse rounded-full bg-surface-active" />
                <span className="h-3 w-3/5 animate-pulse rounded-full bg-surface-active" />
              </div>
            </div>
          ) : tab === "items" ? (
            <div
              className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center"
              data-testid="library-items-empty"
            >
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-surface-raised text-fg-secondary">
                <ShieldIcon size={24} />
              </span>
              <span className="mt-3 inline-flex rounded-full border border-border bg-surface-raised px-2.5 py-0.5 font-display text-2xs font-semibold uppercase tracking-[0.12em] text-fg-secondary">
                {t("library.itemsEmptyTag")}
              </span>
              <h2 className="m-0 mt-3 font-heading text-xl text-fg">
                {t("library.itemsEmptyTitle")}
              </h2>
              <p className="m-0 mt-2 max-w-lg text-sm leading-relaxed text-fg-secondary">
                {t("library.itemsEmptyBody")}
              </p>
            </div>
          ) : (
            <>
              <div className="mt-4 flex flex-col gap-4 sm:mt-5">
                <div>
                  <label
                    htmlFor="library-search"
                    className="mb-1.5 block font-display text-2xs font-semibold uppercase tracking-[0.14em] text-fg-secondary"
                  >
                    {t("library.searchLabel", { label: t(`library.tabs.${tab}`) })}
                  </label>
                  <div className="relative">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                    >
                      <circle cx="8.5" cy="8.5" r="5.5" />
                      <path d="m13 13 4 4" />
                    </svg>
                    <input
                      id="library-search"
                      type="text"
                      inputMode="search"
                      value={query}
                      onChange={(event) => {
                        setQuery(event.target.value);
                        resetPaging();
                      }}
                      placeholder={t("library.searchPlaceholder")}
                      className="w-full appearance-none rounded-xl border border-border bg-surface-raised py-2.5 pl-10 pr-10 text-sm text-fg outline-none transition-colors placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/25"
                      data-testid="library-search"
                    />
                    {query && (
                      <button
                        type="button"
                        data-testid="library-clear-search"
                        aria-label={t("library.clearSearch")}
                        onClick={() => {
                          setQuery("");
                          resetPaging();
                        }}
                        className={`absolute inset-y-0 right-2.5 my-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-hover hover:text-fg ${FOCUS_RING}`}
                      >
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                  </div>
                </div>

                <div role="group" aria-labelledby="library-type-label">
                  <span
                    id="library-type-label"
                    className="block font-display text-2xs font-semibold uppercase tracking-[0.14em] text-fg-secondary"
                  >
                    {t("library.typeFilterLabel")}
                  </span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-pressed={typeFilter === null}
                      data-testid="library-type-all"
                      onClick={() => {
                        setTypeFilter(null);
                        resetPaging();
                      }}
                      className={`${TYPE_CHIP} ${
                        typeFilter === null
                          ? "border-primary bg-primary-soft text-fg"
                          : "border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover hover:text-fg"
                      }`}
                    >
                      {t("library.allTypes")}
                    </button>
                    {typeOptions.map((type) => {
                      const active = typeFilter === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          aria-pressed={active}
                          data-testid={`library-type-${type}`}
                          onClick={() => {
                            setTypeFilter(active ? null : type);
                            resetPaging();
                          }}
                          style={
                            active
                              ? ({
                                  ...ACTIVE_TYPE_STYLE,
                                  "--type-accent": typeColor(type),
                                } as CSSProperties)
                              : ({
                                  "--type-accent": typeColor(type),
                                } as CSSProperties)
                          }
                          className={`${TYPE_CHIP} ${
                            active
                              ? "text-fg"
                              : "border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover hover:text-fg"
                          }`}
                        >
                          <TypeIcon type={type} size={16} />
                          <span>{typeName(type)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div role="group" aria-labelledby="library-category-label">
                  <span
                    id="library-category-label"
                    className="block font-display text-2xs font-semibold uppercase tracking-[0.14em] text-fg-secondary"
                  >
                    {t("library.categoryFilterLabel")}
                  </span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {categoryOptions.map((value) => {
                      const active = category === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          data-testid={`library-category-${value}`}
                          onClick={() => {
                            setCategory(value);
                            resetPaging();
                          }}
                          className={`inline-flex items-center rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${FOCUS_RING} ${
                            active
                              ? "border-primary bg-primary-soft text-fg"
                              : "border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover hover:text-fg"
                          }`}
                        >
                          {categoryLabel(value)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <p
                    className="m-0 text-xs font-medium text-fg-secondary"
                    data-testid="library-filter-count"
                  >
                    {t("library.showing", {
                      shown: shownCount,
                      total: resultTotal,
                    })}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      data-testid="library-clear-filters"
                      className={`${SECONDARY_ACTION} w-fit px-3 py-1.5 text-xs`}
                    >
                      {t("library.clearFilters")}
                    </button>
                  )}
                </div>
              </div>

              {resultTotal === 0 ? (
                <div
                  className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center"
                  data-testid="library-empty"
                >
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-surface-raised text-fg-secondary">
                    <BookIcon size={24} />
                  </span>
                  <h2 className="m-0 mt-3 font-heading text-xl text-fg">
                    {t("library.emptyTitle")}
                  </h2>
                  <p className="m-0 mt-2 max-w-md text-sm leading-relaxed text-fg-secondary">
                    {t("library.emptyBody")}
                  </p>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className={`${SECONDARY_ACTION} mt-4`}
                  >
                    {t("library.clearFilters")}
                  </button>
                </div>
              ) : (
                <>
                  {tab === "moves" ? (
                    <>
                      <MovesTable moves={shownMoves} />
                      <MovesCards moves={shownMoves} />
                    </>
                  ) : (
                    <>
                      <AbilitiesTable abilities={shownAbilities} />
                      <AbilitiesCards abilities={shownAbilities} />
                    </>
                  )}
                  <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="m-0 text-xs text-fg-secondary">
                      {t("library.showing", {
                        shown: shownCount,
                        total: resultTotal,
                      })}
                    </p>
                    {shownCount < resultTotal && (
                      <button
                        type="button"
                        onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                        data-testid="library-show-more"
                        className={SECONDARY_ACTION}
                      >
                        {t("library.showMore", {
                          count: Math.min(PAGE_SIZE, resultTotal - shownCount),
                        })}
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
