import React from "react";
import ReactDOM from "react-dom/client";
import "./i18n";
import "./theme";
import App from "./App";
import "./styles/global.css";
import "./styles/polish.css";
import "./styles/arena.css";
import "./styles/responsive.css";
import "./styles/design-upgrade.css";
import "./styles/typechart.css";
import "./styles/mascot.css";
import "./styles/onboarding.css";
import "./styles/brandintro.css";
import "./styles/journeys.css";
// Design-system foundation: Tailwind layers + token overrides + self-hosted
// fonts. Imported LAST so the new tokens win over the legacy Deep-Sea Naval
// palette without touching the 4.5k lines that still read the old var names.
import "./index.css";
// Theme palettes come after the foundation so each theme can override both the
// new --color-* tokens and the legacy variable aliases with one data-theme flip.
import "./styles/themes.css";
import "./styles/interactions.css";
import "./styles/fonts.css";
// App shell density + rail/dock geometry. Imported last so its root density
// (15.264px at the default UI scale) wins over the foundation's 100% root.
import "./styles/shell.css";
// Page-level restyle layer (Landing, Pokédex, Team Builder, Daily, Account,
// Battle). Imported last so it wins over the legacy per-view stylesheets.
import "./styles/pages.css";
// Battle chrome v2: toolbar + battlefield become one match card with
// token-only surfaces, compact controls and a single-screen console.
import "./styles/arena-v2.css";
// Art polish layer (WP17): dotted page canvas, pastel icon chips and the
// sticker lip on every primary CTA, loaded after all view stylesheets.
import "./styles/art-polish.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Register Service Worker on ALL origins (including local dev port 5173) so
// cached Pokémon images and /data/catalog.json stay served offline. `sw.js`
// only intercepts static data/media prefixes and never touches Vite HMR or /api/.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
      })
      .catch(() => undefined);
  });
}
