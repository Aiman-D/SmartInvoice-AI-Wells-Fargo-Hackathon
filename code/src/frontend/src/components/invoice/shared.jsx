import React from 'react';
import { useApp } from '../../context/AppContext';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/States';
import { DataTable } from '../ui/DataTable';

export const CLASSES = ['Authorised', 'Work not done', 'Dispute', 'Need Review'];
// Classification outcome colours come from the `cls-*` design tokens (see tailwind.config.js)
const CLASS_TONE = { Authorised: 'authorised', 'Work not done': 'wnd', Dispute: 'dispute', 'Need Review': 'review' };
const STATUS_TONE = {
  submitted_to_sap: 'ok',
  approved: 'ok',
  pending_approval: 'warn',
  exception: 'danger',
  rejected: 'neutral',
};

export const ClassBadge = ({ value }) => <Badge variant={CLASS_TONE[value] || 'neutral'} dot>{value || 'n/a'}</Badge>;
// Readable labels for case statuses (unknown values fall back to the raw status)
export const STATUS_LABEL = {
  submitted_to_sap: 'Submitted to SAP',
  pending_approval: 'Pending approval',
  exception: 'Exception',
  approved: 'Approved',
  rejected: 'Rejected',
};
export const StatusBadge = ({ value }) => (
  <Badge variant={STATUS_TONE[value] || 'neutral'} className={STATUS_LABEL[value] ? 'normal-case' : ''}>
    {STATUS_LABEL[value] || value || 'n/a'}
  </Badge>
);
export const pct = (v) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : 'n/a');
export const fmtTime = (t) => (t ? new Date(t).toLocaleString() : '');

export function ConfBar({ value }) {
  const v = typeof value === 'number' ? value : 0;
  const color = v >= 0.85 ? 'bg-ok' : v >= 0.6 ? 'bg-warn' : 'bg-danger';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded bg-subtle">
        <div className={`h-full ${color}`} style={{ width: `${Math.round(v * 100)}%` }} />
      </div>
      <span className="tabular text-2xs text-ink-3">{pct(v)}</span>
    </div>
  );
}

// Case detail has no router: the open case id lives in the URL hash (#case=CASE-0001).
export function openCase(setActiveTab, id) {
  window.location.hash = `case=${id}`;
  setActiveTab('invoice-case');
}
// Earlier live cases holding the identical invoice file (older cases only have it in the file-hash check).
export function duplicateOf(c) {
  if (c?.duplicate_of?.length) return c.duplicate_of;
  const chk = (c?.checks || []).find((x) => x.id === 'duplicate.file_hash' && x.status !== 'PASS');
  return chk ? (chk.reason || '').match(/CASE-\d+/g) || [] : [];
}
export const currentCaseId = () => (window.location.hash.match(/case=([^&]+)/) || [])[1] || '';

// Invoice pages need the FastAPI backend (no offline mock for documents).
export function useBackendReady() {
  const { mockMode, health } = useApp();
  return { ready: !mockMode && (health.connected || health.checking), mockMode };
}

export function BackendRequired() {
  return (
    <EmptyState
      title="Backend required"
      description="SmartInvoice AI processes real PDFs on the server. Start the app (docker run -p 8000:8000) to use this page."
    />
  );
}

export function KV({ data }) {
  const rows = Object.entries(data || {}).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object');
  if (!rows.length) return <div className="text-xs text-ink-3">No data</div>;
  return (
    <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs">
      {rows.map(([k, v]) => (
        <React.Fragment key={k}>
          <dt className="text-ink-3">{k.replace(/_/g, ' ')}</dt>
          <dd className="break-words text-ink">{String(v)}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

// Thin wrapper kept for existing pages; new code can use <DataTable> directly for sorting etc.
export function SimpleTable({ columns, rows, onRowClick, empty = 'No rows' }) {
  return <DataTable columns={columns} rows={rows} onRowClick={onRowClick} empty={empty} />;
}

// ---------------------------------------------------------------------------
// Case field accessors (read existing API data only; return null when unknown)
// ---------------------------------------------------------------------------
const fieldVal = (c, doc, key) => {
  const v = c?.[doc]?.fields?.[key]?.value;
  return v === undefined || v === '' ? null : v;
};

export const FOLLOW_UP_STATUSES = ['exception', 'pending_approval'];
export const isFollowUp = (c) => FOLLOW_UP_STATUSES.includes(c?.status);

export const caseInvoiceNumber = (c) => fieldVal(c, 'invoice', 'invoice_number');
export const caseWorkOrder = (c) => fieldVal(c, 'work_order', 'wo_number') ?? fieldVal(c, 'invoice', 'wo_reference');
export const caseVendor = (c) =>
  fieldVal(c, 'invoice', 'supplier_name') ?? fieldVal(c, 'work_order', 'vendor_name') ?? c?.linked?.supplier?.name ?? null;
export const caseVendorId = (c) => fieldVal(c, 'invoice', 'vendor_id') ?? fieldVal(c, 'work_order', 'vendor_id');
export const caseCurrency = (c) => fieldVal(c, 'invoice', 'currency') || 'USD';
export function caseAmount(c) {
  const n = Number(fieldVal(c, 'invoice', 'total'));
  return Number.isFinite(n) && fieldVal(c, 'invoice', 'total') !== null ? n : null;
}
// Invoice date when it was read from the document, otherwise when the case was created
export const caseDate = (c) => fieldVal(c, 'invoice', 'invoice_date') ?? c?.created_at ?? null;

export function fmtMoney(n, currency = 'USD') {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

export function fmtDate(t) {
  if (!t) return '—';
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? String(t) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function relativeTime(t) {
  if (!t) return '';
  const d = new Date(t).getTime();
  if (Number.isNaN(d)) return '';
  const s = Math.round((Date.now() - d) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days} d ago`;
  return fmtDate(t);
}

// Cases created per day for the last `days` days (oldest first), from created_at.
// `activeDays` tells callers whether there is enough history to show a trend.
export function dailyCounts(cases, days = 7, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const counts = Array(days).fill(0);
  for (const c of cases || []) {
    const t = new Date(c?.created_at || '').getTime();
    if (Number.isNaN(t)) continue;
    const idx = Math.floor((t - start.getTime()) / 86400000);
    if (idx >= 0 && idx < days) counts[idx] += 1;
  }
  return { counts, activeDays: counts.filter((n) => n > 0).length };
}
