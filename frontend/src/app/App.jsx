import { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { AppRoutes } from "./routes";
import { ErrorBoundary } from "./ErrorBoundary";
import { queryClient } from "./queryClient";
import { ToastViewport } from "../components/feedback/ToastViewport";
import { useAuthStore } from "../store/authStore";
import { keepSessionFresh, setUnauthorizedHandler } from "../services/apiClient";

export function App() {
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const logout = useAuthStore((s) => s.logout);
  const signedIn = useAuthStore((s) => Boolean(s.user) && !s.user.isDemo);

  useEffect(() => {
    if (!signedIn) return undefined;
    keepSessionFresh();
    const timer = setInterval(keepSessionFresh, 60 * 1000);
    document.addEventListener("visibilitychange", keepSessionFresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", keepSessionFresh); };
  }, [signedIn]);

  useEffect(() => {
    bootstrap();
    setUnauthorizedHandler(() => {
      if (useAuthStore.getState().user) logout();
    });
  }, [bootstrap, logout]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ErrorBoundary>
          <AppRoutes />
        </ErrorBoundary>
        <ToastViewport />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
