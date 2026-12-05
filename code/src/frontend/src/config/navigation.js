// Workspace navigation: groups, items and breadcrumb labels.
// Visibility is still decided by each role's `allowedTabs` in roleConfig.js — this file only
// controls grouping, order, labels and icons.
import {
  LayoutDashboard,
  FilePlus2,
  AlertOctagon,
  ShieldAlert,
  Plug,
  ClipboardCheck,
  Activity,
  SlidersHorizontal,
  ScrollText,
  FileSearch,
} from 'lucide-react';

export const NAV_GROUPS = [
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      { id: 'processor-dashboard', label: 'Processor dashboard', icon: LayoutDashboard },
      { id: 'approver-dashboard', label: 'Approver dashboard', icon: LayoutDashboard },
      { id: 'admin-dashboard', label: 'Controls dashboard', icon: LayoutDashboard },
      { id: 'invoice-process', label: 'Process invoice', icon: FilePlus2 },
      { id: 'invoice-exceptions', label: 'Exception queue', icon: AlertOctagon },
    ],
  },
  {
    id: 'governance',
    label: 'Governance',
    items: [
      { id: 'invoice-controls', label: 'Controls & audit', icon: ScrollText },
      { id: 'invoice-dial', label: 'Automation dial', icon: SlidersHorizontal },
      { id: 'invoice-eval', label: 'Evaluation', icon: ClipboardCheck },
    ],
  },
  {
    id: 'platform',
    label: 'Platform',
    items: [
      { id: 'invoice-integrations', label: 'Integrations', icon: Plug },
      { id: 'invoice-scale', label: 'Scale & reliability', icon: Activity },
      { id: 'invoice-attack', label: 'Attack it', icon: ShieldAlert },
    ],
  },
];

// Pages reachable from inside the app but not listed in the sidebar
const HIDDEN_PAGES = {
  'invoice-case': { label: 'Case detail', icon: FileSearch, group: 'workspace' },
};

// Groups with only the items the role may open; empty groups are dropped.
export function navGroupsForRole(allowedTabs, rbacOn = true) {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: rbacOn ? g.items.filter((item) => allowedTabs.includes(item.id)) : g.items,
  })).filter((g) => g.items.length > 0);
}

// { label, icon, groupLabel } for any tab id (used by breadcrumbs and the document title)
export function pageMeta(tabId) {
  for (const g of NAV_GROUPS) {
    const item = g.items.find((i) => i.id === tabId);
    if (item) return { ...item, groupLabel: g.label };
  }
  const hidden = HIDDEN_PAGES[tabId];
  if (hidden) {
    const g = NAV_GROUPS.find((x) => x.id === hidden.group);
    return { id: tabId, ...hidden, groupLabel: g?.label };
  }
  return { id: tabId, label: tabId, groupLabel: undefined };
}

// Badge tone per role, used by the profile menu and role indicator
export const ROLE_TONE = {
  user: 'info',
  company: 'secondary',
  admin: 'accent',
};
