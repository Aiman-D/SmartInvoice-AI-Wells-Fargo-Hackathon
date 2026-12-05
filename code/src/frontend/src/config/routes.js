// One URL per workspace page. Tab ids are what role permissions and navigation calls use.
export const ROUTES = {
  'invoice-dashboard': '/dashboard',
  'invoice-process': '/process',
  'invoice-case': '/cases/:id',
  'invoice-exceptions': '/exceptions',
  'invoice-attack': '/attack',
  'invoice-integrations': '/integrations',
  'invoice-scale': '/scale',
  'invoice-dial': '/automation',
  'invoice-controls': '/controls',
  'invoice-eval': '/evaluation',
};

export const pathFor = (tab, id) =>
  tab === 'invoice-case'
    ? id ? `/cases/${encodeURIComponent(id)}` : ROUTES['invoice-dashboard']
    : ROUTES[tab] || ROUTES['invoice-dashboard'];

export const tabFor = (pathname) => {
  if (pathname.startsWith('/cases/')) return 'invoice-case';
  const clean = pathname.replace(/\/+$/, '');
  return Object.keys(ROUTES).find((tab) => ROUTES[tab] === clean) || '';
};
