import React, { useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export type AuthMode = 'signin' | 'login' | 'register';
export type NavSection = 'overview' | 'how' | 'outcomes' | 'controls';

interface NavbarProps {
  onOpenAuth: (mode: AuthMode) => void;
  activeSection?: NavSection;
  onNavigateSection: (section: NavSection) => void;
}

export const NAV_LINKS: { label: string; id: NavSection }[] = [
  { label: 'Overview', id: 'overview' },
  { label: 'How it works', id: 'how' },
  { label: 'Outcomes', id: 'outcomes' },
  { label: 'Controls', id: 'controls' },
];

// Same control styles as the workspace's Button component.
const BTN = 'inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 focus-visible:ring-offset-1';
const BTN_PRIMARY = `${BTN} border border-accent bg-accent text-white hover:border-accent-hover hover:bg-accent-hover`;
const BTN_SECONDARY = `${BTN} border border-line-strong bg-surface text-ink hover:bg-subtle`;

export const Navbar: React.FC<NavbarProps> = ({ onOpenAuth, activeSection = 'overview', onNavigateSection }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, enterWorkspace, domainConfig } = useApp();
  const appName = domainConfig?.appName || 'SmartInvoice AI';

  const go = (section: NavSection) => {
    setMobileOpen(false);
    onNavigateSection(section);
  };

  const actions = user ? (
    <>
      <button type="button" onClick={() => onOpenAuth('login')} className={BTN_SECONDARY}>
        Account
      </button>
      <button type="button" onClick={enterWorkspace} className={BTN_PRIMARY}>
        Open workspace <ArrowRight className="h-3.5 w-3.5" />
      </button>
    </>
  ) : (
    <>
      <button type="button" onClick={() => onOpenAuth('register')} className={BTN_SECONDARY}>
        Create account
      </button>
      <button type="button" onClick={() => onOpenAuth('login')} className={BTN_PRIMARY}>
        Sign in
      </button>
    </>
  );

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 md:px-8">
        <button
          type="button"
          onClick={() => go('overview')}
          className="flex items-center gap-2.5 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-xs font-bold text-white">
            {appName.charAt(0)}
          </span>
          <span className="text-sm font-semibold tracking-tight text-ink">{appName}</span>
        </button>

        <nav aria-label="Sections" className="hidden items-center gap-0.5 md:flex">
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
                className={`rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                  active ? 'bg-accent-soft font-medium text-accent-ink' : 'text-ink-2 hover:bg-subtle hover:text-ink'
                }`}
              >
                {link.label}
              </a>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">{actions}</div>

        <button
          type="button"
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line-strong bg-surface text-ink-2 hover:bg-subtle md:hidden"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-line px-4 py-3 md:hidden">
          <nav aria-label="Sections" className="space-y-0.5">
            {NAV_LINKS.map((link) => (
              <a
                key={link.id}
                href={`#${link.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  go(link.id);
                }}
                className={`block rounded-md px-2.5 py-2 text-sm ${
                  activeSection === link.id ? 'bg-accent-soft font-medium text-accent-ink' : 'text-ink-2 hover:bg-subtle'
                }`}
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="mt-3 flex gap-2 border-t border-line pt-3 [&>button]:flex-1">{actions}</div>
        </div>
      )}
    </header>
  );
};
