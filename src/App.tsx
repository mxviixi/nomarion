import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./components/Shell";
import { FinanceLayout } from "./components/FinanceLayout";
import { BrandMark } from "./components/BrandMark";
import { RoutePlaceholder } from "./components/RoutePlaceholder";
import {
  importNotes,
  importTravel,
  scheduleNotesPreload,
} from "./lib/routePreload";
import { useAuth } from "./lib/auth";
import { HouseholdProvider } from "./lib/households";
import { isConfigured } from "./lib/supabase";
import { AdminPage } from "./pages/AdminPage";
import { AuthPage, PasswordUpdatePage } from "./pages/AuthPage";
import { AppPage, Dashboard } from "./pages/Dashboard";
import { InvitePage } from "./pages/InvitePage";
import { AccountPage } from "./pages/AccountPage";
import { FinancePreview, HouseholdFinancePage } from "./pages/FinancePage";
const RecurringFinancePage = lazy(() => import("./pages/RecurringFinancePage"));
const RecurringFinancePreview = import.meta.env.DEV
  ? lazy(() => import("./pages/RecurringFinancePreview"))
  : null;
import { ThemeToggle } from "./components/ThemeToggle";
import { AIChatPage } from "./pages/AIChatPage";
import { AIBillingPage } from "./pages/AIBillingPage";
const TravelPage = lazy(() =>
  importTravel().then((m) => ({ default: m.TravelPage })),
);
const TravelPreview =
  import.meta.env.MODE === "ios-demo" || import.meta.env.DEV
    ? lazy(() =>
        import("./pages/TravelPage").then((m) => ({
          default: m.TravelPreview,
        })),
      )
    : null;
function TravelRoute({ preview = false }: { preview?: boolean }) {
  return (
    <Suspense fallback={<RoutePlaceholder label="Loading Travel" />}>
      {preview && TravelPreview ? <TravelPreview /> : <TravelPage />}
    </Suspense>
  );
}
const NotesPage = lazy(() =>
  importNotes().then((module) => ({ default: module.NotesPage })),
);
const NotesPreview =
  import.meta.env.MODE === "ios-demo" || import.meta.env.DEV
    ? lazy(() =>
        import("./pages/NotesPreview").then((module) => ({
          default: module.NotesPreview,
        })),
      )
    : null;
function NotesRoute({ preview = false }: { preview?: boolean }) {
  return (
    <Suspense
      fallback={<RoutePlaceholder label="Loading Notes" variant="list" />}
    >
      {preview && NotesPreview ? <NotesPreview /> : <NotesPage />}
    </Suspense>
  );
}

import { HomePage } from "./pages/HomePage";
import { HomePreview } from "./pages/HomePreview";
import { AIPreview } from "./pages/AIPreview";
import { HealthPreview } from "./pages/HealthPreview";
import { HealthPage } from "./pages/HealthPage";
import { PublicInformationPage } from "./pages/PublicInformationPage";
import { publicInformation } from "./lib/publicInformation";
import {
  LocalAdd,
  LocalDemoFrame,
  LocalLife,
  ConnectedMobileFrame,
} from "./pages/LocalDemo";
import { LocalToday } from "./pages/LocalToday";
import { LocalSettings } from "./pages/LocalSettings";
import { LocalInformation } from "./pages/LocalInformation";
import { FitnessPage, FitnessPreview } from "./pages/FitnessPage";
import { LifePage } from "./pages/LifePage";
import { LocalDemoProvider } from "./lib/localDemo";
import { isConnectedNativeBuild } from "./lib/nativeRuntime";
import { ConnectedAgendaProvider } from "./lib/connectedAgendaReact";
import {
  ConnectedAdd,
  ConnectedInformation,
  ConnectedLife,
  ConnectedToday,
  ConnectedYou,
} from "./pages/ConnectedMobile";
export default function App() {
  const { user, status } = useAuth();
  const location = useLocation();
  useEffect(() => scheduleNotesPreload(), []);
  if (import.meta.env.MODE === "ios-demo")
    return (
      <LocalDemoProvider>
        <LocalDemoFrame>
          <Routes>
            <Route path="/" element={<LocalToday />} />
            <Route path="/local/life" element={<LocalLife />} />
            <Route path="/local/add" element={<LocalAdd />} />
            <Route
              path="/local/home/:section?/:recordId?"
              element={<HomePreview />}
            />
            <Route
              path="/local/notes/:noteId?"
              element={<NotesRoute preview />}
            />
            <Route path="/local/settings" element={<LocalSettings />} />
            <Route
              path="/local/settings/:pageId"
              element={<LocalInformation />}
            />
            <Route
              path="/local/finance"
              element={<FinanceLayout mode="demo" />}
            >
              <Route index element={<FinancePreview />} />
            </Route>
            <Route path="/local/health/*" element={<HealthPreview />} />
            <Route path="/local/fitness" element={<FitnessPreview />} />
            <Route path="/local/travel" element={<TravelRoute preview />} />
            <Route path="/local/ai" element={<AIPreview />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </LocalDemoFrame>
      </LocalDemoProvider>
    );
  const publicPage = publicInformation.find(
    (page) => page.path === location.pathname.replace(/\/$/, ""),
  );
  if (publicPage) return <PublicInformationPage page={publicPage} />;
  if (import.meta.env.DEV && location.pathname.startsWith("/local/home"))
    return (
      <Routes>
        <Route
          path="/local/home/:section?/:recordId?"
          element={<HomePreview />}
        />
      </Routes>
    );
  if (import.meta.env.DEV && location.pathname.startsWith("/local/notes"))
    return (
      <Routes>
        <Route path="/local/notes/:noteId?" element={<NotesRoute preview />} />
      </Routes>
    );
  if (import.meta.env.DEV && location.pathname === "/local/ai")
    return <AIPreview />;
  if (
    RecurringFinancePreview &&
    (location.pathname === "/local/finance" ||
      location.pathname === "/local/finance/recurring")
  )
    return (
      <Routes>
        <Route path="/local/finance" element={<FinanceLayout mode="preview" />}>
          <Route index element={<FinancePreview />} />
          <Route
            path="recurring"
            element={
              <Suspense
                fallback={
                  <RoutePlaceholder label="Loading recurring transactions" />
                }
              >
                <RecurringFinancePreview />
              </Suspense>
            }
          />
        </Route>
      </Routes>
    );
  if (import.meta.env.DEV && location.pathname.startsWith("/local/health"))
    return <HealthPreview />;
  if (import.meta.env.DEV && location.pathname === "/local/fitness")
    return <FitnessPreview />;
  if (import.meta.env.DEV && location.pathname === "/local/travel")
    return <TravelRoute preview />;
  if (!isConfigured) return <Setup />;
  return (
    <Routes>
      <Route
        path="/auth"
        element={
          status === "loading" ? (
            <AuthPage />
          ) : user ? (
            <Navigate
              to={sessionStorage.getItem("nomarion-return-to") ?? "/"}
            />
          ) : (
            <AuthPage />
          )
        }
      />
      <Route path="/auth/update-password" element={<PasswordUpdatePage />} />
      <Route
        path="/auth/callback"
        element={
          status === "loading" ? (
            <AuthPage />
          ) : (
            <Navigate
              to={
                user
                  ? (sessionStorage.getItem("nomarion-return-to") ?? "/")
                  : "/auth"
              }
              replace
            />
          )
        }
      />
      <Route
        path="/invite/:token"
        element={
          status === "loading" ? (
            <PendingProtectedApp />
          ) : user ? (
            <HouseholdProvider>
              <InvitePage />
            </HouseholdProvider>
          ) : (
            <InviteSignIn />
          )
        }
      />
      <Route
        path="/*"
        element={
          status === "loading" ? (
            <PendingProtectedApp />
          ) : user ? (
            <HouseholdProvider>
              <ConnectedAgendaProvider>
                {isConnectedNativeBuild ? (
                  <ConnectedMobileFrame>
                    <AuthenticatedRoutes mobile />
                  </ConnectedMobileFrame>
                ) : (
                  <Shell>
                    <AuthenticatedRoutes />
                  </Shell>
                )}
              </ConnectedAgendaProvider>
            </HouseholdProvider>
          ) : (
            <ProtectedSignIn />
          )
        }
      />
    </Routes>
  );
}

function PendingProtectedApp() {
  const content = (
    <RoutePlaceholder label="Restoring your session" variant="list" />
  );
  return (
    <HouseholdProvider>
      {isConnectedNativeBuild ? (
        <ConnectedMobileFrame>{content}</ConnectedMobileFrame>
      ) : (
        <Shell>{content}</Shell>
      )}
    </HouseholdProvider>
  );
}

function AuthenticatedRoutes({ mobile = false }: { mobile?: boolean }) {
  return (
    <Routes>
      <Route index element={mobile ? <ConnectedToday /> : <Dashboard />} />
      <Route path="life" element={mobile ? <ConnectedLife /> : <LifePage />} />
      <Route path="add" element={<ConnectedAdd />} />
      {mobile && <Route path="you" element={<ConnectedYou />} />}
      {mobile && (
        <Route path="you/:pageId" element={<ConnectedInformation />} />
      )}
      <Route path="apps/finance" element={<FinanceLayout />}>
        <Route index element={<HouseholdFinancePage />} />
        <Route
          path="recurring"
          element={
            <Suspense
              fallback={
                <RoutePlaceholder label="Loading recurring transactions" />
              }
            >
              <RecurringFinancePage />
            </Suspense>
          }
        />
      </Route>
      <Route path="apps/home/:section?/:recordId?" element={<HomePage />} />
      {import.meta.env.VITE_HEALTH_ENABLED === "true" && (
        <Route path="apps/health/:section?" element={<HealthPage />} />
      )}
      <Route path="apps/fitness" element={<FitnessPage />} />
      {import.meta.env.VITE_TRAVEL_ENABLED === "true" && (
        <Route path="apps/travel" element={<TravelRoute />} />
      )}
      <Route path="apps/:appId" element={<AppPage />} />
      <Route path="notes/:noteId?" element={<NotesRoute />} />
      <Route path="household" element={<AdminPage />} />
      <Route path="account" element={<AccountPage />} />
      <Route path="ai" element={<AIChatPage />} />
      <Route path="ai/billing" element={<AIBillingPage />} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}
function InviteSignIn() {
  const location = useLocation();
  sessionStorage.setItem("nomarion-return-to", location.pathname);
  return <Navigate to="/auth" replace />;
}
function ProtectedSignIn() {
  const location = useLocation();
  sessionStorage.setItem(
    "nomarion-return-to",
    `${location.pathname}${location.search}${location.hash}`,
  );
  return <Navigate to="/auth" replace />;
}
function Setup() {
  return (
    <main className="auth-wrap">
      <ThemeToggle compact className="page-theme-toggle" />
      <section className="auth-card">
        <BrandMark />
        <p className="eyebrow">SETUP REQUIRED</p>
        <h1>Connect your household.</h1>
        <p>
          Nomarion needs a Supabase project before sign-in can begin. Add{" "}
          <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>{" "}
          to <code>.env.local</code>, then restart the development server.
        </p>
      </section>
    </main>
  );
}
