import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BattlePage } from "./pages/BattlePage";
import { LandingPage } from "./pages/LandingPage";
import { LocalBattlePage } from "./pages/LocalBattlePage";
import { DailyChallengePage } from "./pages/DailyChallengePage";
import { PokedexPage } from "./pages/PokedexPage";
import { TeamBuilderPage } from "./pages/TeamBuilderPage";
import { TypeChartPage } from "./pages/TypeChartPage";
import { AccountPage } from "./pages/AccountPage";
import { PvpPage } from "./pages/PvpPage";
import { PvpBattlePage } from "./pages/PvpBattlePage";
import { parsePvpHash, pvpBattleHash, type PvpRoute } from "./api/pvpAdapter";
import { useBootstrap } from "./hooks/useBootstrap";
import { useImagePreload } from "./hooks/useImagePreload";
import { useDeviceMode } from "./hooks/useDeviceMode";
import { TeamBuilderProvider, useTeamBuilder } from "./store/teamBuilder";
import { AccountProvider } from "./store/account";
import { AccountModal } from "./components/AccountModal";
import { LeaveBattleDialog } from "./components/battle/LeaveBattleDialog";
import type { AccountHubTab } from "./components/account/AccountDropdown";
import { AppHeader, type HeaderPage } from "./components/AppHeader";
import { AppRail } from "./components/shell/AppRail";
import { MobileTabBar } from "./components/shell/MobileTabBar";
import { useRailCollapsed } from "./components/shell/useRailCollapsed";
import type { RailNavId } from "./components/shell/nav";
import {
  OnboardingModal,
  shouldShowOnboarding,
  saveOnboarding,
  type OnboardingResult,
} from "./components/onboarding/OnboardingModal";
import { BrandIntro } from "./components/BrandIntro";
import { RefreshIcon, SwordsIcon } from "./components/Icons";
import { ConfirmHost } from "./components/ConfirmHost";
import { ToastStack } from "./components/ToastStack";

type Page =
  | "landing"
  | "team"
  | "pokedex"
  | "types"
  | "battle"
  | "local"
  | "daily"
  | "account"
  | "pvp";

interface PendingLeave {
  action: () => void;
  restoreHash?: string;
}

function toHeaderPage(page: Page): HeaderPage {
  if (page === "pvp") return "pvp";
  if (page === "battle" || page === "local") return "battle";
  if (page === "daily") return "daily";
  if (page === "pokedex") return "pokedex";
  if (page === "types") return "types";
  if (page === "landing") return "landing";
  if (page === "account") return "account";
  return "team";
}

function accountRouteFromHash(): { tab: AccountHubTab; historyId: string | null } | null {
  const m = window.location.hash.match(
    /^#\/account(?:\/(overview|teams|pokemon|history)(?:\/([^/?#]+))?)?$/
  );
  if (!m) return null;
  const tab = (m[1] as AccountHubTab) || "overview";
  const historyId = tab === "history" && m[2] ? decodeURIComponent(m[2]) : null;
  return { tab, historyId };
}

function battleIdFromHash(): string | null {
  const m = window.location.hash.match(/^#\/battle\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

function isLocalBattleHash(): boolean {
  return window.location.hash === "#/local-battle";
}

function isDailyChallengeHash(): boolean {
  return window.location.hash === "#/daily-challenge";
}

export default function App() {
  return (
    <AccountProvider>
      <TeamBuilderProvider>
        <AppInner />
      </TeamBuilderProvider>
    </AccountProvider>
  );
}

function AppInner() {
  const { t } = useTranslation();
  useDeviceMode();
  const { collapsed: railCollapsed, toggle: toggleRail } = useRailCollapsed();
  const { catalog, backendOnline, status, error, retry } = useBootstrap();
  const imagePreload = useImagePreload(catalog);
  const { openNewBuilder } = useTeamBuilder();
  const [page, setPage] = useState<Page>(() =>
    parsePvpHash(window.location.hash)
      ? "pvp"
      : battleIdFromHash()
        ? "battle"
        : isLocalBattleHash()
          ? "local"
          : isDailyChallengeHash()
            ? "daily"
            : accountRouteFromHash()
              ? "account"
              : "landing"
  );
  const [accountTab, setAccountTab] = useState<AccountHubTab>(
    () => accountRouteFromHash()?.tab ?? "overview"
  );
  const [accountHistoryId, setAccountHistoryId] = useState<string | null>(
    () => accountRouteFromHash()?.historyId ?? null
  );
  const [battleId, setBattleId] = useState<string | null>(battleIdFromHash);
  const [pvpRoute, setPvpRoute] = useState<PvpRoute | null>(() =>
    parsePvpHash(window.location.hash)
  );
  const [showOnboarding, setShowOnboarding] = useState(shouldShowOnboarding);

  const battleInProgressRef = useRef(false);
  const battleHashRef = useRef("");
  const [dailyInProgress, setDailyInProgress] = useState(false);
  const pendingLeaveRef = useRef<PendingLeave | null>(null);
  const [pendingLeave, setPendingLeave] = useState<PendingLeave | null>(null);

  const handleBattleProgress = useCallback((active: boolean) => {
    if (active) battleHashRef.current = window.location.hash;
    battleInProgressRef.current = active;
  }, []);

  const handleDailyProgress = useCallback(
    (active: boolean) => {
      setDailyInProgress(active);
      handleBattleProgress(active);
    },
    [handleBattleProgress]
  );

  const guardLeave = (action: () => void, restoreHash?: string) => {
    if (!battleInProgressRef.current) {
      action();
      return;
    }
    if (pendingLeaveRef.current) return;
    const pending = { action, restoreHash };
    pendingLeaveRef.current = pending;
    setPendingLeave(pending);
  };

  const stayInBattle = () => {
    const pending = pendingLeaveRef.current;
    pendingLeaveRef.current = null;
    setPendingLeave(null);
    if (pending?.restoreHash !== undefined && window.location.hash !== pending.restoreHash) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}${pending.restoreHash}`
      );
    }
  };

  const confirmLeave = () => {
    const pending = pendingLeaveRef.current;
    pendingLeaveRef.current = null;
    setPendingLeave(null);
    battleInProgressRef.current = false;
    pending?.action();
  };

  useEffect(() => {
    const onHashChange = () => {
      const applyRoute = () => {
        const pvp = parsePvpHash(window.location.hash);
        if (pvp) {
          setPvpRoute(pvp);
          setBattleId(null);
          setPage("pvp");
          return;
        }
        if (isDailyChallengeHash()) {
          setPage("daily");
          return;
        }
        if (isLocalBattleHash()) {
          setPage("local");
          return;
        }
        const acctRoute = accountRouteFromHash();
        if (acctRoute) {
          setAccountTab(acctRoute.tab);
          setAccountHistoryId(acctRoute.historyId);
          setPage("account");
          return;
        }
        const id = battleIdFromHash();
        if (id) {
          setBattleId(id);
          setPage("battle");
        } else if (page === "pvp") {
          setPvpRoute(null);
          setBattleId(null);
          setPage("landing");
        } else if (page === "daily") {
          setBattleId(null);
          setPage("landing");
        } else if (page === "battle" || page === "local" || page === "account") {
          setBattleId(null);
          setPage("team");
        }
      };
      guardLeave(applyRoute, battleHashRef.current);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [page]);

  const performOpenAccountHub = (tab: AccountHubTab) => {
    setAccountTab(tab);
    setAccountHistoryId(null);
    setPage("account");
    window.location.hash = `#/account/${tab}`;
  };

  const openAccountHub = (tab: AccountHubTab) => {
    guardLeave(() => performOpenAccountHub(tab));
  };

  const startBattle = (id: string) => {
    setBattleId(id);
    setPage("battle");
    window.location.hash = `#/battle/${id}`;
  };

  const launchLocalBattle = () => {
    setPage("local");
    window.location.hash = "#/local-battle";
  };

  const launchDailyChallenge = () => {
    setPage("daily");
    window.location.hash = "#/daily-challenge";
  };

  const openPvpLobby = () => {
    setPvpRoute({ kind: "lobby" });
    setPage("pvp");
    window.location.hash = "#/pvp";
  };

  const enterPvpBattle = (id: string) => {
    setPvpRoute({ kind: "battle", battleId: id });
    setPage("pvp");
    window.location.hash = pvpBattleHash(id);
  };

  const goTeamFromPvp = () => {
    setPvpRoute(null);
    setPage("team");
    window.location.hash = "";
  };

  const exitPvp = () => {
    setPvpRoute(null);
    setPage("landing");
    window.location.hash = "";
  };

  const exitDailyChallenge = () => {
    setDailyInProgress(false);
    setBattleId(null);
    setPage("landing");
    window.location.hash = "";
  };

  const exitBattle = () => {
    setBattleId(null);
    setPage(catalog ? "team" : "landing");
    window.location.hash = "";
  };

  const performNavigate = (target: HeaderPage) => {
    if (target === "daily") {
      launchDailyChallenge();
      return;
    }
    if (target === "pvp") {
      openPvpLobby();
      return;
    }
    if (target === "battle") {
      if (battleId) {
        setPage("battle");
        window.location.hash = `#/battle/${battleId}`;
        return;
      }
      launchLocalBattle();
      return;
    }
    if (target === "landing") {
      setPage("landing");
      window.location.hash = "";
      return;
    }
    if (target === "pokedex") {
      setPage("pokedex");
      window.location.hash = "";
      return;
    }
    if (target === "types") {
      setPage("types");
      window.location.hash = "";
      return;
    }
    setPage("team");
    window.location.hash = "";
  };

  const navigate = (target: HeaderPage) => {
    if (target === page) return;
    if (page === "pvp") {
      performNavigate(target);
      return;
    }
    if (target === "battle" && page !== "daily") {
      performNavigate(target);
      return;
    }
    guardLeave(() => performNavigate(target));
  };

  const guardedExitBattle = () => guardLeave(exitBattle);
  const guardedExitDaily = () => guardLeave(exitDailyChallenge);
  const goTeamFromDaily = () => {
    guardLeave(() => {
      setPage("team");
      window.location.hash = "";
    });
  };

  const buildFromPokedex = (species: string) => {
    openNewBuilder(species);
    setPage("team");
  };

  const handleOnboardingDone = (result: OnboardingResult) => {
    saveOnboarding(result);
    setShowOnboarding(false);
    openNewBuilder(result.starter);
    setPage("team");
  };

  const railActive: RailNavId =
    page === "local" ? "battle" : page === "account" ? "account" : page;

  const handleRailSelect = (id: RailNavId) => {
    if (id === "account") {
      openAccountHub("overview");
      return;
    }
    navigate(id);
  };

  let content: JSX.Element;
  if (page === "pvp") {
    content =
      pvpRoute?.kind === "battle" ? (
        <PvpBattlePage
          battleId={pvpRoute.battleId}
          typeChart={catalog?.type_chart}
          onExit={openPvpLobby}
        />
      ) : (
        <PvpPage
          route={
            pvpRoute?.kind === "join"
              ? { view: "join", code: pvpRoute.code }
              : { view: "lobby" }
          }
          onEnterBattle={enterPvpBattle}
          onGoTeam={goTeamFromPvp}
          onBack={exitPvp}
          onOpenLobby={openPvpLobby}
        />
      );
  } else if (page === "daily") {
    content = (
      <DailyChallengePage
        catalog={catalog}
        onExit={guardedExitDaily}
        onGoTeam={goTeamFromDaily}
        onProgressChange={handleDailyProgress}
      />
    );
  } else if (page === "local") {
    content = (
      <LocalBattlePage
        typeChart={catalog?.type_chart}
        onExit={guardedExitBattle}
        onProgressChange={handleBattleProgress}
      />
    );
  } else if (page === "battle" && battleId) {
    content = (
      <BattlePage
        battleId={battleId}
        typeChart={catalog?.type_chart}
        onExit={guardedExitBattle}
        onProgressChange={handleBattleProgress}
      />
    );
  } else if (page === "landing") {
    content = (
      <LandingPage
        catalog={catalog}
        backendOnline={backendOnline}
        status={status}
        error={error}
        imagePreload={imagePreload}
        onRetry={retry}
        onStart={() => setPage("team")}
        onOpenPokedex={() => setPage("pokedex")}
        onLocalBattle={launchLocalBattle}
        onDaily={launchDailyChallenge}
      />
    );
  } else if (page === "account") {
    content = (
      <AccountPage
        catalog={catalog}
        initialTab={accountTab}
        initialHistoryId={accountHistoryId}
        onTabChange={(tName) => {
          setAccountTab(tName);
          setAccountHistoryId(null);
          window.location.hash = `#/account/${tName}`;
        }}
        onHistoryIdChange={(id) => {
          setAccountHistoryId(id);
          if (id) {
            setAccountTab("history");
            window.location.hash = `#/account/history/${encodeURIComponent(id)}`;
          } else {
            window.location.hash = "#/account/history";
          }
        }}
        onOpenBuilder={() => {
          setPage("team");
          window.location.hash = "";
        }}
        onBack={() => {
          setPage("landing");
          window.location.hash = "";
        }}
      />
    );
  } else if (page === "types") {
    content = (
      <TypeChartPage />
    );
  } else if (page === "pokedex") {
    content = catalog ? (
      <PokedexPage catalog={catalog} onBack={() => setPage("team")} onBuild={buildFromPokedex} />
    ) : (
      <div className="app">
        <div className="status-banner-card">
          <div className="status-banner-copy">
            <div>
              <strong>{error ? error.banner : t("team.loading")}</strong>
              <p>{error ? error.detail : t("landing.initializing")}</p>
            </div>
          </div>
          <div className="status-banner-actions">
            <button type="button" className="nav-btn nav-btn-secondary" onClick={retry}>
              <RefreshIcon size={15} />
              <span>{t("landing.retry")}</span>
            </button>
            <button type="button" className="nav-btn nav-btn-primary" onClick={launchLocalBattle}>
              <SwordsIcon size={15} />
              <span>{t("landing.localBattleCta")}</span>
            </button>
          </div>
        </div>
      </div>
    );
  } else {
    content = (
      <TeamBuilderPage
        catalog={catalog}
        backendOnline={backendOnline}
        catalogError={error ? `${error.banner} ${error.detail}` : null}
        onRetryCatalog={retry}
        onOpenPokedex={() => setPage("pokedex")}
        onStartBattle={startBattle}
        onLocalBattle={launchLocalBattle}
        onOpenPvp={openPvpLobby}
      />
    );
  }

  return (
    <>
      <BrandIntro />
      <div className="app-shell">
        <AppRail
          active={railActive}
          collapsed={railCollapsed}
          onToggle={toggleRail}
          onSelect={handleRailSelect}
          onAccount={() => openAccountHub("overview")}
        />
        <div className="app-shell__main">
          <AppHeader
            currentPage={toHeaderPage(page)}
            hasActiveBattle={Boolean(battleId) || dailyInProgress}
            onOpenAccountHub={openAccountHub}
          />
          <MobileTabBar
            active={railActive}
            onSelect={handleRailSelect}
            onAccount={() => openAccountHub("overview")}
          />
          <div className="app-shell__content" id="app-content">
            <main className="app-shell__body">
              <div className="app-shell__frame">{content}</div>
            </main>
          </div>
        </div>
      </div>
      <AccountModal />
      <LeaveBattleDialog
        open={pendingLeave !== null}
        onStay={stayInBattle}
        onLeave={confirmLeave}
      />
      <ConfirmHost />
      <ToastStack />
      {showOnboarding && catalog && page === "landing" && (
        <OnboardingModal onDone={handleOnboardingDone} />
      )}
    </>
  );
}
