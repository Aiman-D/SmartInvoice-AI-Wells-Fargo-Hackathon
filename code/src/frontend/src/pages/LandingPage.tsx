import React, { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Navbar, NAV_LINKS, type AuthMode, type NavSection } from '../components/landing/Navbar';
import { LivePreview, type LandingTelemetry } from '../components/landing/LivePreview';
import { Controls, HowItWorks, Outcomes, ResultsRow } from '../components/landing/LandingSections';
import { AuthModal } from '../components/landing/AuthModal';

export const LandingPage: React.FC = () => {
  const prefersReducedMotion = useReducedMotion();
  const { user, health, enterWorkspace } = useApp();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const authModalOpen = pathname === '/login' || pathname === '/signup';
  const authMode: AuthMode = pathname === '/signup' ? 'register' : 'login';
  const [activeSection, setActiveSection] = useState<NavSection>('overview');

  const [telemetryData, setTelemetryData] = useState<{
    loading: boolean;
    totalCases: number;
    stpRate: number | null;
    samplesCount: number;
    confidenceThreshold: number | null;
    liveCase: any | null;
  }>({
    loading: true,
    totalCases: 0,
    stpRate: null,
    samplesCount: 0,
    confidenceThreshold: null,
    liveCase: null,
  });

  // Single shared telemetry fetch for the entire landing page (no redundant API requests)
  useEffect(() => {
    if (health.checking) return;
    if (!health.connected) {
      setTelemetryData((prev) => ({ ...prev, loading: false, liveCase: null }));
      return;
    }

    let active = true;
    const loadTelemetry = async () => {
      try {
        const [dashboard, cases, samples, arch] = await Promise.all([
          invoiceApi.dashboard().catch(() => null),
          invoiceApi.cases().catch(() => []),
          invoiceApi.samples().catch(() => []),
          invoiceApi.opsArchitecture().catch(() => null),
        ]);
        if (!active) return;

        const caseList = Array.isArray(cases) ? cases : [];
        const featured =
          caseList.find((c) => c.status === 'exception' || c.status === 'pending_approval') ||
          caseList[0] ||
          null;

        setTelemetryData({
          loading: false,
          totalCases: typeof dashboard?.total === 'number' ? dashboard.total : caseList.length,
          stpRate: typeof dashboard?.stp_rate === 'number' ? dashboard.stp_rate : null,
          samplesCount: Array.isArray(samples) ? samples.length : 0,
          confidenceThreshold:
            typeof arch?.settings?.confidence_threshold === 'number'
              ? arch.settings.confidence_threshold
              : null,
          liveCase: featured,
        });
      } catch {
        if (!active) return;
        setTelemetryData((prev) => ({ ...prev, loading: false }));
      }
    };

    loadTelemetry();
    return () => {
      active = false;
    };
  }, [health.checking, health.connected]);

  // Keep top navbar indicator synced cleanly when scrolling manually
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const ids: NavSection[] = NAV_LINKS.map((l) => l.id);
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (!elements.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveSection(visible[0].target.id as NavSection);
        }
      },
      { rootMargin: '-25% 0px -45% 0px', threshold: [0.15, 0.4, 0.7] }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const telemetry: LandingTelemetry = {
    loading: health.checking || telemetryData.loading,
    connected: health.connected,
    aiProvider: health.aiProvider || 'unknown',
    latencyMs: typeof health.latencyMs === 'number' ? health.latencyMs : null,
    totalCases: telemetryData.totalCases,
    stpRate: telemetryData.stpRate,
    samplesCount: telemetryData.samplesCount,
    confidenceThreshold: telemetryData.confidenceThreshold,
    liveCase: telemetryData.liveCase,
    features: health.features || {},
  };

  const openAuth = (mode: AuthMode) => {
    navigate(mode === 'register' ? '/signup' : '/login');
  };

  const goToSection = (section: NavSection) => {
    setActiveSection(section);
    document.getElementById(section)?.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <Navbar onOpenAuth={openAuth} activeSection={activeSection} onNavigateSection={goToSection} />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-14 px-4 py-10 md:px-8 md:py-12">
        <section id="overview" aria-labelledby="overview-title" className="scroll-mt-20 space-y-8">
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="pt-2">
              <div className="eyebrow mb-2">Accounts payable · Invoice validation</div>
              <h1 id="overview-title" className="text-3xl font-semibold tracking-tight text-ink md:text-4xl">
                Pay the invoices the evidence supports. Send the rest to a person.
              </h1>
              <p className="mt-4 max-w-2xl text-base text-ink-2">
                SmartInvoice AI checks each vendor invoice for bank facilities work, such as safe-deposit box servicing
                and lock replacement, against its work order. Safe invoices get a SAP payment request. Everything else
                goes to the right person with the evidence attached.
              </p>
              <ul className="mt-5 grid max-w-2xl gap-2 text-sm text-ink-2 sm:grid-cols-3">
                <li className="border-l-2 border-accent pl-3">
                  <span className="font-medium text-ink">AI reads.</span> Scans, notes and reworded lines.
                </li>
                <li className="border-l-2 border-accent pl-3">
                  <span className="font-medium text-ink">Rules decide.</span> 28 checks, one of four outcomes.
                </li>
                <li className="border-l-2 border-accent pl-3">
                  <span className="font-medium text-ink">People approve.</span> Every exception and large amount.
                </li>
              </ul>
              <div className="mt-7 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => (user ? enterWorkspace() : openAuth('login'))}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-accent bg-accent px-4 text-sm font-medium text-white transition-colors hover:border-accent-hover hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 focus-visible:ring-offset-1"
                >
                  {user ? 'Open workspace' : 'Sign in'} <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => goToSection('how')}
                  className="inline-flex h-10 items-center justify-center rounded-md border border-line-strong bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 focus-visible:ring-offset-1"
                >
                  See how it works
                </button>
              </div>
              {!user && (
                <p className="mt-3 text-xs text-ink-3">
                  Demo accounts for each role are on the sign-in screen.
                </p>
              )}
            </div>
            <LivePreview telemetry={telemetry} />
          </div>
          <ResultsRow />
        </section>

        <HowItWorks />
        <Outcomes />
        <Controls telemetry={telemetry} />
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-ink-3 sm:flex-row sm:items-center sm:justify-between md:px-8">
          <span className="font-medium text-ink">SmartInvoice AI</span>
          <span>Code&apos;IT&apos;On 2026 · Use case UC05 · Team T21 · Synthetic data only</span>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        initialMode={authMode}
        onClose={() => navigate('/')}
        onModeChange={(mode) => navigate(mode === 'register' ? '/signup' : '/login', { replace: true })}
      />
    </div>
  );
};

export default LandingPage;
