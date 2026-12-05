// The three SmartInvoice roles. The backend enforces the same roles (user / company / admin) on every endpoint.

export const ROLES = {
  user: {
    key: 'user',
    label: 'AP Processor',
    portalTitle: 'Processor Workspace',
    subtitle: 'Upload invoices, monitor extraction and follow up exceptions',
    accent: 'sky',
    homeTab: 'processor-dashboard',
    allowedTabs: ['processor-dashboard', 'invoice-process', 'invoice-exceptions', 'invoice-attack', 'invoice-case'],
  },
  company: {
    key: 'company',
    label: 'Approver',
    portalTitle: 'Accounts Payable',
    subtitle: 'Review held invoices, evaluate vendor risk and authorise payouts',
    accent: 'indigo',
    homeTab: 'approver-dashboard',
    allowedTabs: ['approver-dashboard', 'invoice-exceptions', 'invoice-process', 'invoice-case', 'invoice-integrations', 'invoice-dial', 'invoice-controls'],
  },
  admin: {
    key: 'admin',
    label: 'Auditor / Admin',
    portalTitle: 'Finance Controls',
    subtitle: 'Audit ledger integrity, RBAC user management, evaluation and scale',
    accent: 'rose',
    homeTab: 'admin-dashboard',
    allowedTabs: ['admin-dashboard', 'invoice-controls', 'invoice-eval', 'invoice-scale', 'invoice-integrations', 'invoice-dial', 'invoice-exceptions', 'invoice-attack', 'invoice-process', 'invoice-case'],
  },
};

export const ROLE_ORDER = ['user', 'company', 'admin'];
export const DEFAULT_ROLE = 'user';
