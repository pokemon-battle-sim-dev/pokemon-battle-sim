import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BattlePage } from "./pages/BattlePage";
import { BattleLobbyPage } from "./pages/BattleLobbyPage";
import { LandingPage } from "./pages/LandingPage";
import { JourneysPage } from "./pages/JourneysPage";
import { LocalBattlePage } from "./pages/LocalBattlePage";
import { DailyChallengePage } from "./pages/DailyChallengePage";
import { TowerPage } from "./pages/TowerPage";
import { PokedexPage } from "./pages/PokedexPage";
import { TeamBuilderPage } from "./pages/TeamBuilderPage";
import { TypeChartPage } from "./pages/TypeChartPage";
import { DamageCalcPage } from "./pages/DamageCalcPage";
import { LibraryPage } from "./pages/LibraryPage";
import { AccountPage } from "./pages/AccountPage";
import { PvpPage } from "./pages/PvpPage";
import { PvpBattlePage } from "./pages/PvpBattlePage";
import { GamesHubPage } from "./pages/GamesHubPage";
import { MyTeamsPage } from "./pages/MyTeamsPage";
import { ChampionPage } from "./pages/ChampionPage";
import { GymsPage } from "./pages/GymsPage";
import { PokemonPoolPage } from "./pages/PokemonPoolPage";
import { ForumPage } from "./pages/ForumPage";
import { MetaPage } from "./pages/MetaPage";
import { TierListPage } from "./pages/TierListPage";
import { GuidesPage } from "./pages/GuidesPage";
import { QuizPage } from "./pages/QuizPage";
import { PokePuzzlePage } from "./pages/PokePuzzlePage";
import { ReferencePage } from "./components/reference/ReferencePage";
import { parsePvpHash, pvpBattleHash, type PvpRoute } from "./api/pvpAdapter";
import { useBootstrap } from "./hooks/useBootstrap";
import { useImagePreload } from "./hooks/useImagePreload";
import { useDeviceMode } from "./hooks/useDeviceMode";
import { TeamBuilderProvider, useTeamBuilder } from "./store/teamBuilder";
import { AccountProvider } from "./store/account";
import { AccountModal } from "./components/AccountModal";
import { SettingsModal } from "./components/SettingsModal";
import { LeaveBattleDialog } from "./components/battle/LeaveBattleDialog";
import type { AccountHubTab } from "./components/account/AccountDropdown";
import { AppHeader, type HeaderPage } from "./components/AppHeader";
import { AppRail } from "./components/shell/AppRail";
import { MobileTabBar } from "./components/shell/MobileTabBar";
import { useRailCollapsed } from "./components/shell/useRailCollapsed";
import {
  RAIL_ROUTES,
  findRailRouteByHash,
  parseGuideHash,
  type RailNavId,
} from "./components/shell/nav";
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

export type Page =
  | "landing"
  | "journeys"
  | "team"
  | "pokedex"
  | "types"
  | "library"
  | "battle"
  | "local"
  | "daily"
  | "account"
  | "pvp"
  | "ref"
  | "gyms"
  | "pool"
  | "tower"
  | "games"
  | "teams"
  | "champion"
  | "guides"
  | "quiz"
  | "pokepuzzle";

/** Pages whose hash paths are resolved directly from RAIL_ROUTES. */
function isStaticRailPage(page: Page): boolean {
  return (
    page === "landing" ||
    page === "journeys" ||
    page === "team" ||
    page === "pokedex" ||
    page === "types" ||
    page === "library" ||
    page === "ref" ||
    page === "gyms" ||
    page === "pool" ||
    page === "tower" ||
    page === "games" ||
    page === "teams" ||
    page === "champion" ||
    page === "guides" ||
    page === "quiz" ||
    page === "pokepuzzle"
  );
}

function refIdFromLocation(): RailNavId | null {
  const route = findRailRouteByHash(window.location.hash);
  return route?.page === "ref" ? route.id : null;
}

/** `#/guides/<slug>` → the slug; `#/guides`, other hashes or a malformed slug → null. */
function guideSlugFromLocation(): string | null {
  const slug = parseGuideHash(window.location.hash);
  return slug ? slug : null;
}

interface PendingLeave {
  action: () => void;
  restoreHash?: string;
}

function toHeaderPage(page: Page, refPageId?: RailNavId | null): HeaderPage {
  if (page === "pvp") return "pvp";
  if (page === "battle" || page === "local") return "battle";
  if (page === "daily") return "daily";
  if (page === "champion") return "daily";
  if (page === "tower") return "tower";
  if (page === "quiz") return "quiz";
  if (page === "pokepuzzle") return "pokepuzzle";
  if (page === "pokedex") return "pokedex";
  if (page === "types") return "types";
  if (page === "gyms") return "gyms";
  if (page === "pool") return "pool";
  if (page === "library") return "library";
  if (page === "landing") return "landing";
  if (page === "journeys") return "journeys";
  if (page === "account" || page === "teams") return "account";
  if (page === "guides") return "guides";
  if (page === "ref") return refPageId === "tierlist" ? "tierlist" : "landing";
  if (page === "games") return "landing";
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

function pageFromLocation(): Page {
  const hash = window.location.hash;
  if (parsePvpHash(hash)) return "pvp";
  if (battleIdFromHash()) return "battle";
  if (hash === "#/battle") return "battle";
  if (isLocalBattleHash()) return "local";
  if (isDailyChallengeHash()) return "daily";
  if (accountRouteFromHash()) return "account";
  if (parseGuideHash(hash) !== null) return "guides";
  const route = findRailRouteByHash(hash);
  if (route && isStaticRailPage(route.page)) return route.page;
  return "landing";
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
  const [page, setPage] = useState<Page>(pageFromLocation);
  const [refPageId, setRefPageId] = useState<RailNavId | null>(refIdFromLocation);
  const [guideSlug, setGuideSlug] = useState<string | null>(guideSlugFromLocation);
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
  const [settingsOpen, setSettingsOpen] = useState(false);

  const battleInProgressRef = useRef(false);
  const battleHashRef = useRef("");
  const [dailyInProgress, setDailyInProgress] = useState(false);
  const [towerInProgress, setTowerInProgress] = useState(false);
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

  const handleTowerProgress = useCallback(
    (active: boolean) => {
      setTowerInProgress(active);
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
          return;
        }
        if (window.location.hash === "#/battle") {
          setPvpRoute(null);
          setBattleId(null);
          setPage("battle");
          return;
        }
        const guide = parseGuideHash(window.location.hash);
        if (guide !== null) {
          setGuideSlug(guide || null);
          if (page === "pvp") setPvpRoute(null);
          setPage("guides");
          return;
        }
        const railRoute = findRailRouteByHash(window.location.hash);
        if (
          railRoute &&
          railRoute.page !== "landing" &&
          isStaticRailPage(railRoute.page)
        ) {
          if (railRoute.page === "ref") setRefPageId(railRoute.id);
          if (page === "pvp") setPvpRoute(null);
          setPage(railRoute.page);
          return;
        }
        if (page === "pvp") {
          setPvpRoute(null);
          setBattleId(null);
          setPage("landing");
        } else if (page === "daily") {
          setBattleId(null);
          setPage("landing");
        } else if (page === "battle" || page === "local" || page === "account") {
          setBattleId(null);
          setPage("team");
        } else if (
          page === "ref" ||
          page === "gyms" ||
          page === "pool" ||
          page === "journeys" ||
          page === "library" ||
          page === "tower" ||
          page === "games" ||
          page === "teams" ||
          page === "champion" ||
          page === "guides" ||
          page === "quiz" ||
          page === "pokepuzzle"
        ) {
          setPage("landing");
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

  const launchTower = () => {
    setPage("tower");
    window.location.hash = "#/tower";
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

  const exitTower = () => {
    setTowerInProgress(false);
    handleBattleProgress(false);
    setBattleId(null);
    setPage("landing");
    window.location.hash = "";
  };

  const exitBattle = () => {
    setBattleId(null);
    setPage(catalog ? "battle" : "landing");
    window.location.hash = catalog ? "#/battle" : "";
  };

  const guardedExitBattle = () => guardLeave(exitBattle);
  const guardedExitDaily = () => guardLeave(exitDailyChallenge);
  const goTeamFromDaily = () => {
    guardLeave(() => {
      setPage("team");
      window.location.hash = "";
    });
  };

  const goTeamFromTower = () => {
    guardLeave(() => {
      setTowerInProgress(false);
      handleBattleProgress(false);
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

  let railActive: RailNavId;
  if (page === "local") railActive = "battle";
  else if (page === "tower") railActive = "tower";
  else if (page === "account") railActive = "account";
  else if (page === "teams") railActive = "myTeams";
  else if (page === "ref") railActive = refPageId ?? "team";
  else railActive = page as RailNavId;

  const handleRailSelect = (id: RailNavId) => {
    if (id === railActive) return;

    if (id === "account") {
      openAccountHub("overview");
      return;
    }

    const route = RAIL_ROUTES[id];
    if (route.page === "account") {
      openAccountHub("overview");
      return;
    }
    if (route.page === "pvp") {
      guardLeave(openPvpLobby);
      return;
    }
    if (route.page === "daily") {
      guardLeave(launchDailyChallenge);
      return;
    }
    if (route.page === "battle") {
      if (battleId) {
        guardLeave(() => {
          setPvpRoute(null);
          setPage("battle");
          window.location.hash = `#/battle/${battleId}`;
        });
      } else {
        guardLeave(() => {
          setPvpRoute(null);
          setPage("battle");
          window.location.hash = "#/battle";
        });
      }
      return;
    }

    guardLeave(() => {
      if (page === "pvp") setPvpRoute(null);
      if (route.page === "ref") setRefPageId(id);
      setBattleId(null);
      setPage(route.page);
      window.location.hash = route.path;
    });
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
  } else if (page === "battle") {
    content = (
      <BattleLobbyPage
        catalog={catalog}
        backendOnline={backendOnline}
        onRetryCatalog={retry}
        onGoTeam={() => {
          setPage("team");
          window.location.hash = "#/team";
        }}
        onStartBattle={startBattle}
        onLocalBattle={launchLocalBattle}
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
        onTower={launchTower}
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
  } else if (page === "journeys") {
    content = <JourneysPage />;
  } else if (page === "library") {
    content = <LibraryPage catalog={catalog} />;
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
  } else if (page === "ref" && refPageId === "tools") {
    content = <DamageCalcPage catalog={catalog} />;
  } else if (page === "ref") {
    // Tier list maker, Forum, and Meta & Tournaments are native pages;
    // any remaining reference-rail destinations render their catalog previews.
    if (refPageId === "forum") {
      content = <ForumPage />;
    } else if (refPageId === "meta") {
      content = (
        <MetaPage
          catalog={catalog}
          onOpenBuilder={() => {
            setPage("team");
            window.location.hash = "#/team";
          }}
          onOpenBattle={() => {
            setPage("battle");
            window.location.hash = "#/battle";
          }}
        />
      );
    } else if (refPageId === "tierlist") {
      content = catalog ? (
        <TierListPage catalog={catalog} />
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
            </div>
          </div>
        </div>
      );
    } else {
      content = <ReferencePage pageId={refPageId} />;
    }
  } else if (page === "quiz") {
    content = <QuizPage catalog={catalog} />;
  } else if (page === "pokepuzzle") {
    content = <PokePuzzlePage catalog={catalog} />;
  } else if (page === "pool") {
    content = (
      <PokemonPoolPage
        catalog={catalog}
        onBuildSpecies={(species) => {
          buildFromPokedex(species);
          window.location.hash = "#/team";
        }}
      />
    );
  } else if (page === "gyms") {
    // WP12: the Kanto gym leaders and the Pokémon League as cards, with a
    // device-local challenge application, beaten marks and badge case.
    content = <GymsPage catalog={catalog} />;
  } else if (page === "games") {
    content = <GamesHubPage online={backendOnline} />;
  } else if (page === "teams") {
    content = <MyTeamsPage onOpenBuilder={() => handleRailSelect("team")} />;
  } else if (page === "champion") {
    content = <ChampionPage catalog={catalog} onGoTeam={() => handleRailSelect("team")} />;
  } else if (page === "guides") {
    content = <GuidesPage slug={guideSlug} />;
  } else if (page === "tower") {
    content = (
      <TowerPage
        onExit={exitTower}
        onGoTeam={goTeamFromTower}
        onProgressChange={handleTowerProgress}
      />
    );
  } else {
    content = (
      <TeamBuilderPage
        catalog={catalog}
        backendOnline={backendOnline}
        catalogError={error ? `${error.banner} ${error.detail}` : null}
        onRetryCatalog={retry}
        onOpenPokedex={() => setPage("pokedex")}
        onOpenBattle={() => {
          setPage("battle");
          window.location.hash = "#/battle";
        }}
        onLocalBattle={launchLocalBattle}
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
          onSettings={() => setSettingsOpen(true)}
        />
        <div className="app-shell__main">
          <AppHeader
            currentPage={
              page === "ref" && refPageId === "tools"
                ? "tools"
                : toHeaderPage(page, refPageId)
            }
            hasActiveBattle={Boolean(battleId) || dailyInProgress || towerInProgress}
            onOpenAccountHub={openAccountHub}
          />
          <MobileTabBar
            active={railActive}
            onSelect={handleRailSelect}
            onAccount={() => openAccountHub("overview")}
            onSettings={() => setSettingsOpen(true)}
          />
          <div className="app-shell__content" id="app-content">
            <main className="app-shell__body">
              <div className="app-shell__frame">{content}</div>
            </main>
          </div>
        </div>
      </div>
      <AccountModal />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenAccount={() => openAccountHub("overview")}
      />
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
