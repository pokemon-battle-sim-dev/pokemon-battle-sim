// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import { useEffect, useState } from "react";
import { BattlePage } from "./pages/BattlePage";
import { LandingPage } from "./pages/LandingPage";
import { PokedexPage } from "./pages/PokedexPage";
import { TeamBuilderPage } from "./pages/TeamBuilderPage";
import { useBootstrap } from "./hooks/useBootstrap";
import { useImagePreload } from "./hooks/useImagePreload";
import { TeamBuilderProvider, useTeamBuilder } from "./store/teamBuilder";

type Page = "landing" | "team" | "pokedex" | "battle";

function battleIdFromHash(): string | null {
  const m = window.location.hash.match(/^#\/battle\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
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
  const [page, setPage] = useState<Page>(() => (battleIdFromHash() ? "battle" : "landing"));
  const [battleId, setBattleId] = useState<string | null>(battleIdFromHash);

  useEffect(() => {
    const onHashChange = () => {
      const id = battleIdFromHash();
      if (id) {
        setBattleId(id);
        setPage("battle");
      } else if (page === "battle") {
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

  const buildFromPokedex = (species: string) => {
    openNewBuilder(species);
    setPage("team");
  };

  if (page === "battle" && battleId) {
    return <BattlePage battleId={battleId} onExit={exitBattle} />;
  }

  if (page === "landing") {
    return (
      <LandingPage
        catalog={catalog}
        status={status}
        error={error}
        imagePreload={imagePreload}
        onRetry={retry}
        onStart={() => setPage("team")}
      />
    );
  }

  if (page === "pokedex" && catalog) {
    return (
      <PokedexPage catalog={catalog} onBack={() => setPage("team")} onBuild={buildFromPokedex} />
    );
  }

  return (
    <TeamBuilderPage
      catalog={catalog}
      catalogError={error ? `${error.banner} ${error.detail}` : null}
      onOpenPokedex={() => setPage("pokedex")}
      onStartBattle={startBattle}
    />
  );
}
