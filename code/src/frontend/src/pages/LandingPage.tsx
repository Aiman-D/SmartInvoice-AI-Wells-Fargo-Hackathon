import React, { useEffect, useState } from 'react';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, BrainCircuit, Scale, Sparkles, UserCheck } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Navbar, type AuthMode, type NavSection } from '../components/landing/Navbar';
import { LivePreview, type LandingTelemetry } from '../components/landing/LivePreview';
import { FeatureStrip, fadeUp, stagger } from '../components/landing/LandingSections';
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
        // Prefer an open case whose invoice was actually read, so the preview shows real figures.
        const isOpen = (c: any) => c.status === 'exception' || c.status === 'pending_approval';
        const isReadable = (c: any) => c?.invoice?.fields?.total?.value != null;
        const featured =
          caseList.find((c) => isOpen(c) && isReadable(c)) ||
          caseList.find(isOpen) ||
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

  const getStarted = () => (user ? enterWorkspace() : openAuth('register'));
  const explore = () => openAuth('login');

  const TRUST: [React.ElementType, string][] = [
    [BrainCircuit, 'AI-assisted extraction'],
    [Scale, 'Rule-based decisions'],
    [UserCheck, 'Human-controlled approvals'],
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative isolate flex min-h-[100svh] flex-col overflow-x-clip bg-[#071426] text-white antialiased">
        {/* Background: two soft glows and a faint grid, all static apart from a slow drift */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_75%_10%,#1D3A6B_0%,transparent_65%)]" />
          <motion.div
            className="absolute -left-48 top-1/3 h-[560px] w-[560px] rounded-full bg-[#1E4A8A]/30 blur-[130px]"
            animate={{ x: [0, 40, 0] }}
            transition={{ duration: 20, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.div
            className="absolute right-[8%] top-[18%] h-[380px] w-[380px] rounded-full bg-[#B3261E]/20 blur-[120px]"
            animate={{ opacity: [0.7, 1, 0.7] }}
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
          />
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                'linear-gradient(rgba(255,255,255,0.7) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.7) 1px, transparent 1px)',
              backgroundSize: '64px 64px',
              maskImage: 'radial-gradient(ellipse 70% 65% at 50% 35%, black 15%, transparent 75%)',
              WebkitMaskImage: 'radial-gradient(ellipse 70% 65% at 50% 35%, black 15%, transparent 75%)',
            }}
          />
        </div>

        <Navbar onOpenAuth={openAuth} activeSection={activeSection} onNavigateSection={goToSection} />

        <main className="flex flex-1 flex-col">
          <section
            id="overview"
            aria-labelledby="overview-title"
            className="mx-auto grid w-full max-w-[1440px] flex-1 scroll-mt-20 grid-cols-1 items-center gap-10 px-4 pb-8 pt-24 md:px-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-14 lg:pb-3 lg:pt-[76px] xl:gap-20 xl:px-12"
          >
            <motion.div initial="hidden" animate="show" variants={stagger(0.09, 0.05)} className="max-w-2xl">
              <motion.div
                variants={fadeUp}
                className="inline-flex items-center gap-2 rounded-full bg-white/[0.07] py-1 pl-1 pr-3.5 text-xs font-medium text-white/80 ring-1 ring-white/15 backdrop-blur"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#B3261E]">
                  <Sparkles className="h-3 w-3 text-white" />
                </span>
                AI-powered invoice intelligence
              </motion.div>

              <motion.h1
                variants={fadeUp}
                id="overview-title"
                className="mt-5 font-['Newsreader'] text-[40px] font-medium leading-[1.03] tracking-[-0.015em] sm:text-[52px] lg:mt-6 lg:text-[clamp(2.9rem,3.9vw,4.6rem)]"
              >
                Intelligent Invoice Verification.{' '}
                <span className="bg-gradient-to-r from-[#F5B5AE] via-[#F08A80] to-[#E35B4F] bg-clip-text italic text-transparent">
                  Controlled Payments.
                </span>
              </motion.h1>

              <motion.p variants={fadeUp} className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/70 lg:text-base xl:text-lg">
                SmartInvoice AI extracts invoice data from PDFs and scans, validates every line against its work order and
                contract, identifies discrepancies with 28 deterministic checks, and routes each exception to the right
                person with the evidence attached.
              </motion.p>

              <motion.div variants={fadeUp} className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={getStarted}
                  className="group relative inline-flex h-12 items-center justify-center gap-2 overflow-hidden rounded-full bg-[#B3261E] px-7 text-sm font-semibold text-white shadow-[0_14px_34px_-10px_rgba(179,38,30,0.8)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#9E2019] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F08A80] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071426]"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-white/20 transition-transform duration-700 group-hover:translate-x-[300%]"
                  />
                  {user ? 'Open workspace' : 'Get Started'}
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                </button>
                <button
                  type="button"
                  onClick={explore}
                  className="inline-flex h-12 items-center justify-center rounded-full px-7 text-sm font-semibold text-white ring-1 ring-white/25 transition-all duration-200 hover:bg-white/10 hover:ring-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  {user ? 'Account' : 'Explore Platform'}
                </button>
              </motion.div>
              {!user && (
                <motion.p variants={fadeUp} className="mt-3 text-xs text-white/45">
                  Demo accounts for each role are on the sign-in screen.
                </motion.p>
              )}

              <motion.ul
                variants={fadeUp}
                className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 pt-4 text-[13px] text-white/70"
              >
                {TRUST.map(([Icon, label]) => (
                  <li key={label} className="flex items-center gap-2">
                    <Icon className="h-4 w-4 text-[#F08A80]" strokeWidth={1.8} />
                    {label}
                  </li>
                ))}
              </motion.ul>
            </motion.div>

            <motion.div
              id="platform"
              initial={{ opacity: 0, y: 30, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.9, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="relative mx-auto w-full max-w-[460px] scroll-mt-24 lg:mr-0 xl:max-w-[500px]"
            >
              <div
                aria-hidden="true"
                className="absolute -inset-6 -z-10 rounded-[32px] bg-gradient-to-br from-[#1E4A8A]/45 via-transparent to-[#B3261E]/30 blur-2xl"
              />
              <motion.div
                animate={prefersReducedMotion ? undefined : { y: [0, -6, 0] }}
                transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
              >
                <LivePreview telemetry={telemetry} />
              </motion.div>
            </motion.div>
          </section>

          <section id="features" aria-label="Key features" className="mx-auto w-full max-w-[1440px] scroll-mt-20 px-4 pb-4 md:px-8 xl:px-12">
            <FeatureStrip />
            <p className="mt-3 text-center text-2xs text-white/40">
              Code&apos;IT&apos;On 2026 · Use case UC05 · Team T21 · Synthetic data only
            </p>
          </section>
        </main>

        <AuthModal
          open={authModalOpen}
          initialMode={authMode}
          onClose={() => navigate('/')}
          onModeChange={(mode) => navigate(mode === 'register' ? '/signup' : '/login', { replace: true })}
        />
      </div>
    </MotionConfig>
  );
};

export default LandingPage;
