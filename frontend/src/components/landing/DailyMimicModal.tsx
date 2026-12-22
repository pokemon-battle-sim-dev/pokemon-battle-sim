import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../../types";
import {
  MIMIC_MAX_GUESSES,
  buildMimicClues,
  loadDailyMimicState,
  pickDailyMimicSpecies,
  saveDailyMimicState,
  type DailyMimicState,
} from "../../utils/dailyMimic";
import { titleCase } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { CheckIcon, CloseIcon, SparklesIcon } from "../Icons";
import { Mascot } from "../Mascot";

export function DailyMimicModal({
  open,
  onClose,
  catalog,
  dayKey,
  onStateChange,
}: {
  open: boolean;
  onClose: () => void;
  catalog: PokedexCatalog | null;
  dayKey: string;
  onStateChange?: (state: DailyMimicState) => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;

  const [state, setState] = useState<DailyMimicState>(() => loadDailyMimicState(dayKey));
  const [query, setQuery] = useState("");

  const target = useMemo(
    () => (catalog ? pickDailyMimicSpecies(catalog, dayKey) : "ditto"),
    [catalog, dayKey]
  );
  const profile = catalog?.pokemon[target] ?? null;
  const clues = useMemo(
    () => (profile ? buildMimicClues(profile, target) : []),
    [profile, target]
  );

  const finished = state.solved || state.guesses.length >= MIMIC_MAX_GUESSES;
  const unlockedCount = finished
    ? MIMIC_MAX_GUESSES
    : Math.min(MIMIC_MAX_GUESSES, state.guesses.length + 1);

  const suggestions = useMemo(() => {
    if (!catalog || !query.trim() || finished) return [];
    const q = query.trim().toLowerCase();
    const used = new Set(state.guesses);
    return catalog.names
      .filter((name) => !used.has(name) && (name.includes(q) || titleCase(name).toLowerCase().includes(q)))
      .slice(0, 8);
  }, [catalog, query, state.guesses, finished]);

  if (!open) return null;

  const submitGuess = (species: string) => {
    if (finished || !catalog) return;
    const norm = species.trim().toLowerCase();
    if (!catalog.pokemon[norm] || state.guesses.includes(norm)) return;
    const solved = norm === target;
    const next: DailyMimicState = {
      dayKey,
      guesses: [...state.guesses, norm],
      solved,
    };
    setState(next);
    saveDailyMimicState(next);
    onStateChange?.(next);
    setQuery("");
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-mimic-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-border bg-surface-raised p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <Mascot size={42} mood={state.solved ? "celebrate" : "think"} />
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-primary-text">
                <SparklesIcon size={11} />
                {dayKey}
              </span>
              <h2 id="daily-mimic-modal-title" className="m-0 mt-1 font-heading text-xl font-semibold text-fg">
                {isZh ? "每日百变怪模仿谜题" : "Daily Mimic Puzzle"}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭" : "Close"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface text-fg-secondary transition hover:bg-surface-hover hover:text-fg"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <p className="mt-2 text-xs text-fg-secondary">
          {isZh
            ? `百变怪今天变身成了一只宝可梦！每次猜错会解锁下一条线索，共 ${MIMIC_MAX_GUESSES} 次机会。`
            : `Ditto transformed into a mystery Pokémon today! Each wrong guess unlocks the next clue (${MIMIC_MAX_GUESSES} tries).`}
        </p>

        {/* Clue Cards */}
        <div className="mt-4 grid gap-2">
          {clues.map((clue) => {
            const unlocked = clue.index < unlockedCount;
            return (
              <div
                key={clue.index}
                className={`rounded-2xl border px-3.5 py-2.5 text-sm transition ${
                  unlocked
                    ? "border-border bg-surface text-fg"
                    : "border-border/50 bg-surface/40 text-muted"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-fg-secondary">
                  <span>
                    #{clue.index + 1} · {isZh ? clue.labelZh : clue.labelEn}
                  </span>
                  {!unlocked && <span>{isZh ? "猜错后解锁" : "Locked"}</span>}
                </div>
                <div className="mt-0.5 font-medium">
                  {unlocked ? (isZh ? clue.valueZh : clue.valueEn) : "••••••••••••"}
                </div>
              </div>
            );
          })}
        </div>

        {/* Silhouette / Reveal */}
        <div className="mt-4 flex items-center gap-4 rounded-2xl border border-border bg-surface p-3.5">
          <img
            src={getPokemonImage(target, "thumb")}
            alt={finished ? titleCase(target) : "Mystery"}
            className="h-16 w-16 shrink-0 object-contain transition-all duration-300"
            style={finished ? undefined : { filter: "brightness(0) contrast(1.2)" }}
          />
          <div className="min-w-0 flex-1">
            {finished ? (
              <>
                <div className="flex items-center gap-1.5 font-heading text-base font-semibold text-fg">
                  {state.solved && <CheckIcon size={16} className="text-success" />}
                  <span>{titleCase(target)}</span>
                </div>
                <p className="m-0 mt-0.5 text-xs text-fg-secondary">
                  {state.solved
                    ? isZh
                      ? `太棒了！你用了 ${state.guesses.length} 次就识破了百变怪的变身！`
                      : `Nice! You saw through Ditto's disguise in ${state.guesses.length} guess${state.guesses.length === 1 ? "" : "es"}.`
                    : isZh
                      ? `次数用尽，今天百变怪模仿的是 ${titleCase(target)}。`
                      : `Out of tries — Ditto was mimicking ${titleCase(target)} today.`}
                </p>
              </>
            ) : (
              <>
                <div className="text-xs font-semibold text-fg">
                  {isZh
                    ? `剩余猜测次数：${MIMIC_MAX_GUESSES - state.guesses.length}`
                    : `${MIMIC_MAX_GUESSES - state.guesses.length} guesses remaining`}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {state.guesses.map((g) => (
                    <span
                      key={g}
                      className="rounded-full border border-danger/30 bg-danger/10 px-2 py-0.5 text-xs font-medium text-danger"
                    >
                      {titleCase(g)}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Input + Autocomplete */}
        {!finished && (
          <div className="mt-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && suggestions.length > 0) {
                    e.preventDefault();
                    submitGuess(suggestions[0]);
                  }
                }}
                placeholder={isZh ? "输入宝可梦英文名（如 garchomp）…" : "Type a Pokémon name…"}
                className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-fg outline-none focus:border-primary"
              />
              <button
                type="button"
                disabled={!suggestions.length && !catalog?.pokemon[query.trim().toLowerCase()]}
                onClick={() => submitGuess(catalog?.pokemon[query.trim().toLowerCase()] ? query : suggestions[0] ?? "")}
                className="shrink-0 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50"
              >
                {isZh ? "猜测" : "Guess"}
              </button>
            </div>
            {suggestions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggestions.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => submitGuess(name)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-fg transition hover:border-primary hover:bg-surface-hover"
                  >
                    <img src={getPokemonImage(name, "thumb")} alt="" className="h-4 w-4 object-contain" />
                    <span>{titleCase(name)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
