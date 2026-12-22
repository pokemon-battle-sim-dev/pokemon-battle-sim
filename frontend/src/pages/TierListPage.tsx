import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import { allPoolSpecies, loadPoolGroups } from "../data/pokemonPool";
import { typeName } from "../utils/format";
import { typeColor } from "../utils/typeColors";
import { getPokemonImage } from "../utils/pokemonAssets";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
  TrophyIcon,
} from "../components/Icons";
import {
  MAX_FREE_BOARD_SIZE,
  TIER_COLORS,
  TIER_IDS,
  addToFreePool,
  boardStorageKey,
  countRanked,
  decodeBoardPayload,
  emptyBoard,
  encodeBoardPayload,
  formatSpeciesName,
  freeBoardSize,
  getDailyDateKey,
  getDailyTheme,
  getThemeById,
  initialBoardForTheme,
  isKeyOnBoard,
  placeKey,
  posterFilename,
  rankedKeys,
  removeFromPool,
  resetBoard,
  sanitizeBoard,
  searchSpeciesKeys,
  themeSpecies,
  unrankKey,
  type DailyTheme,
  type TierBoard,
  type TierId,
  type TierMode,
} from "../components/tierList/tierListModel";
import {
  downloadPosterPng,
  renderTierListPoster,
  type PosterEntry,
  type TierListPosterData,
} from "../components/tierList/exportImage";

interface TierListPageProps {
  catalog: PokedexCatalog;
  /** Injectable clock so daily rotation and export names are deterministic in tests. */
  now?: Date;
}

const ERROR_NOTICES = new Set([
  "tierList.exportFailed",
  "tierList.shareFailed",
  "tierList.saveFailed",
]);

function DownloadIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3.5v11m0 0 4-4m-4 4-4-4M5 17.5v1.2A1.8 1.8 0 0 0 6.8 20.5h10.4a1.8 1.8 0 0 0 1.8-1.8v-1.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ShareIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="18" cy="5.5" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="6" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="18" cy="18.5" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="m8.2 10.8 7.6-4.1m-7.6 6.5 7.6 4.1"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function readStoredBoard(
  catalog: PokedexCatalog,
  mode: TierMode,
  dateKey: string,
  theme: DailyTheme | null
): TierBoard | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(
      boardStorageKey(mode, dateKey, theme?.id ?? null)
    );
    if (!raw) return null;
    return sanitizeBoard(JSON.parse(raw), catalog, mode, theme);
  } catch {
    return null;
  }
}

async function copyText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fall through to the selection-based fallback.
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.top = "0";
  helper.style.left = "0";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();
  const copied = document.execCommand("copy");
  helper.remove();
  if (!copied) throw new Error("Clipboard copy was rejected");
}

function MiniTypeDots({ types }: { types: readonly string[] }) {
  if (types.length === 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1" aria-hidden="true">
      {types.slice(0, 2).map((type) => (
        <span
          key={type}
          className="h-2 w-2 rounded-full ring-1 ring-white/15"
          style={{ backgroundColor: typeColor(type) }}
        />
      ))}
    </span>
  );
}

function SpeciesArtwork({
  speciesKey,
  className = "h-10 w-10",
}: {
  speciesKey: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [speciesKey]);

  if (failed) {
    return (
      <span
        aria-hidden="true"
        className={`${className} flex shrink-0 items-center justify-center rounded-xl bg-surface-active font-heading text-xs font-bold text-fg-secondary`}
      >
        {formatSpeciesName(speciesKey).slice(0, 2).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={getPokemonImage(speciesKey, "thumb")}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={`${className} shrink-0 object-contain`}
    />
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
  testId,
  title,
  primary = false,
  tone = "default",
  pressed,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
  title?: string;
  primary?: boolean;
  tone?: "default" | "danger";
  pressed?: boolean;
}) {
  const palette = primary
    ? "border-primary bg-primary text-on-primary shadow-[0_10px_26px_-12px_var(--color-primary)] hover:bg-primary-hover"
    : tone === "danger"
      ? "border-border bg-surface text-fg-secondary hover:border-danger/40 hover:bg-danger/10 hover:text-danger"
      : "border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover hover:text-fg";
  return (
    <button
      type="button"
      data-testid={testId}
      title={title}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised disabled:cursor-not-allowed disabled:opacity-50 ${palette}`}
    >
      {children}
    </button>
  );
}

export function TierListPage({ catalog, now = new Date() }: TierListPageProps) {
  const { t, i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const dateKey = getDailyDateKey(now);
  const dailyTheme = useMemo(() => getDailyTheme(now), [now]);

  const [poolTab, setPoolTab] = useState<"recommended" | "myPool">("recommended");
  const [poolGroups] = useState(() => loadPoolGroups());
  const [poolGroupId, setPoolGroupId] = useState<string>("all");
  const myPoolSpecies = useMemo(() => {
    const raw =
      poolGroupId === "all"
        ? allPoolSpecies(poolGroups)
        : poolGroups.find((g) => g.id === poolGroupId)?.species ?? [];
    return raw.filter((sp) => Boolean(catalog.pokemon[sp]));
  }, [poolGroups, poolGroupId, catalog.pokemon]);

  const [mode, setMode] = useState<TierMode>("daily");
  const [themeOverrideId, setThemeOverrideId] = useState<string | null>(null);
  const [board, setBoard] = useState<TierBoard>(() =>
    initialBoardForTheme(catalog, dailyTheme)
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragOverTier, setDragOverTier] = useState<TierId | null>(null);
  const [dragOverPool, setDragOverPool] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [noticeKey, setNoticeKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [exporting, setExporting] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [persistFailed, setPersistFailed] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const hydratedRef = useRef(false);
  const shareInputRef = useRef<HTMLInputElement>(null);

  const activeTheme = useMemo<DailyTheme | null>(() => {
    if (mode !== "daily") return null;
    return themeOverrideId
      ? getThemeById(themeOverrideId) ?? dailyTheme
      : dailyTheme;
  }, [mode, themeOverrideId, dailyTheme]);
  const activeThemeId = activeTheme?.id ?? null;

  const allSpeciesKeys = useMemo(
    () =>
      Object.keys(catalog.pokemon).sort((a, b) =>
        formatSpeciesName(a).localeCompare(formatSpeciesName(b))
      ),
    [catalog]
  );
  const rankedSet = useMemo(() => rankedKeys(board.rows), [board.rows]);
  const boardSet = useMemo(() => {
    const keys = new Set(rankedSet);
    for (const key of board.pool) keys.add(key);
    return keys;
  }, [rankedSet, board.pool]);
  const selectedOnBoard = Boolean(selectedKey && boardSet.has(selectedKey));
  const rankedCount = countRanked(board.rows);
  const totalCount =
    mode === "daily" && activeTheme
      ? themeSpecies(activeTheme, catalog).length
      : freeBoardSize(board);
  const freeCount = freeBoardSize(board);
  const isFreeBoardFull = freeCount >= MAX_FREE_BOARD_SIZE;
  const searchResults = useMemo(
    () =>
      mode === "free"
        ? searchSpeciesKeys(allSpeciesKeys, searchQuery, boardSet, 8)
        : [],
    [mode, allSpeciesKeys, searchQuery, boardSet]
  );
  const noticeIsError = noticeKey ? ERROR_NOTICES.has(noticeKey) : false;
  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  // Hydrate once: a shared snapshot wins over local storage, then the URL is
  // cleaned. The ref prevents React StrictMode's double effect from stripping
  // the query before the second pass reads it.
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    let shared = null;
    try {
      const params = new URLSearchParams(window.location.search);
      shared = decodeBoardPayload(params.get("tier"));
    } catch {
      shared = null;
    }

    if (shared) {
      const sharedMode = shared.mode;
      const sharedTheme =
        sharedMode === "daily"
          ? getThemeById(shared.themeId) ?? dailyTheme
          : null;
      const themeForValidation = sharedTheme ?? dailyTheme;
      const sanitized =
        sanitizeBoard(shared, catalog, sharedMode, sharedTheme) ??
        (sharedMode === "daily"
          ? initialBoardForTheme(catalog, themeForValidation)
          : emptyBoard());
      setMode(sharedMode);
      setThemeOverrideId(
        sharedMode === "daily" && themeForValidation.id !== dailyTheme.id
          ? themeForValidation.id
          : null
      );
      setBoard(sanitized);
      setNoticeKey("tierList.importedNotice");
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("tier");
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`
        );
      } catch {
        // History can be unavailable in embedded previews; the board still loaded.
      }
    } else {
      const stored = readStoredBoard(catalog, "daily", dateKey, dailyTheme);
      setBoard(stored ?? initialBoardForTheme(catalog, dailyTheme));
    }
    setHydrated(true);
  }, [catalog, dailyTheme, dateKey]);

  // Persist the active board (daily per theme/date, free under one key).
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        boardStorageKey(mode, dateKey, activeThemeId),
        JSON.stringify(board)
      );
      if (persistFailed) setPersistFailed(false);
    } catch {
      if (!persistFailed) setPersistFailed(true);
    }
  }, [board, mode, dateKey, activeThemeId, hydrated, persistFailed]);

  // Escape closes the share dialog and focus lands on the copyable URL.
  useEffect(() => {
    if (!shareOpen) return;
    const input = shareInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShareOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shareOpen]);

  function switchMode(nextMode: TierMode) {
    if (nextMode === mode || !hydrated) return;
    let nextTheme: DailyTheme | null = null;
    if (nextMode === "daily") {
      nextTheme = themeOverrideId
        ? getThemeById(themeOverrideId) ?? dailyTheme
        : dailyTheme;
    }
    const stored =
      nextMode === "daily"
        ? readStoredBoard(catalog, "daily", dateKey, nextTheme)
        : readStoredBoard(catalog, "free", dateKey, null);
    setMode(nextMode);
    setThemeOverrideId(
      nextMode === "daily" && nextTheme && nextTheme.id !== dailyTheme.id
        ? nextTheme.id
        : null
    );
    setBoard(
      stored ??
        (nextMode === "daily" && nextTheme
          ? initialBoardForTheme(catalog, nextTheme)
          : emptyBoard())
    );
    setSelectedKey(null);
    setSearchQuery("");
    setNoticeKey(null);
    setAnnouncement("");
    setDragOverTier(null);
    setDragOverPool(false);
  }

  function toggleSelect(key: string) {
    if (!isKeyOnBoard(board, key)) return;
    setSelectedKey((current) => (current === key ? null : key));
  }

  function handlePlaceSelected(tier: TierId) {
    if (!selectedKey || !isKeyOnBoard(board, selectedKey)) return;
    const name = formatSpeciesName(selectedKey);
    setBoard(placeKey(board, selectedKey, tier));
    setDragOverTier(null);
    setAnnouncement(
      t("tierList.ariaLiveRanked", {
        name,
        tier: t(`tierList.tierNames.${tier}`),
      })
    );
  }

  function handleUnrank(key: string) {
    if (!rankedSet.has(key)) return;
    setBoard(unrankKey(board, key));
    setAnnouncement(
      t("tierList.ariaLiveUnranked", { name: formatSpeciesName(key) })
    );
  }

  function handleRemoveFromPool(key: string) {
    if (!board.pool.includes(key)) return;
    setBoard(removeFromPool(board, key));
    if (selectedKey === key) setSelectedKey(null);
    setAnnouncement(
      t("tierList.ariaLiveRemoved", { name: formatSpeciesName(key) })
    );
  }

  function handleAddSpecies(key: string) {
    if (mode !== "free" || isKeyOnBoard(board, key)) return;
    const next = addToFreePool(board, key);
    if (next === board) return;
    setBoard(next);
    setAnnouncement(
      t("tierList.ariaLiveAdded", { name: formatSpeciesName(key) })
    );
  }

  function handleReset() {
    if (freeBoardSize(board) === 0) return;
    setBoard(resetBoard(board));
    setSelectedKey(null);
    setDragOverTier(null);
    setDragOverPool(false);
    setNoticeKey("tierList.boardReset");
    setAnnouncement("");
  }

  function handleCardDragStart(
    event: ReactDragEvent<HTMLDivElement>,
    key: string
  ) {
    if (!isKeyOnBoard(board, key)) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", key);
    setDraggingKey(key);
    setSelectedKey(key);
  }

  function handleDragEnd() {
    setDraggingKey(null);
    setDragOverTier(null);
    setDragOverPool(false);
  }

  function handleTierDragOver(
    event: ReactDragEvent<HTMLElement>,
    tier: TierId
  ) {
    const hasPayload =
      Boolean(draggingKey) ||
      Array.from(event.dataTransfer.types).includes("text/plain");
    if (!hasPayload) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverTier !== tier) setDragOverTier(tier);
    if (dragOverPool) setDragOverPool(false);
  }

  function handleTierDrop(event: ReactDragEvent<HTMLElement>, tier: TierId) {
    event.preventDefault();
    const key = event.dataTransfer.getData("text/plain") || draggingKey;
    setDragOverTier(null);
    setDraggingKey(null);
    if (!key || !isKeyOnBoard(board, key)) return;
    setBoard(placeKey(board, key, tier));
    setSelectedKey(key);
    setAnnouncement(
      t("tierList.ariaLiveRanked", {
        name: formatSpeciesName(key),
        tier: t(`tierList.tierNames.${tier}`),
      })
    );
  }

  function handleTierDragLeave(
    event: ReactDragEvent<HTMLElement>,
    tier: TierId
  ) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragOverTier((current) => (current === tier ? null : current));
  }

  function handlePoolDragOver(event: ReactDragEvent<HTMLElement>) {
    if (!draggingKey) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (!dragOverPool) setDragOverPool(true);
    if (dragOverTier) setDragOverTier(null);
  }

  function handlePoolDrop(event: ReactDragEvent<HTMLElement>) {
    event.preventDefault();
    const key = event.dataTransfer.getData("text/plain") || draggingKey;
    setDragOverPool(false);
    setDraggingKey(null);
    if (!key || !rankedSet.has(key)) return;
    setBoard(unrankKey(board, key));
    setAnnouncement(
      t("tierList.ariaLiveUnranked", { name: formatSpeciesName(key) })
    );
  }

  function handlePoolDragLeave(event: ReactDragEvent<HTMLElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragOverPool(false);
  }

  function buildShareLink(): string {
    const encoded = encodeBoardPayload({
      mode,
      themeId: mode === "daily" ? activeTheme?.id : undefined,
      board,
    });
    const url = new URL(window.location.href);
    url.searchParams.set("tier", encoded);
    url.hash = "#/ref/tierlist";
    return url.toString();
  }

  function handleShare() {
    const link = buildShareLink();
    setShareUrl(link);
    setShareCopied(false);
    setShareOpen(true);
    void copyText(link)
      .then(() => {
        setShareCopied(true);
        setNoticeKey("tierList.shareCopied");
      })
      .catch(() => {
        setShareCopied(false);
      });
  }

  async function handleCopyShareLink() {
    if (!shareUrl) return;
    try {
      await copyText(shareUrl);
      setShareCopied(true);
      setNoticeKey("tierList.shareCopied");
    } catch {
      setShareCopied(false);
      setNoticeKey("tierList.shareFailed");
    }
  }

  async function handleNativeShare() {
    if (!shareUrl || !canNativeShare) return;
    try {
      await navigator.share({
        title: t("tierList.title"),
        text: t("tierList.subtitle"),
        url: shareUrl,
      });
      setShareOpen(false);
      setNoticeKey("tierList.shareShared");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setNoticeKey("tierList.shareFailed");
      }
    }
  }

  function buildPosterData(): TierListPosterData {
    const themeName = activeTheme
      ? t(`tierList.themeNames.${activeTheme.id}`)
      : "";
    const rows = Object.fromEntries(
      TIER_IDS.map((tier) => [
        tier,
        board.rows[tier].flatMap<PosterEntry>((key) => {
          const profile = catalog.pokemon[key];
          if (!profile) return [];
          return [
            {
              key,
              name: formatSpeciesName(key),
              types: profile.types,
            },
          ];
        }),
      ])
    ) as Record<TierId, PosterEntry[]>;

    return {
      title:
        mode === "daily"
          ? `${t("tierList.dailyLabel")} — ${themeName}`
          : t("tierList.freeTitle"),
      subtitle:
        mode === "daily" && activeTheme
          ? t(`tierList.themeHints.${activeTheme.id}`)
          : t("tierList.freeHint"),
      meta: t("tierList.posterMeta", {
        mode:
          mode === "daily"
            ? t("tierList.posterModeDaily")
            : t("tierList.posterModeFree"),
        date: dateKey,
        count: rankedCount,
      }),
      footer: t("tierList.posterFooter"),
      emptyLabel: t("tierList.posterEmpty"),
      rows,
    };
  }

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    setNoticeKey(null);
    try {
      // Yield one frame so the button's busy state paints before canvas work.
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      });
      const canvas = renderTierListPoster(buildPosterData());
      await downloadPosterPng(
        canvas,
        posterFilename(mode, dateKey, activeThemeId)
      );
      setNoticeKey("tierList.exported");
    } catch {
      setNoticeKey("tierList.exportFailed");
    } finally {
      setExporting(false);
    }
  }

  function renderSpeciesCard(
    key: string,
    locationTier: TierId | null
  ): ReactNode {
    const profile = catalog.pokemon[key];
    if (!profile) return null;
    const displayName = formatSpeciesName(key);
    const selected = selectedKey === key;
    const typeLabels = profile.types.map((type) => typeName(type)).join(" · ");

    return (
      <div
        key={`${locationTier ?? "pool"}-${key}`}
        data-testid={`tier-card-${key}`}
        data-key={key}
        draggable
        onDragStart={(event) => handleCardDragStart(event, key)}
        onDragEnd={handleDragEnd}
        className={`flex max-w-full items-center gap-1 rounded-2xl border p-1.5 transition ${
          selected
            ? "border-primary bg-primary/12 shadow-[0_0_0_2px_color-mix(in_srgb,var(--color-primary)_38%,transparent)]"
            : "border-border bg-surface hover:border-border-strong hover:bg-surface-hover"
        } ${draggingKey === key ? "opacity-50" : ""}`}
      >
        <button
          type="button"
          data-testid={`tier-card-select-${key}`}
          aria-pressed={selected}
          aria-label={`${displayName}${typeLabels ? `, ${typeLabels}` : ""}`}
          onClick={() => toggleSelect(key)}
          className="flex min-w-0 flex-1 cursor-grab items-center gap-2 rounded-xl px-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-sunken/70">
            <SpeciesArtwork speciesKey={key} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-fg">
              {displayName}
            </span>
            <span className="mt-1 flex items-center gap-1.5">
              <MiniTypeDots types={profile.types} />
              <span className="sr-only">{typeLabels}</span>
            </span>
          </span>
        </button>
        {locationTier ? (
          <button
            type="button"
            data-testid={`tier-unrank-${key}`}
            aria-label={`${t("tierList.unrank")} ${displayName}`}
            title={t("tierList.unrank")}
            onClick={(event) => {
              event.stopPropagation();
              handleUnrank(key);
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent p-0 text-muted transition hover:bg-surface-active hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <CloseIcon size={14} />
          </button>
        ) : mode === "free" ? (
          <button
            type="button"
            data-testid={`tier-remove-${key}`}
            aria-label={t("tierList.removeFromBoard", { name: displayName })}
            title={t("tierList.remove")}
            onClick={(event) => {
              event.stopPropagation();
              handleRemoveFromPool(key);
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent p-0 text-muted transition hover:bg-danger/15 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <CloseIcon size={14} />
          </button>
        ) : null}
      </div>
    );
  }

  const themeName = activeTheme
    ? t(`tierList.themeNames.${activeTheme.id}`)
    : "";
  const themeHint = activeTheme
    ? t(`tierList.themeHints.${activeTheme.id}`)
    : "";
  const progressPercent =
    totalCount > 0 ? Math.round((rankedCount / totalCount) * 100) : 0;
  const dailyPoolCount =
    mode === "daily" && activeTheme
      ? themeSpecies(activeTheme, catalog).length
      : 0;

  return (
    <div
      data-testid="tier-list-page"
      className={`mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 pt-4 sm:gap-6 sm:px-6 lg:px-8 lg:pt-6 ${
        selectedOnBoard
          ? "pb-80 lg:pb-16"
          : mode === "free"
            ? "pb-36 lg:pb-16"
            : "pb-28 lg:pb-16"
      }`}
    >
      {/* Hero: page identity, mode switch, and today's theme / free-build summary. */}
      <section
        data-testid="tier-hero"
        className="relative isolate overflow-hidden rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-8 lg:p-10"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-primary/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-1/3 h-56 w-56 rounded-full bg-accent/10 blur-3xl"
        />
        <div className="relative z-10 flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 max-w-2xl">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-surface text-primary shadow-sm">
                <TrophyIcon size={18} />
              </span>
              <p className="font-display text-2xs font-semibold uppercase tracking-[0.18em] text-accent">
                {t("tierList.kicker")}
              </p>
            </div>
            <h1
              data-testid="tier-page-title"
              className="mt-4 max-w-xl font-heading text-3xl font-bold leading-tight tracking-tight text-fg sm:text-4xl lg:text-[2.7rem]"
            >
              {t("tierList.title")}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fg-secondary sm:text-base">
              {t("tierList.subtitle")}
            </p>

            <div
              role="group"
              aria-label={t("tierList.modeLabel")}
              className="mt-5 flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                data-testid="tier-mode-daily"
                aria-pressed={mode === "daily"}
                onClick={() => switchMode("daily")}
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${
                  mode === "daily"
                    ? "border-primary bg-primary text-on-primary shadow-[0_10px_24px_-12px_var(--color-primary)]"
                    : "border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover hover:text-fg"
                }`}
              >
                <TrophyIcon size={16} />
                {t("tierList.dailyLabel")}
              </button>
              <button
                type="button"
                data-testid="tier-mode-free"
                aria-pressed={mode === "free"}
                onClick={() => switchMode("free")}
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${
                  mode === "free"
                    ? "border-primary bg-primary text-on-primary shadow-[0_10px_24px_-12px_var(--color-primary)]"
                    : "border-border bg-surface text-fg-secondary hover:border-border-strong hover:bg-surface-hover hover:text-fg"
                }`}
              >
                <SparklesIcon size={16} />
                {t("tierList.freeLabel")}
              </button>
            </div>

            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
              <span className="inline-flex items-start gap-1.5">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                />
                {t("tierList.dragHint")}
              </span>
              <span className="hidden items-start gap-1.5 sm:inline-flex">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                />
                {t("tierList.controlsHint")}
              </span>
            </div>
          </div>

          <aside className="w-full shrink-0 rounded-2xl border border-border bg-surface/70 p-4 backdrop-blur-sm sm:p-5 xl:w-[270px]">
            {mode === "daily" && activeTheme ? (
              <>
                <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                  <TrophyIcon size={14} />
                  {t("tierList.todayTheme")}
                </div>
                <p
                  data-testid="tier-theme-name"
                  className="mt-2 font-heading text-xl font-semibold text-fg"
                >
                  {themeName}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-fg-secondary">
                  {themeHint}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span
                    data-testid="tier-pool-total"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-2.5 py-1 text-2xs font-semibold text-fg"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                    {t("tierList.dailyPoolCount", { count: dailyPoolCount })}
                  </span>
                  <span className="text-2xs text-muted">
                    {t("tierList.dailyHint")}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                  <SparklesIcon size={14} />
                  {t("tierList.freeTitle")}
                </div>
                <p className="mt-2 font-heading text-xl font-semibold text-fg">
                  {t("tierList.freeHint")}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span
                    data-testid="tier-free-count"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-2.5 py-1 text-2xs font-semibold text-fg"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                    {freeCount} / {MAX_FREE_BOARD_SIZE}
                  </span>
                  <span className="text-2xs text-muted">
                    {t("tierList.rankedCount", { count: rankedCount })}
                  </span>
                </div>
              </>
            )}
          </aside>
        </div>
      </section>

      {/* Free-build catalog picker: only rendered in free mode. */}
      {mode === "free" && (
        <section
          data-testid="tier-picker"
          className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6"
        >
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                {t("tierList.freeTitle")}
              </p>
              <h2 className="mt-1 font-heading text-xl font-semibold text-fg sm:text-2xl">
                {t("tierList.freeHint")}
              </h2>
            </div>
            <span
              data-testid="tier-free-count-inline"
              className="inline-flex w-fit items-center rounded-full border border-border bg-surface px-2.5 py-1 text-2xs font-semibold text-fg-secondary"
            >
              {freeCount} / {MAX_FREE_BOARD_SIZE}
            </span>
          </div>
          <label
            htmlFor="tier-search"
            className="mt-4 block text-2xs font-semibold uppercase tracking-[0.16em] text-muted"
          >
            {t("tierList.searchLabel")}
          </label>
          <div className="relative mt-2">
            <SearchIcon
              size={18}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              id="tier-search"
              data-testid="tier-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t("tierList.searchPlaceholder")}
              autoComplete="off"
              spellCheck={false}
              className="h-12 w-full rounded-2xl border border-border bg-surface pl-11 pr-4 text-sm text-fg outline-none transition placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/25"
            />
          </div>
          {isFreeBoardFull && (
            <p className="mt-2 text-xs text-fg-secondary">
              {t("tierList.pickLimit")}
            </p>
          )}
          {searchQuery.trim() !== "" && (
            <div
              data-testid="tier-search-results"
              className="mt-3 flex flex-col gap-2"
            >
              {searchResults.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-border px-3.5 py-3 text-sm text-muted">
                  {t("tierList.searchEmpty")}
                </p>
              ) : (
                searchResults.map((key) => {
                  const profile = catalog.pokemon[key];
                  if (!profile) return null;
                  const name = formatSpeciesName(key);
                  const labels = profile.types
                    .map((type) => typeName(type))
                    .join(" · ");
                  return (
                    <button
                      key={key}
                      type="button"
                      data-testid={`tier-add-${key}`}
                      disabled={isFreeBoardFull}
                      aria-label={t("tierList.addToBoard", { name })}
                      onClick={() => handleAddSpecies(key)}
                      className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-border bg-surface px-3 py-2 text-left transition hover:border-primary/50 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <SpeciesArtwork speciesKey={key} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-fg">
                          {name}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-2xs text-muted">
                          <MiniTypeDots types={profile.types} />
                          <span className="truncate">{labels}</span>
                        </span>
                      </span>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                        <PlusIcon size={16} />
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </section>
      )}

      {/* Board: title, actions, progress, notice, five tier rows. */}
      <section
        data-testid="tier-board-panel"
        className="rounded-3xl border border-border bg-surface-raised p-4 shadow-lg sm:p-6 lg:p-7"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
              {mode === "daily" ? t("tierList.dailyLabel") : t("tierList.freeLabel")}
            </p>
            <h2 className="mt-1 font-heading text-2xl font-semibold text-fg sm:text-3xl">
              {t("tierList.boardTitle")}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              testId="tier-export"
              primary
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              <DownloadIcon size={16} />
              {exporting ? t("tierList.exporting") : t("tierList.exportPng")}
            </ActionButton>
            <ActionButton testId="tier-share" onClick={handleShare}>
              <ShareIcon size={16} />
              {t("tierList.share")}
            </ActionButton>
            <ActionButton
              testId="tier-reset"
              tone="danger"
              disabled={rankedCount === 0}
              onClick={handleReset}
            >
              <RefreshIcon size={15} />
              {t("tierList.clearAll")}
            </ActionButton>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p
            data-testid="tier-board-progress"
            className="text-xs font-semibold text-fg-secondary"
          >
            {t("tierList.boardProgress", {
              ranked: rankedCount,
              total: totalCount,
            })}
          </p>
          {mode === "free" && (
            <p className="text-2xs text-muted">
              {t("tierList.sectionPoolFree")} · {freeCount} / {MAX_FREE_BOARD_SIZE}
            </p>
          )}
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-active">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {noticeKey && (
          <div
            role="status"
            data-testid="tier-notice"
            className={`mt-4 flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-sm ${
              noticeIsError
                ? "border-rose-500/35 bg-rose-500/10 text-fg"
                : "border-accent/30 bg-accent/10 text-fg"
            }`}
          >
            {noticeIsError ? (
              <AlertIcon size={17} className="mt-0.5 shrink-0 text-rose-500" />
            ) : (
              <CheckIcon size={17} className="mt-0.5 shrink-0 text-accent" />
            )}
            <span className="min-w-0">{t(noticeKey)}</span>
          </div>
        )}
        {persistFailed && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-3 text-sm text-fg"
          >
            <AlertIcon size={17} className="mt-0.5 shrink-0 text-rose-500" />
            <span>{t("tierList.saveFailed")}</span>
          </div>
        )}

        {rankedCount === 0 && (
          <div className="mt-5 rounded-2xl border border-dashed border-border bg-surface/50 px-4 py-4">
            <p className="font-heading text-base font-semibold text-fg">
              {t("tierList.emptyBoardTitle")}
            </p>
            <p className="mt-1 text-sm text-fg-secondary">
              {mode === "daily"
                ? t("tierList.emptyBoardHintDaily")
                : t("tierList.emptyBoardHintFree")}
            </p>
          </div>
        )}

        <div
          data-testid="tier-rows"
          role="list"
          aria-label={t("tierList.tierRailLabel")}
          className="mt-5 flex flex-col gap-2.5"
        >
          {TIER_IDS.map((tier) => {
            const rowKeys = board.rows[tier];
            const isOver = dragOverTier === tier;
            return (
              <section
                key={tier}
                role="listitem"
                data-testid={`tier-row-${tier}`}
                data-tier={tier}
                onDragOver={(event) => handleTierDragOver(event, tier)}
                onDragLeave={(event) => handleTierDragLeave(event, tier)}
                onDrop={(event) => handleTierDrop(event, tier)}
                className={`flex overflow-hidden rounded-2xl border bg-surface transition ${
                  isOver
                    ? "border-primary shadow-[0_0_0_2px_color-mix(in_srgb,var(--color-primary)_35%,transparent)]"
                    : "border-border"
                }`}
              >
                <div
                  className="flex w-11 shrink-0 flex-col items-center justify-center gap-1 py-3 text-white sm:w-20 md:w-28"
                  style={{ backgroundColor: TIER_COLORS[tier] }}
                >
                  <span
                    aria-hidden="true"
                    className="font-heading text-2xl font-extrabold leading-none sm:text-3xl"
                  >
                    {tier}
                  </span>
                  <span className="hidden text-[10px] font-semibold leading-tight opacity-90 sm:block">
                    {t(`tierList.tierNames.${tier}`)}
                  </span>
                  <span className="hidden text-center text-[10px] font-medium leading-tight opacity-85 md:block">
                    {t(`tierList.tierSub.${tier}`)}
                  </span>
                </div>

                <div className="min-w-0 flex-1 p-2.5 sm:p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                    <p className="text-2xs font-semibold uppercase tracking-[0.14em] text-muted">
                      {t(`tierList.tierNames.${tier}`)}
                      <span className="ml-1.5 text-fg-secondary">
                        {rowKeys.length}
                      </span>
                    </p>
                    {selectedOnBoard && (
                      <button
                        type="button"
                        data-testid={`tier-place-${tier}`}
                        aria-label={t("tierList.placeIn", {
                          tier: t(`tierList.tierNames.${tier}`),
                        })}
                        onClick={() => handlePlaceSelected(tier)}
                        className="inline-flex min-h-7 items-center justify-center rounded-full bg-primary px-3 py-1 text-2xs font-semibold text-on-primary shadow-[0_8px_18px_-10px_var(--color-primary)] transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                      >
                        <span className="hidden sm:inline">
                          {t("tierList.placeIn", {
                            tier: t(`tierList.tierNames.${tier}`),
                          })}
                        </span>
                        <span className="sm:hidden">
                          {t("tierList.placeIn", { tier })}
                        </span>
                      </button>
                    )}
                  </div>

                  {rowKeys.length === 0 ? (
                    <div
                      data-testid={`tier-empty-${tier}`}
                      className={`flex min-h-[52px] items-center justify-center rounded-xl border border-dashed px-3 py-2 text-center text-xs transition ${
                        isOver
                          ? "border-primary bg-primary/10 text-fg"
                          : "border-border text-muted"
                      }`}
                    >
                      {selectedOnBoard
                        ? t("tierList.placeIn", {
                            tier: t(`tierList.tierNames.${tier}`),
                          })
                        : t("tierList.emptyRow")}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {rowKeys.map((key) => renderSpeciesCard(key, tier))}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </section>

      {/* Unranked pool: fixed daily theme pool or the free-build picks. Drop here to unrank. */}
      <section
        data-testid="tier-pool"
        onDragOver={handlePoolDragOver}
        onDragLeave={handlePoolDragLeave}
        onDrop={handlePoolDrop}
        className={`rounded-3xl border p-4 shadow-lg transition sm:p-5 ${
          dragOverPool
            ? "border-primary bg-primary/5 shadow-[0_0_0_2px_color-mix(in_srgb,var(--color-primary)_28%,transparent)]"
            : "border-border bg-surface-raised"
        }`}
      >
        {/* Browser-tab-style Pool Switcher: one tab active at a time */}
        <div
          role="tablist"
          aria-label={isZh ? "宝可梦池标签页" : "Pool source tabs"}
          className="mb-3 flex items-end gap-1 border-b border-border"
        >
          <button
            type="button"
            role="tab"
            aria-selected={poolTab === "recommended"}
            onClick={() => setPoolTab("recommended")}
            className={`rounded-t-xl border border-b-0 px-3.5 py-2 text-xs font-semibold transition-colors ${
              poolTab === "recommended"
                ? "border-border bg-surface text-fg shadow-sm"
                : "border-transparent bg-transparent text-fg-secondary hover:text-fg"
            }`}
          >
            {isZh ? "推荐池" : "Recommended Pool"} ({board.pool.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={poolTab === "myPool"}
            onClick={() => setPoolTab("myPool")}
            className={`rounded-t-xl border border-b-0 px-3.5 py-2 text-xs font-semibold transition-colors ${
              poolTab === "myPool"
                ? "border-border bg-surface text-fg shadow-sm"
                : "border-transparent bg-transparent text-fg-secondary hover:text-fg"
            }`}
          >
            {isZh ? "我的宝可梦池" : "My Pokémon Pool"} ({myPoolSpecies.length})
          </button>
        </div>

        {poolTab === "recommended" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                  {mode === "daily" ? t("tierList.pool") : t("tierList.sectionPoolFree")}
                </p>
                <h3 className="mt-0.5 truncate font-heading text-lg font-semibold text-fg">
                  {mode === "daily" && activeTheme
                    ? themeName
                    : t("tierList.unranked")}
                </h3>
              </div>
              <span
                data-testid="tier-pool-unranked-count"
                className="inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-1 text-2xs font-semibold text-fg-secondary"
              >
                {t("tierList.unranked")} · {board.pool.length}
              </span>
            </div>

            {board.pool.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-border px-4 py-4 text-sm text-muted">
                {rankedCount > 0
                  ? t("tierList.allRanked")
                  : mode === "free"
                    ? t("tierList.freePoolEmpty")
                    : t("tierList.emptyRow")}
              </p>
            ) : (
              <div
                data-testid="tier-pool-cards"
                className="mt-3 flex flex-wrap gap-2"
              >
                {board.pool.map((key) => renderSpeciesCard(key, null))}
              </div>
            )}
          </>
        ) : (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 font-heading text-base font-semibold text-fg">
                {isZh ? "我的宝可梦池" : "My Pokémon Pool"}
              </h3>
              <select
                aria-label={isZh ? "筛选宝可梦池分组" : "Filter pool group"}
                value={poolGroupId}
                onChange={(e) => setPoolGroupId(e.target.value)}
                className="rounded-xl border border-border bg-surface px-2.5 py-1 text-xs text-fg"
              >
                <option value="all">{isZh ? "全部分组" : "All Groups"}</option>
                {poolGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.species.length})
                  </option>
                ))}
              </select>
            </div>

            {myPoolSpecies.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-border px-4 py-4 text-sm text-muted">
                {isZh
                  ? "该分组暂无宝可梦，请前往侧边栏「宝可梦池」添加。"
                  : "No Pokémon in this group yet. Add species from the Pokémon Pool page."}
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {myPoolSpecies.map((key) => {
                  const onBoard = boardSet.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        if (!onBoard) {
                          setBoard((prev) => addToFreePool(prev, key));
                        }
                        setSelectedKey(key);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                        onBoard
                          ? "border-primary/40 bg-primary/10 text-fg"
                          : "border-border bg-surface text-fg hover:border-primary/50 hover:bg-surface-hover"
                      }`}
                    >
                      <SpeciesArtwork speciesKey={key} className="h-6 w-6" />
                      <span>{formatSpeciesName(key)}</span>
                      <span className="text-2xs text-primary-text">
                        {onBoard ? "✓" : "+"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Mobile selection tray: sits above the floating dock while a card is selected. */}
      {selectedOnBoard && selectedKey && (
        <div
          data-testid="tier-mobile-tray"
          className="fixed bottom-24 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 rounded-2xl border border-primary/50 bg-surface-raised/95 p-3 shadow-2xl backdrop-blur-xl lg:hidden"
        >
          <div className="flex items-center gap-2 pb-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface">
              <SpeciesArtwork speciesKey={selectedKey} className="h-8 w-8" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
                {t("tierList.selected")}
              </p>
              <p className="truncate text-sm font-semibold text-fg">
                {formatSpeciesName(selectedKey)}
              </p>
            </div>
            <button
              type="button"
              data-testid="tier-tray-close"
              aria-label={t("tierList.close")}
              onClick={() => setSelectedKey(null)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent p-0 text-muted transition hover:bg-surface-active hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <CloseIcon size={16} />
            </button>
          </div>
          <div
            role="group"
            aria-label={t("tierList.tierRailLabel")}
            className="grid grid-cols-5 gap-1.5"
          >
            {TIER_IDS.map((tier) => (
              <button
                key={tier}
                type="button"
                data-testid={`tier-tray-${tier}`}
                aria-label={t("tierList.placeIn", {
                  tier: t(`tierList.tierNames.${tier}`),
                })}
                onClick={() => handlePlaceSelected(tier)}
                className="flex h-9 items-center justify-center rounded-xl border text-sm font-bold text-white transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
                style={{ backgroundColor: TIER_COLORS[tier], borderColor: TIER_COLORS[tier] }}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Share dialog: copyable reproducible URL; native share only where supported. */}
      {shareOpen && shareUrl && (
        <div
          data-testid="tier-share-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tier-share-title"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("tierList.close")}
            onClick={() => setShareOpen(false)}
            className="absolute inset-0 cursor-default bg-black/65 backdrop-blur-sm"
          />
          <div className="relative w-full max-w-lg rounded-3xl border border-border bg-surface-raised p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                  {t("tierList.share")}
                </p>
                <h2
                  id="tier-share-title"
                  className="mt-1 font-heading text-xl font-semibold text-fg sm:text-2xl"
                >
                  {t("tierList.modalTitle")}
                </h2>
              </div>
              <button
                type="button"
                data-testid="tier-share-close"
                aria-label={t("tierList.close")}
                onClick={() => setShareOpen(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface p-0 text-fg-secondary transition hover:border-border-strong hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <CloseIcon size={17} />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-fg-secondary">
              {t("tierList.shareDialogHint")}
            </p>
            <label
              htmlFor="tier-share-link"
              className="mt-4 block text-2xs font-semibold uppercase tracking-[0.16em] text-muted"
            >
              {t("tierList.shareLinkLabel")}
            </label>
            <input
              id="tier-share-link"
              ref={shareInputRef}
              data-testid="tier-share-link"
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-2 h-12 w-full rounded-2xl border border-border bg-surface px-3.5 text-xs text-fg outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
            />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <ActionButton
                testId="tier-copy-link"
                primary
                onClick={() => void handleCopyShareLink()}
              >
                {shareCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                {shareCopied ? t("tierList.copied") : t("tierList.copyLink")}
              </ActionButton>
              {canNativeShare && (
                <ActionButton
                  testId="tier-native-share"
                  onClick={() => void handleNativeShare()}
                >
                  <ShareIcon size={16} />
                  {t("tierList.share")}
                </ActionButton>
              )}
              <ActionButton onClick={() => setShareOpen(false)}>
                {t("tierList.close")}
              </ActionButton>
            </div>
          </div>
        </div>
      )}

      <div
        data-testid="tier-live-region"
        role="status"
        aria-live="polite"
        className="sr-only"
      >
        {announcement}
      </div>
    </div>
  );
}
