import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/fredoka";
import "./i18n";
import "./theme";
import App from "./App";
import "./styles/global.css";
import "./styles/themes.css";
import "./styles/polish.css";
import "./styles/arena.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

const isViteDevServer = window.location.port === "5173";
if (!isViteDevServer && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
