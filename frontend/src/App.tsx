import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BattlePage } from "./pages/BattlePage";
import { LandingPage } from "./pages/LandingPage";
import { LocalBattlePage } from "./pages/LocalBattlePage";
import { PokedexPage } from "./pages/PokedexPage";
import { TeamBuilderPage } from "./pages/TeamBuilderPage";
import { AccountPage } from "./pages/AccountPage";
import { useBootstrap } from "./hooks/useBootstrap";
import { useImagePreload } from "./hooks/useImagePreload";
import { TeamBuilderProvider, useTeamBuilder } from "./store/teamBuilder";
import { AccountProvider } from "./store/account";
import { AccountModal } from "./components/AccountModal";
import type { AccountHubTab } from "./components/account/AccountDropdown";
import { AppHeader, type HeaderPage } from "./components/AppHeader";
import { RefreshIcon, SwordsIcon } from "./components/Icons";

type Page = "landing" | "team" | "pokedex" | "battle" | "local" | "account";

function toHeaderPage(page: Page): HeaderPage {
  if (page === "battle" || page === "local") return "battle";
  if (page === "pokedex") return "pokedex";
  if (page === "landing") return "landing";
  if (page === "account") return "account";
  return "team";
}

function accountTabFromHash(): AccountHubTab | null {
  const m = window.location.hash.match(/^#\/account(?:\/(overview|teams|pokemon|history))?$/);
  if (!m) return null;
  return (m[1] as AccountHubTab) || "overview";
}

function battleIdFromHash(): string | null {
  const m = window.location.hash.match(/^#\/battle\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

function isLocalBattleHash(): boolean {
  return window.location.hash === "#/local-battle";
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
  const { catalog, backendOnline, status, error, retry } = useBootstrap();
  const imagePreload = useImagePreload(catalog);
  const { openNewBuilder } = useTeamBuilder();
  const [page, setPage] = useState<Page>(() =>
    battleIdFromHash()
      ? "battle"
      : isLocalBattleHash()
        ? "local"
        : accountTabFromHash()
          ? "account"
          : "landing"
  );
  const [accountTab, setAccountTab] = useState<AccountHubTab>(
    () => accountTabFromHash() ?? "overview"
  );
  const [battleId, setBattleId] = useState<string | null>(battleIdFromHash);

  useEffect(() => {
    const onHashChange = () => {
      if (isLocalBattleHash()) {
        setPage("local");
        return;
      }
      const acctTab = accountTabFromHash();
      if (acctTab) {
        setAccountTab(acctTab);
        setPage("account");
        return;
      }
      const id = battleIdFromHash();
      if (id) {
        setBattleId(id);
        setPage("battle");
      } else if (page === "battle" || page === "local" || page === "account") {
        setBattleId(null);
        setPage("team");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [page]);

  const openAccountHub = (tab: AccountHubTab) => {
    setAccountTab(tab);
    setPage("account");
    window.location.hash = `#/account/${tab}`;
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

  const exitBattle = () => {
    setBattleId(null);
    setPage(catalog ? "team" : "landing");
    window.location.hash = "";
  };

  const navigate = (target: HeaderPage) => {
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
    setPage("team");
    window.location.hash = "";
  };

  const buildFromPokedex = (species: string) => {
    openNewBuilder(species);
    setPage("team");
  };

  let content: JSX.Element;
  if (page === "local") {
    content = (
      <LocalBattlePage
        typeChart={catalog?.type_chart}
        onExit={exitBattle}
      />
    );
  } else if (page === "battle" && battleId) {
    content = (
      <BattlePage
        battleId={battleId}
        typeChart={catalog?.type_chart}
        onExit={exitBattle}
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
      />
    );
  } else if (page === "account") {
    content = (
      <AccountPage
        catalog={catalog}
        initialTab={accountTab}
        onTabChange={(tName) => {
          setAccountTab(tName);
          window.location.hash = `#/account/${tName}`;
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
      />
    );
  }

  return (
    <>
      <AppHeader
        currentPage={toHeaderPage(page)}
        hasActiveBattle={Boolean(battleId)}
        onNavigate={navigate}
        onOpenAccountHub={openAccountHub}
      />
      <AccountModal />
      {content}
    </>
  );
}
