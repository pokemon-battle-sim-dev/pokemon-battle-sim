import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../api/client";
import {
  buildPvpInviteLink,
  extractPvpCode,
  formatPvpCode,
  isValidPvpCode,
  normalizePvpCode,
  type PvpLobby,
} from "../api/pvpAdapter";
import {
  AlertIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CopyIcon,
  ShieldIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
} from "../components/Icons";
import { useAccount } from "../store/account";
import { useTeamBuilder } from "../store/teamBuilder";
import { getPokemonImage } from "../utils/pokemonAssets";
import { savePvpSession } from "../utils/pvpSession";
import "../styles/pvp.css";

export interface PvpRouteView {
  view: "lobby" | "join";
  code?: string;
}

export interface PvpPageProps {
  route: PvpRouteView;
  onEnterBattle: (battleId: string) => void;
  onGoTeam: () => void;
  onBack: () => void;
  onOpenLobby: () => void;
}

type BusyAction = "create" | "join" | null;
type CopyFeedback = { kind: "code" | "link"; ok: boolean } | null;

function titleFromSlug(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function lobbyErrorKey(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "LOBBY_NOT_FOUND":
        return "pvp.errors.lobbyNotFound";
      case "LOBBY_FULL":
        return "pvp.errors.lobbyFull";
      case "LOBBY_OWN_INVITE":
        return "pvp.errors.ownInvite";
      case "INVALID_TEAM":
        return "pvp.errors.invalidTeam";
      case "INVITE_CODE_UNAVAILABLE":
        return "pvp.errors.inviteUnavailable";
      case "AUTH_REQUIRED":
        return "pvp.errors.signInRequired";
      case "INVALID_REQUEST":
        return "pvp.errors.invalidRequest";
      default:
        break;
    }
    if (error.status === 401) return "pvp.errors.signInRequired";
    if (error.status === 422) return "pvp.errors.invalidRequest";
    if (error.status >= 500) return "pvp.errors.server";
  }
  return "pvp.errors.generic";
}

function TeamPreview({ onSelectTeam }: { onSelectTeam: () => void }) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const { account } = useAccount();
  const { team, replaceTeam, setLinkedTeam } = useTeamBuilder();
  const savedTeams = account?.savedTeams ?? [];

  return (
    <div className="rounded-2xl border border-border bg-surface p-3.5 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 flex items-center gap-2 font-heading text-sm font-semibold text-fg">
          <ShieldIcon size={15} />
          {t("pvp.teamTitle")}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1 font-display text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
            {t("pvp.teamCount", { count: team.length })}
          </span>
          <button
            type="button"
            onClick={onSelectTeam}
            className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-border bg-surface-raised px-2.5 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:w-auto sm:py-1"
          >
            <span>{isZh ? "选择 / 编辑队伍" : t("pvp.editTeam")}</span>
            <ArrowRightIcon size={12} />
          </button>
        </div>
      </div>
      {savedTeams.length > 0 && (
        <div className="mb-3 flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
          <label htmlFor="pvp-saved-team-select" className="text-xs font-medium text-fg-secondary">
            {isZh ? "快速切换已存队伍" : "Saved team:"}
          </label>
          <select
            id="pvp-saved-team-select"
            defaultValue=""
            onChange={(e) => {
              const chosen = savedTeams.find((tm) => tm.id === e.target.value);
              if (!chosen) return;
              replaceTeam(
                chosen.entries.slice(0, 6).map((entry) => ({
                  id: crypto.randomUUID(),
                  pokemon: structuredClone(entry.pokemon),
                })),
                "player"
              );
              setLinkedTeam(chosen.id, chosen.name, "player");
            }}
            className="w-full rounded-xl border border-border bg-surface-raised px-2.5 py-1.5 text-xs text-fg sm:w-auto sm:py-1"
          >
            <option value="">{isZh ? "选择已保存的队伍…" : "Choose saved team…"}</option>
            {savedTeams.map((tm) => (
              <option key={tm.id} value={tm.id}>
                {tm.name} ({tm.entries.length})
              </option>
            ))}
          </select>
        </div>
      )}
      {team.length === 0 ? (
        <p className="m-0 text-sm text-fg-secondary">{t("pvp.teamEmpty")}</p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
          {team.map((entry, index) => {
            const pokemon = entry.pokemon;
            const label = pokemon.nickname || titleFromSlug(pokemon.name);
            return (
              <li
                key={entry.id}
                className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface-raised px-2.5 py-2"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-surface-active font-display text-2xs font-semibold text-fg-secondary">
                  {index + 1}
                </span>
                <img
                  src={getPokemonImage(pokemon.name, "thumb")}
                  alt=""
                  loading="lazy"
                  className="h-10 w-10 shrink-0 object-contain"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-fg">
                    {label}
                  </span>
                  <span className="block text-2xs text-fg-secondary">
                    {pokemon.types?.slice(0, 2).map(titleFromSlug).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 font-display text-2xs font-semibold text-fg-secondary">
                  Lv.{pokemon.level}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function HowItWorks() {
  const { t } = useTranslation();
  const steps = [t("pvp.how1"), t("pvp.how2"), t("pvp.how3")];
  return (
    <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
      <h2 className="m-0 flex items-center gap-2 font-heading text-base font-semibold text-fg">
        <SparklesIcon size={16} />
        {t("pvp.howTitle")}
      </h2>
      <ol className="m-0 mt-4 grid list-none gap-3 p-0 md:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step}
            className="flex items-start gap-3 rounded-2xl border border-border bg-surface px-3.5 py-3 text-sm leading-relaxed text-fg-secondary"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 font-display text-2xs font-semibold text-accent">
              {index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function PvpPage({
  route,
  onEnterBattle,
  onGoTeam,
  onBack,
  onOpenLobby,
}: PvpPageProps) {
  const { t } = useTranslation();
  const { account, openModal } = useAccount();
  const { team } = useTeamBuilder();
  const accountKey = account?.username ?? null;

  const incomingCode = route.view === "join" ? (route.code ?? "") : "";
  const [joinCode, setJoinCode] = useState(() => formatPvpCode(incomingCode));
  const [hostLobby, setHostLobby] = useState<PvpLobby | null>(null);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback>(null);
  const [shareAvailable] = useState(
    () => typeof navigator !== "undefined" && typeof navigator.share === "function"
  );
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (incomingCode) setJoinCode(formatPvpCode(incomingCode));
  }, [incomingCode]);

  useEffect(() => {
    setHostLobby(null);
    setErrorKey(null);
  }, [accountKey]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const hostCode = hostLobby?.code ?? null;
  const hostWaiting = Boolean(hostLobby && hostLobby.status === "waiting" && !hostLobby.battle_id);

  // Host waiting room: poll until the guest joins and the server assigns a battle.
  useEffect(() => {
    if (!accountKey || !hostCode || !hostWaiting) return;
    let active = true;
    let inFlight = false;

    const tick = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const updated = await api.getPvpLobby(hostCode);
        if (!active) return;
        if (updated.status === "active" && updated.battle_id) {
          savePvpSession({
            code: hostCode,
            battleId: updated.battle_id,
            yourSide: "player",
          });
          onEnterBattle(updated.battle_id);
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError) {
          if (error.status === 401) {
            active = false;
            setErrorKey("pvp.errors.signInRequired");
            return;
          }
          if (error.status === 403 || error.status === 404) {
            active = false;
            setErrorKey(lobbyErrorKey(error));
          }
        }
      } finally {
        inFlight = false;
      }
    };

    const interval = window.setInterval(() => {
      void tick();
    }, 1500);
    void tick();
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [accountKey, hostCode, hostWaiting, onEnterBattle]);

  const showFeedback = (kind: "code" | "link", ok: boolean) => {
    setCopyFeedback({ kind, ok });
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyFeedback(null), 4000);
  };

  const copyText = async (text: string, kind: "code" | "link") => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
      showFeedback(kind, true);
    } catch {
      showFeedback(kind, false);
    }
  };

  const handleJoin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyAction || team.length === 0) return;
    const code = extractPvpCode(joinCode);
    if (!isValidPvpCode(code)) {
      setErrorKey("pvp.invalidCode");
      return;
    }
    setBusyAction("join");
    setErrorKey(null);
    setCopyFeedback(null);
    try {
      const lobby = await api.joinPvpLobby(code, team);
      if (!lobby.battle_id) {
        setErrorKey("pvp.errors.generic");
        return;
      }
      savePvpSession({
        code: lobby.code || code,
        battleId: lobby.battle_id,
        yourSide: "opponent",
      });
      onEnterBattle(lobby.battle_id);
    } catch (error) {
      setErrorKey(lobbyErrorKey(error));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreate = async () => {
    if (busyAction || team.length === 0) return;
    setBusyAction("create");
    setErrorKey(null);
    setCopyFeedback(null);
    try {
      const lobby = await api.createPvpLobby(team);
      setHostLobby(lobby);
      setBusyAction(null);
      if (lobby.status === "active" && lobby.battle_id) {
        savePvpSession({ code: lobby.code, battleId: lobby.battle_id, yourSide: "player" });
        onEnterBattle(lobby.battle_id);
      }
    } catch (error) {
      setErrorKey(lobbyErrorKey(error));
      setBusyAction(null);
    }
  };

  const handleShare = async (formattedCode: string, link: string) => {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return;
    try {
      await navigator.share({
        title: t("pvp.shareTitle"),
        text: t("pvp.shareText", { code: formattedCode }),
        url: link,
      });
      setCopyFeedback(null);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      await copyText(link, "link");
    }
  };

  const primaryButton =
    "inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
  const secondaryButton =
    "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
  const inputClass =
    "w-full rounded-xl border border-border bg-surface px-4 py-3 font-mono text-base font-semibold uppercase tracking-[0.18em] text-fg placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30";

  const backdrop = (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{
        background:
          "radial-gradient(ellipse 75% 50% at 15% 0%, rgba(232, 79, 110, 0.14), transparent 62%), radial-gradient(ellipse 65% 48% at 88% 8%, rgba(124, 92, 255, 0.14), transparent 66%)",
      }}
    />
  );

  if (!account) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-bg text-fg">
        {backdrop}
        <div className="relative mx-auto flex w-full max-w-2xl flex-col items-center px-4 pb-16 pt-8 text-center sm:px-6 lg:pt-14">
          <button type="button" onClick={onBack} className={secondaryButton + " self-start"}>
            <ArrowLeftIcon size={16} />
            {t("pvp.back")}
          </button>
          <div className="mt-10 w-full rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-10">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
              <ShieldIcon size={26} />
            </span>
            <p className="m-0 mt-5 font-display text-2xs font-semibold uppercase tracking-[0.2em] text-accent">
              {t("pvp.kicker")}
            </p>
            <h1 className="m-0 mt-2 font-heading text-3xl font-semibold tracking-tight text-fg">
              {t("pvp.authTitle")}
            </h1>
            <p className="m-0 mx-auto mt-3 max-w-xl text-sm leading-relaxed text-fg-secondary">
              {t("pvp.authDesc")}
            </p>
            <button type="button" onClick={openModal} className={primaryButton + " mt-6"}>
              {t("pvp.signIn")}
              <ArrowRightIcon size={16} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const hasTeam = team.length > 0;
  const feedbackText = copyFeedback
    ? copyFeedback.kind === "code"
      ? copyFeedback.ok
        ? t("pvp.copiedCode")
        : t("pvp.copyFailed")
      : copyFeedback.ok
        ? t("pvp.copiedLink")
        : t("pvp.copyFailed")
    : null;

  // ---- Host waiting room --------------------------------------------------
  if (hostLobby && hostWaiting) {
    const formattedCode = formatPvpCode(hostLobby.code);
    const inviteLink = buildPvpInviteLink(hostLobby.code);
    return (
      <div className="relative min-h-screen overflow-hidden bg-bg text-fg">
        {backdrop}
        <div className="relative mx-auto w-full max-w-5xl px-4 pb-16 pt-5 sm:px-6 lg:pt-8">
          <button
            type="button"
            onClick={() => {
              setHostLobby(null);
              onOpenLobby();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-transparent px-2.5 py-1.5 text-sm font-medium text-fg-secondary transition-colors hover:bg-surface hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <ArrowLeftIcon size={15} />
            {t("pvp.backToLobby")}
          </button>

          <div className="mt-4 rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-8">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-center">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 py-1.5 font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                  <SparklesIcon size={13} />
                  {t("pvp.kicker")}
                </span>
                <h1 className="m-0 mt-4 font-heading text-3xl font-semibold leading-tight tracking-tight text-fg sm:text-4xl">
                  {t("pvp.waitingTitle")}
                </h1>
                <p className="m-0 mt-3 max-w-xl text-sm leading-relaxed text-fg-secondary">
                  {t("pvp.waitingBody")}
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-2 text-sm font-medium text-accent">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 rounded-full bg-accent animate-pulse"
                  />
                  <span role="status" aria-live="polite">
                    {t("pvp.waitingStatus")}
                  </span>
                </div>
              </div>

              <div className="rounded-3xl border border-border bg-surface p-4 sm:p-5">
                <p className="m-0 font-display text-2xs font-semibold uppercase tracking-[0.16em] text-fg-secondary">
                  {t("pvp.codeCopyLabel")}
                </p>
                <p
                  className="m-0 mt-2 select-all font-mono text-4xl font-bold tracking-[0.2em] text-fg sm:text-5xl"
                  data-testid="pvp-invite-code"
                >
                  {formattedCode}
                </p>
                <p className="m-0 mt-2 break-all font-mono text-2xs text-fg-secondary">
                  {inviteLink}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText(formattedCode, "code")}
                    className={primaryButton + " px-4 py-2.5 text-xs"}
                  >
                    <CopyIcon size={15} />
                    {t("pvp.copyCode")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(inviteLink, "link")}
                    className={secondaryButton + " px-4 py-2.5 text-xs"}
                  >
                    <CopyIcon size={15} />
                    {t("pvp.copyLink")}
                  </button>
                  {shareAvailable && (
                    <button
                      type="button"
                      onClick={() => void handleShare(formattedCode, inviteLink)}
                      className={secondaryButton + " px-4 py-2.5 text-xs"}
                    >
                      <SwordsIcon size={15} />
                      {t("pvp.share")}
                    </button>
                  )}
                </div>
                <p
                  role="status"
                  aria-live="polite"
                  className={`m-0 mt-3 min-h-[1.25rem] text-xs font-medium ${
                    copyFeedback && !copyFeedback.ok ? "text-danger" : "text-success"
                  }`}
                >
                  {feedbackText}
                </p>
                <p className="m-0 mt-2 text-xs leading-relaxed text-fg-secondary">
                  {t("pvp.waitingNote")}
                </p>
              </div>
            </div>

            {errorKey && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
              >
                <AlertIcon size={17} />
                <span>{t(errorKey)}</span>
              </div>
            )}

            <div className="mt-6">
              <TeamPreview onSelectTeam={onGoTeam} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isJoinView = route.view === "join";
  const form = (
    <form onSubmit={(event) => void handleJoin(event)} noValidate>
      <label
        htmlFor="pvp-join-code"
        className="block font-display text-2xs font-semibold uppercase tracking-[0.16em] text-fg-secondary"
      >
        {t("pvp.codeLabel")}
      </label>
      <input
        id="pvp-join-code"
        name="invite-code"
        type="text"
        value={joinCode}
        onChange={(event) => {
          const raw = event.target.value;
          const next = raw.includes("/pvp/join/")
            ? extractPvpCode(raw)
            : normalizePvpCode(raw).slice(0, 6);
          setJoinCode(formatPvpCode(next));
          if (errorKey === "pvp.invalidCode") setErrorKey(null);
        }}
        placeholder={t("pvp.codePlaceholder")}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={80}
        aria-invalid={errorKey === "pvp.invalidCode"}
        aria-describedby="pvp-join-code-hint"
        className={inputClass + " mt-2"}
      />
      <p id="pvp-join-code-hint" className="m-0 mt-2 text-xs text-fg-secondary">
        {t("pvp.codeHint")}
      </p>
      <button
        type="submit"
        disabled={!hasTeam || busyAction !== null}
        className={primaryButton + " mt-4 w-full"}
      >
        {busyAction === "join" ? t("pvp.joining") : t("pvp.joinCta")}
        <ArrowRightIcon size={16} />
      </button>
    </form>
  );

  return (
    <div className="relative min-h-screen overflow-hidden bg-bg text-fg">
      {backdrop}
      <div className="relative mx-auto w-full max-w-6xl px-4 pb-16 pt-5 sm:px-6 lg:pt-8">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-transparent px-2.5 py-1.5 text-sm font-medium text-fg-secondary transition-colors hover:bg-surface hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowLeftIcon size={15} />
          {t("pvp.back")}
        </button>

        <header className="mt-4 rounded-3xl border border-border bg-surface-raised/90 p-5 shadow-lg backdrop-blur sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 font-display text-2xs font-semibold uppercase tracking-[0.16em] text-accent">
                <ShieldIcon size={13} />
                {t("pvp.kicker")}
              </span>
              <h1 className="m-0 mt-3 font-heading text-2xl font-semibold leading-[1.1] tracking-tight text-fg sm:text-4xl">
                {isJoinView ? t("pvp.joinTitle") : t("pvp.title")}
              </h1>
              <p className="m-0 mt-2 text-sm leading-relaxed text-fg-secondary sm:text-base">
                {isJoinView ? t("pvp.joinDesc") : t("pvp.subtitle")}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 self-start rounded-2xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-fg-secondary sm:self-center">
              <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
              <span>{hasTeam ? `${team.length}/6 Ready` : t("pvp.teamEmpty")}</span>
            </div>
          </div>
        </header>

        {!hasTeam && (
          <div
            role="status"
            className="mt-5 flex flex-col gap-3 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3.5 text-sm text-fg sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2">
              <AlertIcon size={17} />
              <span>{t("pvp.needTeam")}</span>
            </span>
            <button
              type="button"
              onClick={onGoTeam}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {t("pvp.editTeam")}
              <ArrowRightIcon size={14} />
            </button>
          </div>
        )}

        {errorKey && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            <AlertIcon size={17} />
            <span>{t(errorKey)}</span>
          </div>
        )}

        {isJoinView ? (
          <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:items-start">
            <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-7">
              <h2 className="m-0 flex items-center gap-2 font-heading text-xl font-semibold text-fg">
                <SwordsIcon size={18} />
                {t("pvp.joinTitle")}
              </h2>
              <p className="m-0 mt-2 text-sm leading-relaxed text-fg-secondary">
                {t("pvp.joinDesc")}
              </p>
              <div className="mt-5">{form}</div>
            </section>
            <div className="grid gap-5">
              <TeamPreview onSelectTeam={onGoTeam} />
              <HowItWorks />
            </div>
          </div>
        ) : (
          <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-start">
            <div className="grid gap-5">
              <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                  <TrophyIcon size={18} />
                </span>
                <h2 className="m-0 mt-3 font-heading text-xl font-semibold text-fg">
                  {t("pvp.createTitle")}
                </h2>
                <p className="m-0 mt-2 text-sm leading-relaxed text-fg-secondary">
                  {t("pvp.createDesc")}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCreate()}
                  disabled={!hasTeam || busyAction !== null}
                  className={primaryButton + " mt-4 w-full"}
                >
                  {busyAction === "create" ? t("pvp.creating") : t("pvp.createCta")}
                  <ArrowRightIcon size={16} />
                </button>
              </section>
              <TeamPreview onSelectTeam={onGoTeam} />
            </div>

            <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
                <SwordsIcon size={18} />
              </span>
              <h2 className="m-0 mt-3 font-heading text-xl font-semibold text-fg">
                {t("pvp.joinTitle")}
              </h2>
              <p className="m-0 mt-2 text-sm leading-relaxed text-fg-secondary">
                {t("pvp.joinDesc")}
              </p>
              <div className="mt-5">{form}</div>
            </section>
          </div>
        )}

        {!isJoinView && (
          <div className="mt-5">
            <HowItWorks />
          </div>
        )}
      </div>
    </div>
  );
}
