// Remembers, on this device, a role requested at sign-up that is still awaiting Admin approval.
// `/api/auth/me` does not return requested_role, so the register response is the only source.
// This is display-only: the account's real role always comes from the server.
const KEY = 'smartinvoice_role_request';

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function rememberRoleRequest(email, role) {
  if (!email || !role) return;
  const all = readAll();
  all[String(email).toLowerCase()] = role;
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function roleRequestFor(email) {
  if (!email) return '';
  return readAll()[String(email).toLowerCase()] || '';
}

export function forgetRoleRequest(email) {
  if (!email) return;
  const all = readAll();
  delete all[String(email).toLowerCase()];
  localStorage.setItem(KEY, JSON.stringify(all));
}
