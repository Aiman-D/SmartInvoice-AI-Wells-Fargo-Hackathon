import React from 'react';
import {
  LogIn,
  LogOut,
  Receipt,
  FilePlus2,
  AlertOctagon,
  ScrollText,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { FEATURES } from '../../config/features';
import { ROLES, ROLE_ORDER } from '../../config/roleConfig';
import { Button } from '../ui/Button';

export function Topbar() {
  const {
    health,
    mockMode,
    toggleMockMode,
    domainConfig,
    activeTab,
    setActiveTab,
    checkHealth,
    user,
    logout,
    setAuthModalOpen,
    activeRole,
    roleConfig,
    switchDemoRole,
  } = useApp();

  const allMobileTabs = [
    { id: 'invoice-dashboard', label: 'Invoices', icon: Receipt },
    { id: 'invoice-process', label: 'Process', icon: FilePlus2 },
    { id: 'invoice-exceptions', label: 'Exceptions', icon: AlertOctagon },
    { id: 'invoice-controls', label: 'Audit', icon: ScrollText },
  ];

  const mobileTabs = FEATURES.RBAC_VIEWS
    ? allMobileTabs.filter((t) => roleConfig.allowedTabs.includes(t.id))
    : allMobileTabs;

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="flex h-14 flex-wrap items-center justify-between gap-3 px-4 md:px-6">
        <div className="min-w-0 text-sm">
          <span className="font-medium text-ink">
            {FEATURES.RBAC_VIEWS ? roleConfig.portalTitle : domainConfig.appName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Demo role switcher — issues a real JWT per role */}
          {FEATURES.RBAC_VIEWS && (
            <div className="flex items-center gap-2" title="Demo: switch persona (issues a real JWT per role)">
              <span className="hidden text-xs text-ink-3 lg:inline">Viewing as</span>
              <div className="inline-flex rounded-md border border-line-strong bg-subtle p-0.5 text-xs">
                {ROLE_ORDER.map((rk) => {
                  const active = activeRole === rk;
                  return (
                    <button
                      key={rk}
                      onClick={() => switchDemoRole(rk)}
                      aria-pressed={active}
                      className={`rounded px-2.5 py-1 font-medium transition-colors ${
                        active ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {ROLES[rk].label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            onClick={checkHealth}
            title="Re-check API health"
            className="hidden items-center gap-1.5 text-xs text-ink-3 hover:text-ink xl:inline-flex"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${health.connected ? 'bg-ok' : 'bg-danger'}`} />
            {health.connected ? `Connected \u00b7 ${health.latencyMs}ms` : 'API offline'}
          </button>

          {FEATURES.OFFLINE_DEMO && (
          <button
            onClick={toggleMockMode}
            role="switch"
            aria-checked={mockMode}
            title="Use offline demo data instead of the live API"
            className="inline-flex items-center gap-2 text-xs text-ink-3 hover:text-ink"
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
              <div className="flex items-center gap-2 border-l border-line pl-3 text-xs">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-subtle text-2xs font-semibold text-ink-2">
                  {(user.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('')}
                </span>
                <span className="hidden max-w-[120px] truncate font-medium text-ink sm:inline">{user.name}</span>
                <button
                  onClick={logout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="rounded p-1 text-ink-3 hover:bg-subtle hover:text-ink"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setAuthModalOpen(true)}>
                <LogIn />
                <span className="hidden sm:inline">Sign in</span>
              </Button>
            ))}
        </div>
      </div>

      <div className="flex overflow-x-auto border-t border-line md:hidden">
        {mobileTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`flex min-w-[56px] flex-1 items-center justify-center gap-1 border-b-2 py-2.5 text-2xs font-medium ${
                active ? 'border-accent text-accent-ink' : 'border-transparent text-ink-3'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>
    </header>
  );
}
