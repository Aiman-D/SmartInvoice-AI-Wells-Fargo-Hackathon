import React, { useEffect } from 'react';
import { useApp } from './context/AppContext';
import { FEATURES } from './config/features';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { ToastContainer } from './components/ui/ToastContainer';
import { AiChatDrawer } from './components/features/AiChatDrawer';
import { AuthModal } from './components/features/AuthModal';
import { InvoiceDashboardPage } from './pages/InvoiceDashboardPage';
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
  const { activeTab, domainConfig, user, activeRole, showLanding } = useApp();
  const mustLogin = FEATURES.AUTH && FEATURES.REQUIRE_LOGIN && !user;

  useEffect(() => {
    if (showLanding || mustLogin) {
      document.title = 'SmartInvoice AI — Intelligent Invoice Validation & Payment Automation';
    } else if (domainConfig?.appName) {
      document.title = domainConfig.appName;
    }
  }, [domainConfig?.appName, showLanding, mustLogin]);

  if (showLanding || mustLogin) {
    return (
      <>
        <LandingPage />
        <ToastContainer />
      </>
    );
  }

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <Sidebar />
      <div className="flex flex-1 flex-col min-w-0">
        <Topbar />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8 md:py-8">
          {activeTab === 'invoice-dashboard' && <InvoiceDashboardPage />}
          {activeTab === 'invoice-process' && <ProcessInvoicePage />}
          {activeTab === 'invoice-case' && <CaseDetailPage />}
          {activeTab === 'invoice-exceptions' && <ExceptionQueuePage />}
          {activeTab === 'invoice-attack' && <AttackPage />}
          {activeTab === 'invoice-integrations' && <IntegrationsPage />}
          {activeTab === 'invoice-scale' && <ScalePage />}
          {activeTab === 'invoice-dial' && <AutomationDialPage />}
          {activeTab === 'invoice-controls' && <ControlsAuditPage />}
          {activeTab === 'invoice-eval' && <EvaluationPage />}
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
