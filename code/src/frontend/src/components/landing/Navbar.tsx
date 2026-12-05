import React, { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Menu, X, ArrowUpRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export type AuthMode = 'signin' | 'login' | 'register';
export type NavSection = 'overview' | 'capabilities' | 'security';

interface NavbarProps {
  onOpenAuth: (mode: AuthMode) => void;
  activeSection?: NavSection;
  onNavigateSection?: (section: NavSection) => void;
}

const NAV_LINKS: { label: string; id: NavSection; href: string }[] = [
  { label: 'Overview', id: 'overview', href: '#overview' },
  { label: 'Capabilities', id: 'capabilities', href: '#capabilities' },
  { label: 'Security', id: 'security', href: '#security' },
];

export const Navbar: React.FC<NavbarProps> = ({
  onOpenAuth,
  activeSection = 'overview',
  onNavigateSection,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const { user, enterWorkspace } = useApp();

  const handleNavClick = (section: NavSection, href: string) => {
    setMobileOpen(false);
    if (onNavigateSection) {
      onNavigateSection(section);
      return;
    }
    const target = document.querySelector(href);
    if (target) {
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  return (
    <header className="relative z-30 w-full">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <nav
          aria-label="Primary Navigation"
          className="flex h-20 items-center justify-between border-b border-slate-900/[0.07]"
        >
          {/* Brand */}
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              handleNavClick('overview', '#overview');
            }}
            className="group flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 shadow-sm transition-transform duration-200 group-hover:scale-[1.03]">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
                <path
                  d="M6 6.5C6 5.4 6.9 4.5 8 4.5h5.8c.45 0 .88.18 1.2.5l2.5 2.5c.32.32.5.75.5 1.2V17.5c0 1.1-.9 2-2 2H8c-1.1 0-2-.9-2-2v-11Z"
                  stroke="#0F172A"
                  strokeWidth="1.6"
                />
                <path
                  d="M9 12.5l2 2 4-4.2"
                  stroke="#0284C7"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <span className="text-[15px] font-semibold tracking-tight text-slate-900">
              SmartInvoice AI
            </span>
          </a>

          {/* Desktop Navigation & Actions */}
          <div className="hidden items-center gap-7 md:flex">
            <div className="flex items-center gap-6">
              {NAV_LINKS.map((link) => {
                const isActive = activeSection === link.id;
                return (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={(e) => {
                      e.preventDefault();
                      handleNavClick(link.id, link.href);
                    }}
                    className={`relative py-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40 rounded ${
                      isActive ? 'text-slate-950' : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {link.label}
                    {isActive && (
                      <motion.span
                        layoutId="header-nav-underline"
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 380, damping: 30 }
                        }
                        className="absolute inset-x-0 -bottom-0.5 h-[1.5px] rounded-full bg-sky-700"
                      />
                    )}
                  </a>
                );
              })}
            </div>

            <div className="h-4 w-px bg-slate-900/10" aria-hidden="true" />

            <div className="flex items-center gap-3">
              {user ? (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="px-2 py-1 text-[13px] font-medium text-slate-600 transition-colors hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40 rounded"
                  >
                    Account
                  </button>
                  <motion.button
                    type="button"
                    whileHover={prefersReducedMotion ? undefined : { y: -1 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                    onClick={enterWorkspace}
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-1.5 text-[13px] font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40"
                  >
                    <span>Open Workspace</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </motion.button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="px-2 py-1 text-[13px] font-medium text-slate-600 transition-colors hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40 rounded"
                  >
                    Sign In
                  </button>
                  <motion.button
                    type="button"
                    whileHover={prefersReducedMotion ? undefined : { y: -1 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                    onClick={() => onOpenAuth('register')}
                    className="rounded-full border border-slate-900/15 bg-white/85 px-4 py-1.5 text-[13px] font-medium text-slate-900 shadow-sm backdrop-blur-sm transition-colors hover:border-slate-900/30 hover:bg-slate-900 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600/40"
                  >
                    Create Account
                  </motion.button>
                </>
              )}
            </div>
          </div>

          {/* Mobile Menu Trigger */}
          <button
            type="button"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/12 bg-white/80 text-slate-700 transition-colors hover:bg-white md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </nav>

        {/* Mobile Dropdown */}
        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="glass-light mt-2 rounded-2xl border border-slate-900/10 p-3 md:hidden"
            >
              <div className="flex flex-col gap-1">
                {NAV_LINKS.map((link) => {
                  const isActive = activeSection === link.id;
                  return (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={(e) => {
                        e.preventDefault();
                        handleNavClick(link.id, link.href);
                      }}
                      className={`rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-slate-900/[0.06] text-slate-950'
                          : 'text-slate-700 hover:bg-slate-900/[0.04] hover:text-slate-950'
                      }`}
                    >
                      {link.label}
                    </a>
                  );
                })}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-900/[0.07] pt-3">
                {user ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        onOpenAuth('login');
                      }}
                      className="rounded-full border border-slate-900/12 bg-white py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      Account
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        enterWorkspace();
                      }}
                      className="rounded-full bg-slate-900 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800"
                    >
                      Open Workspace
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        onOpenAuth('login');
                      }}
                      className="rounded-full border border-slate-900/12 bg-white py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        onOpenAuth('register');
                      }}
                      className="rounded-full bg-slate-900 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800"
                    >
                      Create Account
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
};
