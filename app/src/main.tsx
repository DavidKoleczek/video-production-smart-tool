import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./styles/index.css";
import App from "./App.tsx";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TooltipProvider } from "@/components/ui/tooltip";
import { loadSettings } from "@/features/settings/settings";
import { refreshWindowsApp } from "@/features/windows-app/windowsApp";
import { refreshWorkspaces } from "@/features/workspaces/workspaces";

// Before the page first paints, so it opens in the person's theme and layout, on the workspace the app shows.
await Promise.all([loadSettings(), refreshWorkspaces(), refreshWindowsApp()]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <ErrorBoundary what="The app" className="m-4">
        <App />
      </ErrorBoundary>
    </TooltipProvider>
  </StrictMode>,
);
