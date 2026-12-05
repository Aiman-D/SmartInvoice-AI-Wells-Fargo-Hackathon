// Exception queue model: grouping, filtering and sorting over the real case list.
// Nothing here scores risk — grouping comes from each case's own status and classification.
import { caseAmount, caseInvoiceNumber, caseVendor, caseWorkOrder } from '../invoice/shared';

export const OPEN_STATUSES = ['exception', 'pending_approval'];

// Next required action, derived from status + classification (same meaning as the verdict text).
export const GROUPS = [
  {
    id: 'decide',
    label: 'Approve or reject',
    hint: 'Pending approval — an Approver or Admin decides in the workbench.',
  },
  {
    id: 'vendor',
    label: 'Resolve with vendor',
    hint: 'Dispute or work not done — not paid; the vendor is contacted.',
  },
  {
    id: 'review',
    label: 'Review the evidence',
    hint: 'Need Review — a person must check the evidence before anything is paid.',
  },
];

export function groupOf(c) {
  if (c.status === 'pending_approval') return 'decide';
  if (c.classification === 'Dispute' || c.classification === 'Work not done') return 'vendor';
  return 'review';
}

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// Work-order authorised amount, when it could be read.
export const caseBudget = (c) => num(c?.work_order?.fields?.authorized_total?.value);

export function toRow(c) {
  return {
    id: c.id,
    c,
    invoiceNumber: caseInvoiceNumber(c),
    vendor: caseVendor(c),
    workOrder: caseWorkOrder(c),
    amount: caseAmount(c),
    budget: caseBudget(c),
    confidence: typeof c.confidence === 'number' ? c.confidence : null,
    created: c.created_at ? new Date(c.created_at).getTime() : null,
    group: groupOf(c),
    open: (c.checks || []).filter((k) => k.status !== 'PASS').length,
  };
}

export const SORTS = {
  confidence: { label: 'Lowest confidence', cmp: (a, b) => (a.confidence ?? 2) - (b.confidence ?? 2) || (a.created ?? 0) - (b.created ?? 0) },
  amount: {
    label: 'Highest amount',
    // unreadable amounts last, never treated as zero
    cmp: (a, b) => (a.amount === null) - (b.amount === null) || (b.amount ?? 0) - (a.amount ?? 0) || (a.confidence ?? 2) - (b.confidence ?? 2),
  },
  date: { label: 'Newest first', cmp: (a, b) => (b.created ?? 0) - (a.created ?? 0) },
};

export function matches(row, { q, cls, status }) {
  if (cls && row.c.classification !== cls) return false;
  if (status && row.c.status !== status) return false;
  if (q) {
    const needle = q.trim().toLowerCase();
    const hay = [row.invoiceNumber, row.vendor, row.id, row.workOrder].filter(Boolean).join(' ').toLowerCase();
    if (!hay.includes(needle)) return false;
  }
  return true;
}

// Rows grouped by next action, each group sorted; empty groups dropped.
export function groupRows(rows, sortKey) {
  const cmp = (SORTS[sortKey] || SORTS.confidence).cmp;
  return GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.id).sort(cmp) })).filter((g) => g.rows.length);
}

// Readable exposure: only invoice totals that were actually read. Unreadable amounts are counted, never estimated.
export function exposure(rows) {
  const readable = rows.filter((r) => r.amount !== null);
  const total = readable.reduce((s, r) => s + r.amount, 0);
  const compared = rows.filter((r) => r.amount !== null && r.budget !== null);
  const over = compared.filter((r) => r.amount > r.budget);
  return {
    total,
    readable: readable.length,
    unreadable: rows.length - readable.length,
    compared: compared.length,
    overCount: over.length,
    overAmount: over.reduce((s, r) => s + (r.amount - r.budget), 0),
  };
}
