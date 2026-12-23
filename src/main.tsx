import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { NoteNavigationProvider } from "./lib/noteNavigation";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/newsreader/latin-400.css";
import "@fontsource/newsreader/latin-400-italic.css";
import { AuthProvider } from "./lib/auth";
import { ThemeProvider } from "./lib/theme";
import App from "./App";
import { ConnectedBuildBadge } from "./components/ConnectedBuildBadge";
import "./styles.css";
import { endPerformanceSpan, startPerformanceSpan } from "./lib/performance";
startPerformanceSpan("app-first-frame");
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <AuthProvider>
        <NoteNavigationProvider>
          <ConnectedBuildBadge />
          <App />
        </NoteNavigationProvider>
      </AuthProvider>
    ),
  },
]);
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <RouterProvider router={router} />
    </ThemeProvider>
  </React.StrictMode>,
);
requestAnimationFrame(() => endPerformanceSpan("app-first-frame"));
