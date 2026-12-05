import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Shield } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { WaterRippleCanvas } from '../components/landing/WaterRippleCanvas';
import { Navbar, type AuthMode, type NavSection } from '../components/landing/Navbar';
import { PhonePreview, type LandingTelemetry } from '../components/landing/PhonePreview';
import { TrustIndicators } from '../components/landing/TrustIndicators';
import { AuthModal } from '../components/landing/AuthModal';

const SECTION_ORDER: Record<NavSection, number> = {
  overview: 0,
  capabilities: 1,
  security: 2,
};

export const LandingPage: React.FC = () => {
  const prefersReducedMotion = useReducedMotion();
  const { user, health, enterWorkspace } = useApp();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const authModalOpen = pathname === '/login' || pathname === '/signup';
  const authMode: AuthMode = pathname === '/signup' ? 'register' : 'login';
  const [highlightedStage, setHighlightedStage] = useState<number | undefined>(undefined);
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [flipState, setFlipState] = useState<{
    section: NavSection;
    dir: 1 | -1;
    count: number;
  } | null>(null);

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
    const ids: NavSection[] = ['overview', 'capabilities', 'security'];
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

  const handleNavigateSection = (section: NavSection) => {
    const prevIdx = SECTION_ORDER[activeSection];
    const nextIdx = SECTION_ORDER[section];
    const dir: 1 | -1 = nextIdx >= prevIdx ? 1 : -1;

    setActiveSection(section);
    setFlipState((prev) => ({
      section,
      dir,
      count: (prev?.count ?? 0) + 1,
    }));

    const el = document.querySelector(`#${section}`);
    if (el) {
      el.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  const handleExploreHowItWorks = () => {
    setHighlightedStage(1);
    handleNavigateSection('capabilities');
  };

  const overviewFlipKey =
    flipState?.section === 'overview' ? `ov-${flipState.count}` : 'ov-static';
  const overviewDir = flipState?.dir ?? -1;

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden text-[#0F172A]">
      {/* Signature Light Water Ripple Canvas */}
      <WaterRippleCanvas />

      {/* Minimal Top Navigation */}
      <Navbar
        onOpenAuth={openAuth}
        activeSection={activeSection}
        onNavigateSection={handleNavigateSection}
      />

      {/* Main Content */}
      <main className="relative z-10 flex-1">
        {/* Editorial Hero Section */}
        <section
          id="overview"
          style={{ perspective: 1400 }}
          className="mx-auto w-full max-w-6xl px-5 pb-12 pt-10 sm:px-8 md:pt-14 lg:pb-16 lg:pt-16"
        >
          <motion.div
            key={overviewFlipKey}
            initial={
              !prefersReducedMotion && flipState?.section === 'overview'
                ? {
                    opacity: 0.75,
                    rotateY: overviewDir * 6,
                    x: overviewDir * 14,
                    transformPerspective: 1400,
                  }
                : false
            }
            animate={{ opacity: 1, rotateY: 0, x: 0 }}
            transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
            style={{
              transformOrigin: overviewDir > 0 ? 'left center' : 'right center',
              transformStyle: 'preserve-3d',
            }}
            className="flex flex-col items-center justify-between gap-12 lg:flex-row lg:gap-16"
          >
            {/* Left Editorial Column */}
            <motion.div
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-xl text-center lg:text-left"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
                Invoice Validation &amp; Payment Control
              </p>

              <h1 className="font-editorial mt-4 text-[38px] font-normal leading-[1.08] tracking-[-0.02em] text-slate-950 sm:text-[50px] lg:text-[56px]">
                Intelligent Invoice Validation.{' '}
                <span className="italic text-slate-800">Payments You Can Trust.</span>
              </h1>

              <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-slate-600 sm:text-base mx-auto lg:mx-0">
                Automate invoice processing with evidence-backed AI, deterministic validation, and
                human-controlled payment decisions.
              </p>

              {/* Clean Pill CTAs */}
              <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
                <motion.button
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { y: -1.5 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                  onClick={() => (user ? enterWorkspace() : openAuth('login'))}
                  className="group inline-flex w-full items-center justify-center gap-2 rounded-full bg-slate-900 px-6 py-3 text-[13px] font-medium text-white shadow-[0_10px_24px_-8px_rgba(15,23,42,0.4)] transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40 sm:w-auto"
                >
                  <span>{user ? 'Open Workspace' : 'Access Platform'}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { y: -1.5 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                  onClick={handleExploreHowItWorks}
                  className="inline-flex w-full items-center justify-center rounded-full border border-slate-900/15 bg-white/80 px-5 py-3 text-[13px] font-medium text-slate-700 backdrop-blur-sm transition-colors hover:border-slate-900/30 hover:bg-white hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40 sm:w-auto"
                >
                  Explore How It Works
                </motion.button>
              </div>

              <p className="mt-6 text-[11px] text-slate-400">
                Move or click across the canvas to ripple the surface.
              </p>
            </motion.div>

            {/* Right Smartphone-Inspired Preview */}
            <div className="w-full max-w-[380px] shrink-0 lg:w-auto">
              <PhonePreview activeStageIndex={highlightedStage} telemetry={telemetry} />
            </div>
          </motion.div>
        </section>

        {/* Three Product Principles & Security Assurance */}
        <TrustIndicators flipState={flipState} telemetry={telemetry} />
      </main>

      {/* Minimal Security-Focused Footer */}
      <footer className="relative z-10 border-t border-slate-900/[0.08] bg-white/50 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-5 text-center sm:flex-row sm:px-8 sm:text-left">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Shield className="h-3.5 w-3.5 text-sky-700" />
            <span>SmartInvoice AI</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Deterministic validation · Rule-based payment authorization · Explainable audit trails
          </p>
        </div>
      </footer>

      {/* Floating Frosted-Glass Authentication Modal */}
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
