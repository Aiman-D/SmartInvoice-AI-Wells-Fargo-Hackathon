import React, { useEffect } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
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

export default function App() {
  const { activeTab, domainConfig, user, activeRole, roleConfig, showLanding } = useApp();
  const mustLogin = FEATURES.AUTH && FEATURES.REQUIRE_LOGIN && !user;

  useEffect(() => {
    if (showLanding || mustLogin) {
      document.title = 'SmartInvoice AI — Intelligent Invoice Validation & Payment Automation';
    } else if (domainConfig?.appName) {
      const page = pageMeta(activeTab).label;
      document.title = `${page} · ${domainConfig.appName}`;
    }
  }, [domainConfig?.appName, roleConfig.portalTitle, showLanding, mustLogin, activeTab]);

  if (showLanding || mustLogin) {
    return (
      <MotionConfig reducedMotion="user">
        <LandingPage />
        <ToastContainer />
      </MotionConfig>
    );
  }

  const can = (tabId) => !FEATURES.RBAC_VIEWS || roleConfig.allowedTabs.includes(tabId);

  return (
    <MotionConfig reducedMotion="user">
      <AppShell>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={activeTab} {...pageTransition}>
            {activeRole === 'user' && activeTab === 'processor-dashboard' && <ProcessorDashboardPage />}
            {activeRole === 'company' && activeTab === 'approver-dashboard' && <ApproverDashboardPage />}
            {activeRole === 'admin' && activeTab === 'admin-dashboard' && <AdminDashboardPage />}

            {can('invoice-process') && activeTab === 'invoice-process' && <ProcessInvoicePage />}
            {can('invoice-case') && activeTab === 'invoice-case' && <CaseDetailPage />}
            {can('invoice-exceptions') && activeTab === 'invoice-exceptions' && <ExceptionQueuePage />}
            {can('invoice-attack') && activeTab === 'invoice-attack' && <AttackPage />}
            {can('invoice-integrations') && activeTab === 'invoice-integrations' && <IntegrationsPage />}
            {can('invoice-scale') && activeTab === 'invoice-scale' && <ScalePage />}
            {can('invoice-dial') && activeTab === 'invoice-dial' && <AutomationDialPage />}
            {can('invoice-controls') && activeTab === 'invoice-controls' && <ControlsAuditPage />}
            {can('invoice-eval') && activeTab === 'invoice-eval' && <EvaluationPage />}
          </motion.div>
        </AnimatePresence>
      </AppShell>
      {FEATURES.AI_COPILOT && (
        <AiChatDrawer
          contextSummary={`Role: ${activeRole}, Active view: ${activeTab}, Domain: ${domainConfig.domainLabel}`}
        />
      )}
      {FEATURES.AUTH && <AuthModal forceOpen={mustLogin} />}
      <ToastContainer />
    </MotionConfig>
  );
}
