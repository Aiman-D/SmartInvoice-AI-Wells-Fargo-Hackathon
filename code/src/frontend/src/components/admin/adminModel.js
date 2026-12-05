// Executive Control Center model over real API data. Plain JS (no JSX) so it can be unit-tested in Node.
// Nothing here estimates or projects: every figure is a count or sum of what the API returned.

export const OPEN_STATUSES = ['exception', 'pending_approval'];

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const time = (t) => {
  const n = t ? new Date(t).getTime() : NaN;
  return Number.isNaN(n) ? null : n;
};
export const amountOf = (c) => num(c?.invoice?.fields?.total?.value);
export const budgetOf = (c) => num(c?.work_order?.fields?.authorized_total?.value);

// ---------------------------------------------------------------- invoice flow (current state, not in-flight work)
export const ROUTES = [
  { id: 'straight_through', label: 'Straight-through' },
  { id: 'human_review', label: 'Human review' },
  { id: 'exception', label: 'Exception route' },
  { id: 'unrouted', label: 'No route recorded' },
];
export const OUTCOMES = [
  { id: 'submitted_to_sap', label: 'Sent to SAP', tab: 'invoice-integrations' },
  { id: 'approved', label: 'Approved by a person', tab: 'invoice-integrations' },
  { id: 'rejected', label: 'Rejected', tab: 'invoice-controls' },
  { id: 'pending_approval', label: 'Pending approval', tab: 'invoice-exceptions' },
  { id: 'exception', label: 'Held exception', tab: 'invoice-exceptions' },
  { id: 'other', label: 'Other status', tab: 'invoice-controls' },
];

function money(list) {
  const readable = list.map(amountOf).filter((v) => v !== null);
  return { n: list.length, amount: readable.reduce((s, v) => s + v, 0), readable: readable.length, unreadable: list.length - readable.length };
}

/** Where every case stands now: its current route (decision.route) and its current status. */
export function flowOf(cases) {
  const list = cases || [];
  const routeOf = (c) => (ROUTES.some((r) => r.id === c?.decision?.route && r.id !== 'unrouted') ? c.decision.route : 'unrouted');
  const outcomeOf = (c) => (OUTCOMES.some((o) => o.id === c?.status && o.id !== 'other') ? c.status : 'other');
  const routes = ROUTES.map((r) => ({ ...r, ...money(list.filter((c) => routeOf(c) === r.id)) })).filter((r) => r.n > 0);
  const outcomes = OUTCOMES.map((o) => ({ ...o, ...money(list.filter((c) => outcomeOf(c) === o.id)) })).filter((o) => o.n > 0);
  const links = [];
  for (const r of routes) {
    for (const o of outcomes) {
      const sub = list.filter((c) => routeOf(c) === r.id && outcomeOf(c) === o.id);
      if (sub.length) links.push({ from: r.id, to: o.id, ...money(sub), ids: sub.map((c) => c.id) });
    }
  }
  return { total: money(list), routes, outcomes, links };
}

// ---------------------------------------------------------------- four-eyes record
const lastBy = (c, pred) => [...(c?.overrides || [])].reverse().find(pred) || null;

/**
 * One row per human approval: who prepared the case and who approved it, exactly as recorded.
 * A missing identity is "not recorded" and the separation is then "unverified", never assumed.
 */
export function fourEyes(cases) {
  const rows = [];
  for (const c of cases || []) {
    const approval = lastBy(c, (o) => o.action === 'approve');
    if (!approval) continue;
    const preparer = c.prepared_by || null;
    const approver = approval.actor || null;
    const overrider = lastBy(c, (o) => o.action === 'override' && o.to === 'Authorised' && time(o.ts) <= time(approval.ts))?.actor || null;
    let state = 'separated';
    if (!preparer || !approver) state = 'unverified';
    else if (preparer === approver || (overrider && overrider === approver)) state = 'conflict';
    rows.push({ id: c.id, preparer, approver, overrider, ts: time(approval.ts), state });
  }
  return rows.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
}

// ---------------------------------------------------------------- items needing the admin
export function pendingRequests(users) {
  return (users || []).filter((u) => u.requested_role && u.requested_role !== u.role);
}

// Open cases the signed-in person may not approve (backend maker-checker: preparer, or last override to Authorised).
export function blockedFor(cases, me) {
  if (!me) return [];
  return (cases || []).filter((c) => {
    if (!OPEN_STATUSES.includes(c.status)) return false;
    if ((c.prepared_by || 'system') === me) return true;
    return lastBy(c, (o) => o.action === 'override' && o.to === 'Authorised')?.actor === me;
  });
}

export function statusCounts(metrics) {
  const by = metrics?.requests_by_status || {};
  let ok = 0;
  let denied = 0;
  let client = 0;
  let server = 0;
  for (const [code, n] of Object.entries(by)) {
    const k = Number(code);
    if (k < 400) ok += n;
    else if (k === 401 || k === 403) denied += n;
    else if (k < 500) client += n;
    else server += n;
  }
  return { ok, denied, client, server, total: ok + denied + client + server };
}

/** Concrete admin to-dos derived from real data; an empty list means nothing needs attention. */
export function attentionItems({ users, cases, me, verify, metrics }) {
  const items = [];
  if (verify && verify.ok === false)
    items.push({ id: 'chain', tone: 'danger', label: `Audit chain broken${verify.broken_at ? ` at entry ${verify.broken_at}` : ''}`, tab: 'invoice-controls' });
  const req = pendingRequests(users);
  if (req.length)
    items.push({ id: 'requests', tone: 'warn', label: `${req.length} role request${req.length === 1 ? '' : 's'} awaiting approval`, anchor: 'governance' });
  const blocked = blockedFor(cases, me);
  if (blocked.length)
    items.push({
      id: 'blocked',
      tone: 'info',
      label: `${blocked.length} open case${blocked.length === 1 ? '' : 's'} you cannot approve (maker-checker)`,
      tab: 'invoice-exceptions',
    });
  const s = statusCounts(metrics);
  if (s.server) items.push({ id: 'errors', tone: 'danger', label: `${s.server} server error${s.server === 1 ? '' : 's'} since restart`, tab: 'invoice-scale' });
  return items;
}

// ---------------------------------------------------------------- activity journal
const PIPELINE_LABEL = {
  case_created: 'Case created',
  extracted: 'Documents extracted',
  checks_run: 'Checks run',
  classified: 'Classified',
  routed: 'Routed',
  sap_submitted: 'Submitted to SAP',
  sap_duplicate_ignored: 'Duplicate SAP submission ignored',
  email_sent: 'Exception email sent',
  draft_sent: 'Vendor draft sent',
};

/** One timeline from the invoice audit chain (decisions, pipeline) and the access log (sign-ins, role changes). */
export function journal(invoiceAudit, accessEvents) {
  const out = [];
  for (const e of invoiceAudit || []) {
    const ts = time(e.ts);
    if (ts === null) continue;
    const d = e.detail || {};
    if (e.event === 'human_decision') {
      out.push({
        key: `inv-${e.seq}`,
        kind: 'decision',
        ts,
        actor: e.actor,
        caseId: e.case_id,
        action: d.action,
        from: d.from,
        to: d.to,
        note: d.note,
        seq: e.seq,
      });
    } else {
      out.push({ key: `inv-${e.seq}`, kind: 'pipeline', ts, actor: e.actor, caseId: e.case_id, label: PIPELINE_LABEL[e.event] || e.event, seq: e.seq });
    }
  }
  for (const e of accessEvents || []) {
    const ts = time(e.timestamp);
    if (ts === null) continue;
    out.push({ key: `acc-${e.id}`, kind: e.category === 'rbac' ? 'role' : 'access', ts, actor: e.actor, label: e.action, severity: e.severity });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

// ---------------------------------------------------------------- financial oversight
export function finance(cases) {
  const list = cases || [];
  const open = list.filter((c) => OPEN_STATUSES.includes(c.status));
  const readable = open.filter((c) => amountOf(c) !== null);
  const over = readable.filter((c) => budgetOf(c) !== null && amountOf(c) > budgetOf(c));
  const byClass = {};
  for (const c of list) byClass[c.classification] = (byClass[c.classification] || 0) + 1;
  return {
    total: list.length,
    byClass,
    authorised: list.filter((c) => ['submitted_to_sap', 'approved'].includes(c.status)).length,
    held: open.length,
    rejected: list.filter((c) => c.status === 'rejected').length,
    exposure: readable.reduce((s, c) => s + amountOf(c), 0),
    exposureCases: readable.length,
    unreadable: open.filter((c) => amountOf(c) === null).map((c) => c.id),
    overBudget: { n: over.length, amount: over.reduce((s, c) => s + (amountOf(c) - budgetOf(c)), 0), ids: over.map((c) => c.id) },
    duplicates: list.filter((c) => (Array.isArray(c.duplicate_of) ? c.duplicate_of.length : !!c.duplicate_of)).map((c) => c.id),
    exceptionRate: list.length ? list.filter((c) => c?.decision?.route === 'exception').length / list.length : null,
  };
}

/** Cases and exceptions per calendar day (local time). A trend is only meaningful with two or more days. */
export function daily(cases) {
  const days = new Map();
  for (const c of cases || []) {
    const t = time(c.created_at);
    if (t === null) continue;
    const d = new Date(t);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const row = days.get(key) || { day: key, cases: 0, exceptions: 0 };
    row.cases += 1;
    if (c?.decision?.route === 'exception') row.exceptions += 1;
    days.set(key, row);
  }
  const rows = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  return { rows, enough: rows.length >= 2 };
}
