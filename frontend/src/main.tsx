// First: carry settings saved under the old name over (#258), before any
// store reads its saved value at import.
import "./migrateStorageNames";
// Second: new install or existing user, for the show_graph tab's notice
// (#856), decided before this launch's stores save anything.
import "./stores/showGraphTabStore";
// Third, the same for the ⚙ Settings button's one-time note (#936).
import "./stores/settingsButtonStore";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
// The palette first: index.css and every component read its tokens (#1302).
import "./styles/palette.css";
import "./index.css";
import { useUIStore } from "./stores/uiStore";
import { syncDeveloperModeWithMacApp } from "./utils/macAppSettings";
import { installBusyFetch } from "./stores/busyStore";
import { adoptRecordedDefaultOnce } from "./utils/narration";
import { takePageSecretFromUrl } from "./utils/pageSecret";

// The assistant's page secret (#381), from the one-time link the server
// printed: into this tab's sessionStorage, and out of the address bar, before
// anything else reads the address.
takePageSecretFromUrl();

// A system voice chosen before the recorded voices gives way, once, to the
// recorded default (#159).
adoptRecordedDefaultOnce();

// Every backend request the user causes shows the wheel of patience once it
// runs past the threshold (#38).
installBusyFetch();

// Inside the Mac app, developer mode is kept by the app (PsyNeuView-MacApp#200);
// in a browser this does nothing.
syncDeveloperModeWithMacApp({
  get: () => useUIStore.getState().developerMode,
  set: (on) => useUIStore.getState().setDeveloperMode(on),
  subscribe: (listener) =>
    useUIStore.subscribe((s, prev) => {
      if (s.developerMode !== prev.developerMode) listener(s.developerMode);
    }),
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
