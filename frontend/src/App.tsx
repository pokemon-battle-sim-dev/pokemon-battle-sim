import { useEffect, useState } from "react";
import { BattlePage } from "./pages/BattlePage";
import { LandingPage } from "./pages/LandingPage";
import { LocalBattlePage } from "./pages/LocalBattlePage";
import { PokedexPage } from "./pages/PokedexPage";
import { TeamBuilderPage } from "./pages/TeamBuilderPage";
import { useBootstrap } from "./hooks/useBootstrap";
import { useImagePreload } from "./hooks/useImagePreload";
import { TeamBuilderProvider, useTeamBuilder } from "./store/teamBuilder";
import { AppHeader, type HeaderPage } from "./components/AppHeader";

type Page = "landing" | "team" | "pokedex" | "battle" | "local";

function toHeaderPage(page: Page): HeaderPage {
  if (page === "battle") return "battle";
  if (page === "landing") return "landing";
  return "team";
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
    <TeamBuilderProvider>
      <AppInner />
    </TeamBuilderProvider>
  );
}

function AppInner() {
  const { catalog, status, error, retry } = useBootstrap();
  const imagePreload = useImagePreload(catalog);
  const { openNewBuilder } = useTeamBuilder();
  const [page, setPage] = useState<Page>(() =>
    battleIdFromHash() ? "battle" : isLocalBattleHash() ? "local" : "landing"
  );
  const [battleId, setBattleId] = useState<string | null>(battleIdFromHash);

  useEffect(() => {
    const onHashChange = () => {
      if (isLocalBattleHash()) {
        setPage("local");
        return;
      }
      const id = battleIdFromHash();
      if (id) {
        setBattleId(id);
        setPage("battle");
      } else if (page === "battle" || page === "local") {
        setBattleId(null);
        setPage("team");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [page]);

  const startBattle = (id: string) => {
    setBattleId(id);
    setPage("battle");
    window.location.hash = `#/battle/${id}`;
  };

  const exitBattle = () => {
    setBattleId(null);
    setPage("team");
    window.location.hash = "";
  };

  const navigate = (target: HeaderPage) => {
    if (target === "battle") {
      // Battle requires an active battle id; fall through to team if none.
      if (battleId) {
        setPage("battle");
        return;
      }
      setPage("team");
      window.location.hash = "";
      return;
    }
    if (target === "landing") {
      setBattleId(null);
      setPage("landing");
      window.location.hash = "";
      return;
    }
    // team
    setPage("team");
    window.location.hash = "";
  };

  const buildFromPokedex = (species: string) => {
    openNewBuilder(species);
    setPage("team");
  };

  let content: JSX.Element;
  if (page === "local") {
    content = <LocalBattlePage onExit={exitBattle} />;
  } else if (page === "battle" && battleId) {
    content = <BattlePage battleId={battleId} onExit={exitBattle} />;
  } else if (page === "landing") {
    content = (
      <LandingPage
        catalog={catalog}
        status={status}
        error={error}
        imagePreload={imagePreload}
        onRetry={retry}
        onStart={() => setPage("team")}
        onLocalBattle={() => {
          setPage("local");
          window.location.hash = "#/local-battle";
        }}
      />
    );
  } else if (page === "pokedex" && catalog) {
    content = (
      <PokedexPage catalog={catalog} onBack={() => setPage("team")} onBuild={buildFromPokedex} />
    );
  } else {
    content = (
      <TeamBuilderPage
        catalog={catalog}
        catalogError={error ? `${error.banner} ${error.detail}` : null}
        onOpenPokedex={() => setPage("pokedex")}
        onStartBattle={startBattle}
      />
    );
  }

  return (
    <>
      <AppHeader currentPage={toHeaderPage(page)} onNavigate={navigate} />
      {content}
    </>
  );
}
