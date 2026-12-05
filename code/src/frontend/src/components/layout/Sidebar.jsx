import React from 'react';
import { motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { pathFor } from '../../config/routes';
import { useApp } from '../../context/AppContext';
import { FEATURES } from '../../config/features';
import { navGroupsForRole } from '../../config/navigation';
import { BrandLockup } from './BrandMark';

// Navigation content shared by the desktop sidebar and the mobile drawer.
// `instance` keeps the sliding active-indicator animations of the two copies independent.
export function SidebarContent({ instance = 'desktop', onNavigate }) {
  const { activeTab, domainConfig, roleConfig, exitToLanding } = useApp();
  const groups = navGroupsForRole(roleConfig.allowedTabs, FEATURES.RBAC_VIEWS);
  // Case detail is not a sidebar item, so nothing is highlighted while it is open (the breadcrumb shows it).
  const highlighted = activeTab === 'invoice-case' ? null : activeTab;

  return (
    <div className="relative flex h-full flex-col bg-navy-gradient text-navy-200">
      {/* soft brand glow at the top of the frame */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-48 opacity-70"
        style={{ background: 'radial-gradient(120% 80% at 0% 0%, rgba(59,108,240,0.22) 0%, rgba(14,124,123,0.08) 45%, transparent 70%)' }}
        aria-hidden="true"
      />

      <button
        type="button"
        onClick={() => {
          exitToLanding();
          onNavigate?.();
        }}
        title="Back to SmartInvoice overview"
        className="relative flex h-16 w-full shrink-0 items-center px-5 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/30"
      >
        <BrandLockup appName={domainConfig.appName} tagline="Accounts payable automation" />
      </button>

      <div className="relative mx-4 mb-2 flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-secondary shadow-[0_0_8px_rgba(14,124,123,0.9)]" aria-hidden="true" />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-2xs font-medium text-navy-100">{roleConfig.portalTitle}</span>
          <span className="block truncate text-[10px] text-navy-400">{roleConfig.label}</span>
        </span>
      </div>

      <nav className="scrollbar-dark relative flex-1 space-y-5 overflow-y-auto px-3 py-3" aria-label="Main">
        {groups.map((group) => (
          <div key={group.id}>
            <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-navy-400">{group.label}</div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = highlighted === item.id;
                return (
                  <li key={item.id}>
                    <Link
                      to={pathFor(item.id)}
                      onClick={() => onNavigate?.()}
                      aria-current={active ? 'page' : undefined}
                      className={`group relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 ${
                        active ? 'font-medium text-white' : 'text-navy-200 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={`nav-active-${instance}`}
                          className="absolute inset-0 rounded-md bg-gradient-to-r from-accent/35 via-accent/20 to-accent/5 ring-1 ring-inset ring-white/10"
                          transition={{ type: 'spring', stiffness: 480, damping: 40 }}
                        >
                          <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-[#6E95FF] shadow-[0_0_10px_rgba(110,149,255,0.9)]" />
                        </motion.span>
                      )}
                      <Icon
                        className={`relative h-4 w-4 shrink-0 transition-colors ${active ? 'text-[#9DB8FF]' : 'text-navy-400 group-hover:text-navy-100'}`}
                        aria-hidden="true"
                      />
                      <span className="relative truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <SystemStatus />
    </div>
  );
}

// Real backend health from /api/health: connection, latency and AI provider. Click to re-check.
function SystemStatus() {
  const { health, mockMode, checkHealth } = useApp();
  const state = health.checking ? 'checking' : health.connected ? 'online' : 'offline';
  const dot = { online: 'bg-[#2ECC85]', offline: 'bg-danger', checking: 'bg-warn' }[state];
  const label = { online: 'API connected', offline: 'API offline', checking: 'Checking API…' }[state];

  return (
    <div className="relative border-t border-white/[0.07] p-3">
      <button
        type="button"
        onClick={checkHealth}
        title="Re-check backend health"
        className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {state === 'online' && <span className={`absolute inline-flex h-full w-full animate-pulse-ring rounded-full ${dot}`} />}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${dot}`} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-navy-100">{label}</span>
          <span className="block truncate font-mono text-[10px] text-navy-400">
            {health.connected && typeof health.latencyMs === 'number' ? `${health.latencyMs} ms` : '—'} · AI{' '}
            {mockMode ? 'mock' : health.aiProvider}
          </span>
        </span>
        <RefreshCw className="h-3.5 w-3.5 shrink-0 text-navy-500 transition-colors group-hover:text-navy-200" aria-hidden="true" />
      </button>
    </div>
  );
}

// Desktop sidebar (md and up). The mobile drawer lives in AppShell.
export function Sidebar() {
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-navy-800 md:block">
      <SidebarContent instance="desktop" />
    </aside>
  );
}
