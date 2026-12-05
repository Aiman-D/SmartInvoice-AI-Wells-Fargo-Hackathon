import React, { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { ROUTES } from './config/routes';
import { useApp } from './context/AppContext';
import { FEATURES } from './config/features';
import { pageMeta } from './config/navigation';
import { AppShell } from './components/layout/AppShell';
import { ToastContainer } from './components/ui/ToastContainer';
import { pageTransition } from './components/ui/motion';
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
  const location = useLocation();
  const { pathname } = location;
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const mustLogin = FEATURES.AUTH && FEATURES.REQUIRE_LOGIN && !user;

  useEffect(() => {
    if (isPublic) {
      document.title = 'SmartInvoice AI — Intelligent Invoice Validation & Payment Automation';
    } else if (domainConfig?.appName) {
      document.title = `${pageMeta(activeTab).label} · ${domainConfig.appName}`;
    }
  }, [domainConfig?.appName, roleConfig.portalTitle, isPublic, activeTab]);

  if (isPublic) {
    return (
      <MotionConfig reducedMotion="user">
        <LandingPage />
        <ToastContainer />
      </MotionConfig>
    );
  }

  if (!activeTab) return <Navigate to="/" replace />;
  if (!authReady) return null;
  if (mustLogin) return <Navigate to="/login" replace state={{ from: pathname }} />;
  if (FEATURES.RBAC_VIEWS && !roleConfig.allowedTabs.includes(activeTab)) {
    return <Navigate to={ROUTES['invoice-dashboard']} replace />;
  }

  return (
    <MotionConfig reducedMotion="user">
      <AppShell>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={pathname} {...pageTransition}>
            <Routes location={location}>
              {Object.entries(PAGES).map(([tab, Page]) => (
                <Route key={tab} path={ROUTES[tab]} element={<Page key={pathname} />} />
              ))}
            </Routes>
          </motion.div>
        </AnimatePresence>
      </AppShell>
      {FEATURES.AI_COPILOT && (
        <AiChatDrawer
          contextSummary={`Role: ${activeRole}, Active view: ${activeTab}, Domain: ${domainConfig.domainLabel}`}
        />
      )}
      {FEATURES.AUTH && <AuthModal />}
      <ToastContainer />
    </MotionConfig>
  );
}
