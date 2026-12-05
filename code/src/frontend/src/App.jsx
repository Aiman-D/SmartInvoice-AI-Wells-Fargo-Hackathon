import React, { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ROUTES } from './config/routes';
import { useApp } from './context/AppContext';
import { FEATURES } from './config/features';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { ToastContainer } from './components/ui/ToastContainer';
import { AiChatDrawer } from './components/features/AiChatDrawer';
import { AuthModal } from './components/features/AuthModal';
import { ProcessorDashboardPage } from './pages/ProcessorDashboardPage';
import { ApproverDashboardPage } from './pages/ApproverDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { ProcessInvoicePage } from './pages/ProcessInvoicePage';
import { CaseDetailPage } from './pages/CaseDetailPage';
import { ExceptionQueuePage } from './pages/ExceptionQueuePage';
import { AttackPage } from './pages/AttackPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { EvaluationPage } from './pages/EvaluationPage';
import { ScalePage } from './pages/ScalePage';
import { AutomationDialPage } from './pages/AutomationDialPage';
import { ControlsAuditPage } from './pages/ControlsAuditPage';
import LandingPage from './pages/LandingPage';

// One dashboard per role, all served at /dashboard
const DASHBOARDS = {
  user: ProcessorDashboardPage,
  company: ApproverDashboardPage,
  admin: AdminDashboardPage,
};

function RoleDashboard() {
  const { activeRole } = useApp();
  const Page = DASHBOARDS[activeRole] || ProcessorDashboardPage;
  return <Page />;
}

const PAGES = {
  'invoice-dashboard': RoleDashboard,
  'invoice-process': ProcessInvoicePage,
  'invoice-case': CaseDetailPage,
  'invoice-exceptions': ExceptionQueuePage,
  'invoice-attack': AttackPage,
  'invoice-integrations': IntegrationsPage,
  'invoice-scale': ScalePage,
  'invoice-dial': AutomationDialPage,
  'invoice-controls': ControlsAuditPage,
  'invoice-eval': EvaluationPage,
};

// "/" is the public homepage; /login and /signup are the same page with the sign-in window open.
const PUBLIC_PATHS = ['/', '/login', '/signup'];

export default function App() {
  const { activeTab, domainConfig, user, activeRole, roleConfig, authReady } = useApp();
  const { pathname } = useLocation();
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const mustLogin = FEATURES.AUTH && FEATURES.REQUIRE_LOGIN && !user;

  useEffect(() => {
    if (isPublic) {
      document.title = 'SmartInvoice AI — Intelligent Invoice Validation & Payment Automation';
    } else if (domainConfig?.appName) {
      document.title = `${domainConfig.appName} · ${roleConfig.portalTitle}`;
    }
  }, [domainConfig?.appName, roleConfig.portalTitle, isPublic]);

  if (isPublic) {
    return (
      <>
        <LandingPage />
        <ToastContainer />
      </>
    );
  }

  if (!activeTab) return <Navigate to="/" replace />;
  if (!authReady) return null;
  if (mustLogin) return <Navigate to="/login" replace state={{ from: pathname }} />;
  if (FEATURES.RBAC_VIEWS && !roleConfig.allowedTabs.includes(activeTab)) {
    return <Navigate to={ROUTES['invoice-dashboard']} replace />;
  }

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <Sidebar />
      <div className="flex flex-1 flex-col min-w-0">
        <Topbar />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8 md:py-8">
          <Routes>
            {Object.entries(PAGES).map(([tab, Page]) => (
              <Route key={tab} path={ROUTES[tab]} element={<Page key={pathname} />} />
            ))}
          </Routes>
        </main>
      </div>
      {FEATURES.AI_COPILOT && (
        <AiChatDrawer
          contextSummary={`Role: ${activeRole}, Active view: ${activeTab}, Domain: ${domainConfig.domainLabel}`}
        />
      )}
      {FEATURES.AUTH && <AuthModal />}
      <ToastContainer />
    </div>
  );
}
