import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthProvider";
import { ToastProvider } from "./ui/ToastProvider";
import "./styles.css";
import "./navigation.css";
import "./integrations.css";
import "./factupapa-premium.css";
// Legacy structural refinements kept while the stylesheets are consolidated.
// The current product palette is applied by financial-blue.css below.
import "./verde-tinta.css";
import "./premium-dashboard.css";
import "./purchase-flow.css";
import "./more-page-refinement.css";
import "./expenses-page-refinement.css";
import "./mobile-login-fix.css";
// Authoritative palette and interaction layer; keep this import last.
import "./financial-blue.css";
import "./reference-redesign.css";
// Consolidated visual system: the final, semantic product layer.
import "./visual-system.css";
// Narrow fixes requested from real iPhone usage; must stay after the product layer.
import "./mobile-usability-fixes.css";
import "./partner-nav.css";
import "./gestoria.css";
import "./workspace.css";
import "./dialogs.css";
import "./tablet-layout.css";
import "./portal/portal.css";
import "./motion.css";
import "./balance-card.css";
import "./ui-polish.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 15_000, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);