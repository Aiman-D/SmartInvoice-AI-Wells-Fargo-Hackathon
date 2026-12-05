import React from 'react';
import {
  Receipt,
  FilePlus2,
  AlertOctagon,
  ShieldAlert,
  Plug,
  ClipboardCheck,
  Activity,
  SlidersHorizontal,
  ScrollText,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { pathFor } from '../../config/routes';
import { useApp } from '../../context/AppContext';
import { FEATURES } from '../../config/features';

export function Sidebar() {
  const { activeTab, domainConfig, health, mockMode, roleConfig, exitToLanding } = useApp();

  const allItems = [
    { id: 'processor-dashboard', label: 'Processor dashboard', icon: Receipt },
    { id: 'approver-dashboard', label: 'Approver dashboard', icon: Receipt },
    { id: 'admin-dashboard', label: 'Controls dashboard', icon: Receipt },
    { id: 'invoice-process', label: 'Process invoice', icon: FilePlus2 },
    { id: 'invoice-exceptions', label: 'Exception queue', icon: AlertOctagon },
    { id: 'invoice-attack', label: 'Attack it', icon: ShieldAlert },
    { id: 'invoice-integrations', label: 'Integrations', icon: Plug },
    { id: 'invoice-scale', label: 'Scale & reliability', icon: Activity },
    { id: 'invoice-dial', label: 'Automation dial', icon: SlidersHorizontal },
    { id: 'invoice-controls', label: 'Controls & audit', icon: ScrollText },
    { id: 'invoice-eval', label: 'Evaluation', icon: ClipboardCheck },
  ];

  const navItems = FEATURES.RBAC_VIEWS
    ? allItems.filter((item) => roleConfig.allowedTabs.includes(item.id))
    : allItems;

  return (
    <aside className="hidden border-r border-line bg-surface md:sticky md:top-0 md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col">
      <button
        type="button"
        onClick={exitToLanding}
        title="Back to SmartInvoice overview"
        className="flex h-14 w-full items-center gap-2.5 border-b border-line px-5 text-left transition-colors hover:bg-subtle/60"
      >
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-xs font-bold text-white">
          {(domainConfig.appName || 'A').charAt(0)}
        </div>
        <span className="truncate text-sm font-semibold tracking-tight text-ink">{domainConfig.appName}</span>
      </button>

      <nav className="flex-1 space-y-0.5 p-3" aria-label="Main">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <Link
              key={item.id}
              to={pathFor(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors ${
                active
                  ? 'bg-accent-soft font-medium text-accent-ink'
                  : 'text-ink-2 hover:bg-subtle hover:text-ink'
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? 'text-accent' : 'text-ink-3'}`} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-line px-5 py-3 text-2xs text-ink-3">
        <div className="flex justify-between">
          <span>AI provider</span>
          <span className="font-mono text-ink-2">{mockMode ? 'mock' : health.aiProvider}</span>
        </div>
        <div className="mt-1 flex justify-between">
          <span>API</span>
          <span className="font-mono text-ink-2">{health.connected ? `${health.latencyMs}ms` : 'offline'}</span>
        </div>
      </div>
    </aside>
  );
}
