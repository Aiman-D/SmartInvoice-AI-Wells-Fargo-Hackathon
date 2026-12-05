import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ChevronRight, Home, LogIn, LogOut, Menu } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { FEATURES } from '../../config/features';
import { pageMeta, ROLE_TONE } from '../../config/navigation';
import { currentCaseId } from '../invoice/shared';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Tooltip } from '../ui/Tooltip';
import { popover } from '../ui/motion';

const initials = (name) =>
  (name || '?')
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

export function Topbar({ onOpenMenu }) {
  const { health, mockMode, toggleMockMode, activeTab, setActiveTab, user, setAuthModalOpen, roleConfig } = useApp();

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur-md supports-[backdrop-filter]:bg-surface/75">
      <div className="flex h-16 items-center justify-between gap-3 px-4 md:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Open navigation"
            className="-ml-1.5 rounded-md p-2 text-ink-2 transition-colors hover:bg-subtle hover:text-ink focus-ring md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Breadcrumbs activeTab={activeTab} roleConfig={roleConfig} onHome={() => setActiveTab(roleConfig.homeTab)} />
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <HealthIndicator health={health} mockMode={mockMode} />

          {FEATURES.OFFLINE_DEMO && (
            <button
              type="button"
              onClick={toggleMockMode}
              role="switch"
              aria-checked={mockMode}
              title="Use offline demo data instead of the live API"
              className="inline-flex items-center gap-2 rounded-md px-1.5 py-1 text-xs text-ink-3 hover:text-ink focus-ring"
            >
              <span
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                  mockMode ? 'bg-warn' : 'bg-line-strong'
                }`}
              >
                <span
                  className={`h-3 w-3 rounded-full bg-white shadow transition-transform ${
                    mockMode ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span className={mockMode ? 'font-medium text-warn' : ''}>Offline demo</span>
            </button>
          )}

          {FEATURES.AUTH &&
            (user ? (
              <UserMenu />
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setAuthModalOpen(true)}>
                <LogIn />
                <span className="hidden sm:inline">Sign in</span>
              </Button>
            ))}
        </div>
      </div>
    </header>
  );
}

// Portal › Section › Page (› case id on the case page)
function Breadcrumbs({ activeTab, roleConfig, onHome }) {
  const [caseId, setCaseId] = useState(currentCaseId());
  useEffect(() => {
    const onHash = () => setCaseId(currentCaseId());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const meta = pageMeta(activeTab);
  const isHome = activeTab === roleConfig.homeTab;
  const crumbs = [];
  if (!isHome && meta.groupLabel) crumbs.push({ label: meta.groupLabel });
  crumbs.push({ label: meta.label, current: !(activeTab === 'invoice-case' && caseId) });
  if (activeTab === 'invoice-case' && caseId) crumbs.push({ label: caseId, current: true, mono: true });

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        <li className="hidden shrink-0 sm:block">
          <button
            type="button"
            onClick={onHome}
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-ink-3 transition-colors hover:bg-subtle hover:text-ink focus-ring"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">{roleConfig.portalTitle}</span>
          </button>
        </li>
        {crumbs.map((c, i) => (
          <li key={`${c.label}-${i}`} className={`flex min-w-0 items-center gap-1.5 ${i < crumbs.length - 1 ? 'hidden sm:flex' : ''}`}>
            <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-line-strong ${i === 0 ? 'hidden sm:block' : ''}`} aria-hidden="true" />
            <motion.span
              key={c.label}
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2 }}
              aria-current={c.current ? 'page' : undefined}
              className={`truncate ${c.current ? 'font-semibold text-ink' : 'text-ink-3'} ${c.mono ? 'font-mono text-[13px]' : ''}`}
            >
              {c.label}
            </motion.span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// Compact connection pill; details (latency, AI provider) in the tooltip.
function HealthIndicator({ health, mockMode }) {
  const { checkHealth } = useApp();
  const state = health.checking ? 'checking' : health.connected ? 'online' : 'offline';
  const styles = {
    online: { dot: 'bg-ok', text: 'text-ok', label: 'Live' },
    offline: { dot: 'bg-danger', text: 'text-danger', label: 'Offline' },
    checking: { dot: 'bg-warn', text: 'text-warn', label: 'Checking' },
  }[state];
  const detail = health.connected
    ? `API connected · ${health.latencyMs ?? '—'} ms · AI provider: ${mockMode ? 'mock' : health.aiProvider}. Click to re-check.`
    : state === 'checking'
    ? 'Checking the API…'
    : 'The API is not reachable. Click to re-check.';

  return (
    <Tooltip content={detail} placement="bottom-end">
      <button
        type="button"
        onClick={checkHealth}
        aria-label={detail}
        className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium shadow-xs transition-colors hover:border-line-strong focus-ring"
      >
        <span className="relative flex h-2 w-2">
          {state === 'online' && <span className={`absolute inline-flex h-full w-full animate-pulse-ring rounded-full ${styles.dot}`} />}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${styles.dot}`} />
        </span>
        <span className={`hidden sm:inline ${styles.text}`}>{styles.label}</span>
        {health.connected && typeof health.latencyMs === 'number' && (
          <span className="hidden font-mono text-2xs text-ink-3 lg:inline">{health.latencyMs} ms</span>
        )}
      </button>
    </Tooltip>
  );
}

function UserMenu() {
  const { user, logout, activeRole, roleConfig, exitToLanding } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const tone = ROLE_TONE[activeRole] || 'neutral';

  return (
    <div ref={ref} className="relative border-l border-line pl-2 sm:pl-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-1.5 transition-colors hover:bg-subtle focus-ring"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-avatar-gradient text-2xs font-semibold text-white shadow-xs ring-2 ring-surface">
          {initials(user.name)}
        </span>
        <span className="hidden min-w-0 text-left leading-tight sm:block">
          <span className="block max-w-[140px] truncate text-[13px] font-medium text-ink">{user.name}</span>
          <span className="block text-2xs text-ink-3">{roleConfig.label}</span>
        </span>
        <ChevronDown className={`hidden h-3.5 w-3.5 text-ink-3 transition-transform sm:block ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            {...popover}
            role="menu"
            className="absolute right-0 top-full z-40 mt-2 w-64 origin-top-right overflow-hidden rounded-xl border border-line bg-surface shadow-pop"
          >
            <div className="border-b border-line bg-subtle/60 px-4 py-3.5">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-avatar-gradient text-xs font-semibold text-white">
                  {initials(user.name)}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-ink">{user.name}</div>
                  <div className="truncate text-xs text-ink-3">{user.email}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge variant={tone} dot>
                  {roleConfig.label}
                </Badge>
                {user.org && <span className="truncate text-2xs text-ink-3">{user.org}</span>}
              </div>
            </div>
            <div className="p-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  exitToLanding();
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-subtle hover:text-ink focus-ring"
              >
                <Home className="h-4 w-4 text-ink-3" aria-hidden="true" /> Product overview
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  logout();
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] text-danger transition-colors hover:bg-danger-soft focus-ring"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
