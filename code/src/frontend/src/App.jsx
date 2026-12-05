import React, { useEffect } from 'react';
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

export default function App() {
  const { activeTab, domainConfig, user, activeRole, roleConfig, showLanding } = useApp();
  const mustLogin = FEATURES.AUTH && FEATURES.REQUIRE_LOGIN && !user;

  useEffect(() => {
    if (showLanding || mustLogin) {
      document.title = 'SmartInvoice AI — Intelligent Invoice Validation & Payment Automation';
    } else if (domainConfig?.appName) {
      document.title = `${domainConfig.appName} · ${roleConfig.portalTitle}`;
    }
  }, [domainConfig?.appName, roleConfig.portalTitle, showLanding, mustLogin]);

  if (showLanding || mustLogin) {
    return (
      <>
        <LandingPage />
        <ToastContainer />
      </>
    );
  }

  const can = (tabId) => !FEATURES.RBAC_VIEWS || roleConfig.allowedTabs.includes(tabId);

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <Sidebar />
      <div className="flex flex-1 flex-col min-w-0">
        <Topbar />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8 md:py-8">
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
        </main>
      </div>
      {FEATURES.AI_COPILOT && (
        <AiChatDrawer
          contextSummary={`Role: ${activeRole}, Active view: ${activeTab}, Domain: ${domainConfig.domainLabel}`}
        />
      )}
      {FEATURES.AUTH && <AuthModal forceOpen={mustLogin} />}
      <ToastContainer />
    </div>
  );
}
