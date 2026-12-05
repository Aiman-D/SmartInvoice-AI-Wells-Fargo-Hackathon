// The three SmartInvoice roles. The backend enforces the same roles (user / company / admin) on every endpoint.

export const ROLES = {
  user: {
    key: 'user',
    label: 'AP Processor',
    portalTitle: 'Processor Workspace',
    subtitle: 'Upload invoices, see how each was classified and follow up exceptions',
    demoEmail: 'user@demo.dev',
    demoName: 'Maya Lin',
    demoOrg: 'Facilities Operations',
    accent: 'sky',
    homeTab: 'invoice-dashboard',
    allowedTabs: ['invoice-dashboard', 'invoice-process', 'invoice-exceptions', 'invoice-attack', 'invoice-case'],
  },
  company: {
    key: 'company',
    label: 'Approver',
    portalTitle: 'Accounts Payable',
    subtitle: 'Review held and exception invoices, see why each was routed, approve or reject',
    demoEmail: 'company@demo.dev',
    demoName: 'Jordan Vance',
    demoOrg: 'Accounts Payable',
    accent: 'indigo',
    homeTab: 'invoice-dashboard',
    allowedTabs: ['invoice-dashboard', 'invoice-process', 'invoice-exceptions', 'invoice-attack', 'invoice-case', 'invoice-integrations', 'invoice-scale', 'invoice-dial', 'invoice-controls'],
  },
  admin: {
    key: 'admin',
    label: 'Auditor / Admin',
    portalTitle: 'Finance Controls',
    subtitle: 'Audit trail, controls, evaluation and scale',
    demoEmail: 'admin@demo.dev',
    demoName: 'Aiman Admin',
    demoOrg: 'Finance Controls',
    accent: 'rose',
    homeTab: 'invoice-dashboard',
    allowedTabs: ['invoice-dashboard', 'invoice-process', 'invoice-exceptions', 'invoice-attack', 'invoice-case', 'invoice-integrations', 'invoice-scale', 'invoice-dial', 'invoice-controls', 'invoice-eval'],
  },
};

export const ROLE_ORDER = ['user', 'company', 'admin'];
export const DEFAULT_ROLE = 'company';
