// Approver decision model over the real case list. Plain JS (no JSX) so it can be unit-tested in Node.
// Eligibility mirrors the backend's maker-checker rule (app/invoice/agent.py `_maker_checker`) for display only:
// the server decides every action, this only explains in advance what it will allow.

export const OPEN_STATUSES = ['exception', 'pending_approval'];
export const DONE_STATUSES = ['submitted_to_sap', 'approved', 'rejected'];

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const field = (c, doc, name) => c?.[doc]?.fields?.[name]?.value ?? null;
const time = (t) => {
  const n = t ? new Date(t).getTime() : NaN;
  return Number.isNaN(n) ? null : n;
};

export const amountOf = (c) => num(field(c, 'invoice', 'total'));
export const budgetOf = (c) => num(field(c, 'work_order', 'authorized_total'));
export const vendorOf = (c) => field(c, 'invoice', 'supplier_name') ?? field(c, 'work_order', 'vendor_name') ?? c?.linked?.supplier?.name ?? null;
export const invoiceNoOf = (c) => field(c, 'invoice', 'invoice_number');
export const workOrderOf = (c) => field(c, 'work_order', 'wo_number') ?? field(c, 'invoice', 'wo_reference');
export const currencyOf = (c) => field(c, 'invoice', 'currency') || 'USD';

// The last override that set the classification to Authorised (the backend's maker-checker reference).
export const lastToAuthorised = (c) => [...(c?.overrides || [])].reverse().find((o) => o.action === 'override' && o.to === 'Authorised') || null;

/**
 * What the signed-in person may do on an open case, per the backend rules:
 * - approve/override: blocked for whoever prepared the case, or last overrode it to Authorised (maker-checker)
 * - approve from the exception queue needs a note; reject is never blocked by maker-checker
 */
export function eligibility(c, me) {
  if (!OPEN_STATUSES.includes(c?.status)) return { state: 'closed', canApprove: false, canReject: false };
  const prepared = c.prepared_by || 'system';
  if (me && me === prepared) {
    return {
      state: 'blocked',
      reason: 'prepared',
      canApprove: false,
      canReject: true,
      text: `You prepared ${c.id}, so you cannot approve or override it. A different approver is required.`,
    };
  }
  const last = lastToAuthorised(c);
  if (me && last && last.actor === me) {
    return {
      state: 'blocked',
      reason: 'overrode',
      canApprove: false,
      canReject: true,
      text: `You overrode ${c.id} to Authorised, so a different approver must approve it.`,
    };
  }
  if (c.status === 'pending_approval')
    return { state: 'ready', canApprove: true, canReject: true, text: 'You can approve or reject this case in the workbench.' };
  return {
    state: 'held',
    canApprove: true,
    canReject: true,
    noteRequired: true,
    text: 'Held as an exception. You can reject it, or approve it with a note explaining why, in the workbench.',
  };
}

// When the case started waiting for its current decision: its last recorded human action, else creation.
export function waitingSince(c) {
  const last = (c?.overrides || []).at(-1);
  return time(last?.ts) ?? time(c?.created_at);
}

export function checkCounts(c) {
  const open = (c?.checks || []).filter((k) => k.status !== 'PASS');
  const fail = open.filter((k) => k.status === 'FAIL').length;
  return { fail, warn: open.length - fail, total: (c?.checks || []).length };
}

export function toLedgerRow(c, me) {
  const checks = checkCounts(c);
  return {
    id: c.id,
    c,
    vendor: vendorOf(c),
    invoiceNo: invoiceNoOf(c),
    workOrder: workOrderOf(c),
    amount: amountOf(c),
    budget: budgetOf(c),
    currency: currencyOf(c),
    confidence: typeof c.confidence === 'number' ? c.confidence : null,
    since: waitingSince(c),
    checks,
    discrepancy: checks.fail + checks.warn > 0,
    elig: eligibility(c, me),
  };
}

// Discrepancies first, then lowest confidence, then longest waiting.
export function priorityCmp(a, b) {
  return b.discrepancy - a.discrepancy || (a.confidence ?? 2) - (b.confidence ?? 2) || (a.since ?? Infinity) - (b.since ?? Infinity);
}

export const LEDGER_GROUPS = [
  { id: 'ready', numeral: 'I', label: 'Ready for you', hint: 'Pending approval and you are allowed to decide.' },
  { id: 'different', numeral: 'II', label: 'Needs a different approver', hint: 'Maker-checker: you prepared it or overrode it to Authorised.' },
  { id: 'held', numeral: 'III', label: 'Held exceptions', hint: 'Not paid. Approving needs a written note; rejecting does not.' },
];

export const groupOfRow = (r) => (r.elig.state === 'blocked' ? 'different' : r.elig.state === 'ready' ? 'ready' : 'held');

export function ledger(cases, me) {
  const rows = (cases || []).filter((c) => OPEN_STATUSES.includes(c.status)).map((c) => toLedgerRow(c, me));
  return LEDGER_GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => groupOfRow(r) === g.id).sort(priorityCmp) }));
}

// Readable money only; unreadable amounts and missing budgets are listed, never counted as zero.
export function exposureOf(rows) {
  const readable = rows.filter((r) => r.amount !== null);
  return {
    total: readable.reduce((s, r) => s + r.amount, 0),
    readable,
    unreadable: rows.filter((r) => r.amount === null),
    noBudget: readable.filter((r) => r.budget === null),
    over: readable.filter((r) => r.budget !== null && r.amount > r.budget),
  };
}

// Outcome proportions across every case on record.
export function outcomes(cases) {
  const list = cases || [];
  const by = (s) => list.filter((c) => c.status === s).length;
  const route = (r) => list.filter((c) => c?.decision?.route === r).length;
  const straight = route('straight_through');
  return {
    total: list.length,
    status: {
      submitted_to_sap: by('submitted_to_sap'),
      approved: by('approved'),
      rejected: by('rejected'),
      pending_approval: by('pending_approval'),
      exception: by('exception'),
    },
    authorised: by('submitted_to_sap') + by('approved'),
    held: by('pending_approval') + by('exception'),
    pending: list.filter((c) => OPEN_STATUSES.includes(c.status)).length,
    completed: list.filter((c) => DONE_STATUSES.includes(c.status)).length,
    route: { straight, human: list.filter((c) => c?.decision && c.decision.route !== 'straight_through').length },
  };
}

// Every recorded human decision (approve, reject, override), newest first.
export function decisionEvents(cases) {
  const out = [];
  for (const c of cases || []) {
    for (const o of c.overrides || []) {
      const ts = time(o.ts);
      if (ts === null || !['approve', 'reject', 'override'].includes(o.action)) continue;
      out.push({ key: `${c.id}-${o.ts}-${o.action}`, caseId: c.id, open: OPEN_STATUSES.includes(c.status), ts, ...o });
    }
  }
  return out.sort((a, b) => b.ts - a.ts);
}
