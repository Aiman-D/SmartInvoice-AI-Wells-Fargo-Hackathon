import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Menu, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export type AuthMode = 'signin' | 'login' | 'register';
export type NavSection = 'overview' | 'platform' | 'features';

interface NavbarProps {
  onOpenAuth: (mode: AuthMode) => void;
  activeSection?: NavSection;
  onNavigateSection: (section: NavSection) => void;
}

export const NAV_LINKS: { label: string; id: NavSection }[] = [
  { label: 'Overview', id: 'overview' },
  { label: 'Platform', id: 'platform' },
  { label: 'Features', id: 'features' },
];

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E35B4F]/60 focus-visible:ring-offset-2';

export const Navbar: React.FC<NavbarProps> = ({ onOpenAuth, activeSection = 'overview', onNavigateSection }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { user, enterWorkspace, domainConfig } = useApp();
  const appName = domainConfig?.appName || 'SmartInvoice AI';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Over the navy hero the bar is transparent; once scrolled it becomes a light frosted bar.
  const light = scrolled || mobileOpen;

  const go = (section: NavSection) => {
    setMobileOpen(false);
    onNavigateSection(section);
  };

  const secondary = `inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-all duration-200 ${FOCUS} ${
    light
      ? 'text-[#0B1F3A] ring-1 ring-[#0B1F3A]/15 hover:bg-[#0B1F3A]/5 focus-visible:ring-offset-white'
      : 'text-white/90 ring-1 ring-white/25 hover:bg-white/10 hover:text-white focus-visible:ring-offset-[#0B1F3A]'
  }`;
  const primary = `group inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#B3261E] px-4 text-[13px] font-semibold text-white shadow-[0_6px_20px_-6px_rgba(179,38,30,0.7)] transition-all duration-200 hover:-translate-y-px hover:bg-[#9E2019] hover:shadow-[0_10px_24px_-8px_rgba(179,38,30,0.8)] ${FOCUS} ${
    light ? 'focus-visible:ring-offset-white' : 'focus-visible:ring-offset-[#0B1F3A]'
  }`;
  const arrow = <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />;

  const actions = user ? (
    <>
      <button type="button" onClick={() => onOpenAuth('login')} className={secondary}>
        Account
      </button>
      <button type="button" onClick={enterWorkspace} className={primary}>
        Open workspace {arrow}
      </button>
    </>
  ) : (
    <>
      <button type="button" onClick={() => onOpenAuth('login')} className={secondary}>
        Log in
      </button>
      <button type="button" onClick={() => onOpenAuth('register')} className={primary}>
        Get started {arrow}
      </button>
    </>
  );

  return (
    <header
      className={`fixed inset-x-0 top-0 z-40 transition-all duration-300 ${
        light
          ? 'border-b border-[#0B1F3A]/10 bg-[#FAF8F4]/85 shadow-[0_8px_30px_-12px_rgba(11,31,58,0.18)] backdrop-blur-xl'
          : 'border-b border-transparent bg-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 md:px-8">
        <button
          type="button"
          onClick={() => go('overview')}
          className={`flex items-center gap-2.5 rounded-lg ${FOCUS}`}
          aria-label={`${appName} home`}
        >
          <span className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-[#13294B] to-[#071426] ring-1 ring-white/15">
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#D33B30]" />
            <span className="font-['Newsreader'] text-[17px] font-medium italic leading-none text-white">S</span>
          </span>
          <span className={`text-[15px] font-semibold tracking-tight transition-colors ${light ? 'text-[#0B1F3A]' : 'text-white'}`}>
            {appName.replace(/\s*AI$/, '')}
            {/AI$/.test(appName) && <span className={light ? ' text-[#B3261E]' : ' text-[#F08A80]'}> AI</span>}
          </span>
        </button>

        <nav
          aria-label="Sections"
          className={`hidden items-center gap-1 rounded-full p-1 lg:flex ${
            light ? 'bg-[#0B1F3A]/[0.04] ring-1 ring-[#0B1F3A]/[0.06]' : 'bg-white/[0.06] ring-1 ring-white/10'
          }`}
        >
          {NAV_LINKS.map((link) => {
            const active = activeSection === link.id;
            return (
              <a
                key={link.id}
                href={`#${link.id}`}
                aria-current={active ? 'true' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  go(link.id);
                }}
                className={`relative rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200 ${FOCUS} ${
                  light
                    ? active
                      ? 'text-[#0B1F3A]'
                      : 'text-[#475061] hover:text-[#0B1F3A]'
                    : active
                    ? 'text-[#0B1F3A]'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-pill"
                    className={`absolute inset-0 rounded-full ${light ? 'bg-white shadow-[0_1px_3px_rgba(11,31,58,0.15)]' : 'bg-white'}`}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative">{link.label}</span>
              </a>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">{actions}</div>

        <button
          type="button"
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors lg:hidden ${FOCUS} ${
            light ? 'text-[#0B1F3A] ring-1 ring-[#0B1F3A]/15 hover:bg-[#0B1F3A]/5' : 'text-white ring-1 ring-white/25 hover:bg-white/10'
          }`}
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      <AnimatePresence initial={false}>
        {mobileOpen && (
          <motion.div
            key="mobile-nav"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-[#0B1F3A]/10 lg:hidden"
          >
            <div className="px-4 pb-5 pt-3">
              <nav aria-label="Sections" className="space-y-1">
                {NAV_LINKS.map((link, i) => (
                  <motion.a
                    key={link.id}
                    href={`#${link.id}`}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.04 * i }}
                    onClick={(e) => {
                      e.preventDefault();
                      go(link.id);
                    }}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-3 text-[15px] font-medium ${FOCUS} ${
                      activeSection === link.id ? 'bg-[#0B1F3A] text-white' : 'text-[#0B1F3A] hover:bg-[#0B1F3A]/5'
                    }`}
                  >
                    {link.label}
                    <ArrowRight className="h-4 w-4 opacity-50" />
                  </motion.a>
                ))}
              </nav>
              <div className="mt-4 flex gap-2 border-t border-[#0B1F3A]/10 pt-4 [&>button]:h-11 [&>button]:flex-1">{actions}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
