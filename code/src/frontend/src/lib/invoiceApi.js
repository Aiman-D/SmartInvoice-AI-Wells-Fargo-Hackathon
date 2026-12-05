// All SmartInvoice AI + mock-integration calls. Reuses the same auth token as api.js and
// NEVER swallows HTTP errors (401/403 included): every non-2xx throws an Error with `.status`.
import { getAuthToken } from './api';

const RAW = import.meta.env.VITE_API_URL;
export const API_BASE =
  RAW !== undefined && RAW !== '' ? RAW.replace(/\/+$/, '') : import.meta.env.PROD ? '' : 'http://localhost:8000';

async function call(path, { method = 'GET', body, timeout = 60000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const token = getAuthToken();
  try {
    const res = await fetch(`${API_BASE}/api${path}`, {
      method,
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      headers: {
        ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const e = new Error(typeof err.detail === 'string' ? err.detail : `HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export const invoiceApi = {
  samples: () => call('/invoices/samples'),
  processSample: (wo, useAi = true) =>
    call(`/invoices/samples/${encodeURIComponent(wo)}/process?use_ai=${useAi}`, { method: 'POST' }),
  processUpload: (invoiceFile, workOrderFile, useAi = true) => {
    const fd = new FormData();
    fd.append('invoice', invoiceFile);
    if (workOrderFile) fd.append('work_order', workOrderFile);
    fd.append('use_ai', String(useAi));
    return call('/invoices/process', { method: 'POST', body: fd });
  },
  existingForSample: (wo) => call(`/invoices/samples/${encodeURIComponent(wo)}/existing`),
  existingForUpload: (invoiceFile) => {
    const fd = new FormData();
    fd.append('invoice', invoiceFile);
    return call('/invoices/existing', { method: 'POST', body: fd });
  },
  batch: () => call('/invoices/batch', { method: 'POST', timeout: 300000 }),
  resetCases: () => call('/invoices/reset', { method: 'POST' }),
  cases: (status) => call(`/invoices/cases${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  getCase: (id) => call(`/invoices/cases/${encodeURIComponent(id)}`),
  decide: (id, payload) => call(`/invoices/cases/${encodeURIComponent(id)}/decision`, { method: 'POST', body: payload }),
  investigate: (id, useAi = true) =>
    call(`/invoices/cases/${encodeURIComponent(id)}/investigate?use_ai=${useAi}`, { method: 'POST', timeout: 120000 }),
  askVendor: (id) => call(`/invoices/cases/${encodeURIComponent(id)}/ask-vendor`, { method: 'POST' }),
  learning: () => call('/invoices/learning'),
  setLearning: (settings) => call('/invoices/learning/settings', { method: 'PUT', body: settings }),
  retireLesson: (id) => call(`/invoices/learning/lessons/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sendDraft: (caseId, subject, body, opts = {}) =>
    call(`/invoices/cases/${encodeURIComponent(caseId)}/send-draft`, {
      method: 'POST',
      body: { subject, body, ...opts },
    }),
  notificationConfig: () => call('/notifications/config'),
  updateNotificationPolicy: (eventType, enabled, recipients) =>
    call(`/notifications/policy/${encodeURIComponent(eventType)}`, {
      method: 'PUT',
      body: { enabled, recipients },
    }),
  notifications: (caseId, status) => {
    const q = new URLSearchParams();
    if (caseId) q.set('case_id', caseId);
    if (status) q.set('status', status);
    const qs = q.toString();
    return call(`/notifications${qs ? `?${qs}` : ''}`);
  },
  previewNotification: (payload) => call('/notifications/preview', { method: 'POST', body: payload }),
  sendTestNotification: (payload) => call('/notifications/test', { method: 'POST', body: payload }),
  sendLiveNotification: (payload) => call('/notifications/send', { method: 'POST', body: payload }),
  retryNotification: (id) => call(`/notifications/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  retryJob: (id) => call(`/ops/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  dashboard: () => call('/invoices/dashboard'),
  cost: () => call('/invoices/cost'),
  tokens: (jobId = '') => call(`/invoices/tokens${jobId ? `?job_id=${encodeURIComponent(jobId)}` : ''}`),
  vendorRisk: () => call('/invoices/vendors/risk'),
  vendorSpend: () => call('/invoices/vendors/spend'),
  mailbox: () => call('/mock/mailbox'),
  sendMockEmail: (payload) => call('/mock/email/send', { method: 'POST', body: payload }),
  sapPayments: () => call('/mock/sap/payment-requests'),
  suppliers: () => call('/mock/suppliers/V-204'),
  contracts: () => call('/mock/contracts'),
  contacts: () => call('/mock/contacts'),
  approvalMatrix: () => call('/mock/approval-matrix'),
  // Scale, insights, audit, vendor loop (wave 2)
  startJob: (payload) => call('/ops/jobs', { method: 'POST', body: payload }),
  getJob: (id) => call(`/ops/jobs/${encodeURIComponent(id)}`),
  jobs: () => call('/ops/jobs'),
  lastJobs: () => call('/ops/jobs/last'),
  jobHistory: (kind = '', limit = 50) =>
    call(`/ops/jobs/history?limit=${limit}${kind ? `&kind=${encodeURIComponent(kind)}` : ''}`),
  opsMetrics: () => call('/ops/metrics'),
  opsArchitecture: () => call('/ops/architecture'),
  policy: () => call('/ops/policy'),
  setPolicy: (threshold, autoLimit) => call('/ops/policy', { method: 'PUT', body: { threshold, auto_limit: autoLimit } }),
  insights: (threshold, autoLimit) =>
    call(`/ops/insights?threshold=${encodeURIComponent(threshold)}&auto_limit=${encodeURIComponent(autoLimit)}`),
  audit: (caseId, limit = 100) =>
    call(`/invoices/audit?limit=${limit}${caseId ? `&case_id=${encodeURIComponent(caseId)}` : ''}`),
  auditPage: (page = 1, pageSize = 20) => call(`/invoices/audit/page?page=${page}&page_size=${pageSize}`),
  verifyAudit: () => call('/invoices/audit/verify'),
  resubmitSap: (id) => call(`/invoices/cases/${encodeURIComponent(id)}/resubmit-sap`, { method: 'POST' }),
  vendorReply: (token) => call(`/vendor/reply/${encodeURIComponent(token)}`),
  submitVendorReply: (token, file, message) => {
    const fd = new FormData();
    if (file) fd.append('corrected_invoice', file);
    fd.append('message', message || '');
    return call(`/vendor/reply/${encodeURIComponent(token)}`, { method: 'POST', body: fd });
  },
  attackPresets: () => call('/invoices/attack/presets'),
  runAttack: (kind, text, useAi = false) =>
    call('/invoices/attack', { method: 'POST', body: { kind, text, use_ai: useAi }, timeout: 120000 }),
};

// Absolute link to the public vendor page, e.g. from an exception email body.
export const vendorLink = (url) => (url && url.startsWith('/') ? `${window.location.origin}${url}` : url);

export const pageUrl = (caseId, doc, n = 0) =>
  `${API_BASE}/api/invoices/cases/${encodeURIComponent(caseId)}/documents/${doc}/page/${n}.png`;
export const outcomeUrl = () => `${API_BASE}/api/invoices/outcome.xlsx`;

// Downloads the filled outcome.xlsx. The first request may run the 20 samples (OCR included), so callers show a spinner.
export async function downloadOutcome() {
  const res = await fetch(outcomeUrl());
  if (!res.ok) throw new Error(`Could not get outcome.xlsx (HTTP ${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: 'outcome.xlsx' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
