import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import type { BootstrapError, CacheStatus } from "../hooks/useBootstrap";
import type { ImagePreloadState } from "../hooks/useImagePreload";
import { useAccount } from "../store/account";
import { JourneysCard } from "../components/JourneysCard";
import { HomeDashboard } from "../components/landing/HomeDashboard";

/**
 * Home entry screen.
 *
 * The page owns account/data wiring only; the dashboard itself lives in
 * `components/landing/HomeDashboard`, so its structure and status copy can be
 * tested without mounting the app or the data bootstrap.
 */
export function LandingPage({
  catalog,
  status,
  error,
  onRetry,
  onStart,
  onLocalBattle,
  onDaily,
  onTower,
}: {
  catalog: PokedexCatalog | null;
  backendOnline?: boolean;
  status: CacheStatus;
  error: BootstrapError | null;
  imagePreload?: ImagePreloadState;
  onRetry: () => void;
  onStart: () => void;
  onOpenPokedex?: () => void;
  onLocalBattle?: () => void;
  onDaily?: () => void;
  onTower?: () => void;
}) {
  const { t } = useTranslation();
  const { account, trainerStats, openModal } = useAccount();
  const loading = !error && !catalog && (status.status === "NOT_STARTED" || status.status === "INITIALIZING");

  const handleOpenAccount = () => {
    if (account) {
      window.location.hash = "#/account/overview";
    } else {
      openModal();
    }
  };

  return (
    <div className="home-hub-page">
      <HomeDashboard
        account={account}
        stats={trainerStats}
        catalog={catalog}
        loading={loading}
        offline={Boolean(error)}
        loadingStep={status.step}
        loadingTotal={status.total_steps}
        onStart={onStart}
        onLocalBattle={onLocalBattle}
        onDaily={onDaily}
        onTower={onTower}
        onOpenAccount={handleOpenAccount}
        onRetry={onRetry}
      />
      <section className="home-hub__journeys" aria-label={t("landing.journeyKicker")}>
        <JourneysCard />
      </section>
      <footer className="home-hub__footer">{t("landing.footer")}</footer>
    </div>
  );
}
