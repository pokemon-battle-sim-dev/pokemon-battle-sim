import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/fredoka";
import "./i18n";
import "./theme";
import App from "./App";
import "./styles/global.css";
import "./styles/themes.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
