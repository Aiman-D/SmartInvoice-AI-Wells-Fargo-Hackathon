// Approver dashboard model: maker-checker eligibility (mirrors backend `_maker_checker`), priority order,
// exposure that never counts unreadable amounts, outcome counts and the decision timeline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eligibility, ledger, exposureOf, outcomes, decisionEvents, toLedgerRow } from '../../src/frontend/src/components/approver/approverModel.js';

const ME = 'company@demo.dev';
const mk = (id, over = {}) => ({
  id,
  status: 'pending_approval',
  classification: 'Authorised',
  confidence: 0.5,
  prepared_by: 'user@demo.dev',
  created_at: '2026-12-05T10:00:00+00:00',
  overrides: [],
  checks: [],
  invoice: { fields: { total: { value: 100 } } },
  work_order: { fields: { authorized_total: { value: 120 } } },
  decision: { route: 'human_review' },
  ...over,
});

test('maker-checker: the preparer cannot approve, but may still reject', () => {
  const e = eligibility(mk('A', { prepared_by: ME }), ME);
  assert.equal(e.state, 'blocked');
  assert.equal(e.reason, 'prepared');
  assert.equal(e.canApprove, false);
  assert.equal(e.canReject, true);
});

test('maker-checker: whoever last overrode to Authorised cannot approve', () => {
  const c = mk('B', { overrides: [{ action: 'override', to: 'Authorised', actor: ME, ts: '2026-12-05T11:00:00+00:00' }] });
  assert.equal(eligibility(c, ME).reason, 'overrode');
  // A later override to Authorised by someone else moves the restriction to them (backend uses the last one).
  c.overrides.push({ action: 'override', to: 'Authorised', actor: 'admin@demo.dev', ts: '2026-12-05T12:00:00+00:00' });
  assert.equal(eligibility(c, ME).state, 'ready');
  assert.equal(eligibility(c, 'admin@demo.dev').state, 'blocked');
});

test('an override to a non-Authorised class does not block', () => {
  const c = mk('C', { status: 'exception', classification: 'Dispute', overrides: [{ action: 'override', to: 'Dispute', actor: ME, ts: '2026-12-05T11:00:00+00:00' }] });
  const e = eligibility(c, ME);
  assert.equal(e.state, 'held');
  assert.equal(e.noteRequired, true);
});

test('missing preparer defaults to "system", as on the server', () => {
  assert.equal(eligibility(mk('D', { prepared_by: null }), ME).state, 'ready');
  assert.equal(eligibility(mk('D', { prepared_by: null }), 'system').state, 'blocked');
});

test('closed cases cannot be decided', () => {
  for (const status of ['approved', 'rejected', 'submitted_to_sap']) assert.equal(eligibility(mk('E', { status }), ME).state, 'closed');
});

test('ledger groups and priority: discrepancies, then lowest confidence, then longest wait', () => {
  const fail = [{ id: 'x', status: 'FAIL' }];
  const cases = [
    mk('P1', { confidence: 0.2 }),
    mk('P2', { confidence: 0.9, checks: fail }),
    mk('P3', { confidence: 0.2, created_at: '2026-12-05T08:00:00+00:00' }),
    mk('B1', { prepared_by: ME }),
    mk('H1', { status: 'exception', classification: 'Need Review' }),
    mk('Z', { status: 'approved' }),
  ];
  const g = Object.fromEntries(ledger(cases, ME).map((x) => [x.id, x.rows.map((r) => r.id)]));
  assert.deepEqual(g.ready, ['P2', 'P3', 'P1']);
  assert.deepEqual(g.different, ['B1']);
  assert.deepEqual(g.held, ['H1']);
});

test('exposure counts readable amounts only and lists the rest', () => {
  const rows = [
    toLedgerRow(mk('R1', { invoice: { fields: { total: { value: 440 } } } }), ME),
    toLedgerRow(mk('R2', { invoice: { fields: { total: { value: null } } } }), ME),
    toLedgerRow(mk('R3', { invoice: { fields: { total: { value: 50 } } }, work_order: { fields: {} } }), ME),
  ];
  const e = exposureOf(rows);
  assert.equal(e.total, 490);
  assert.deepEqual(e.unreadable.map((r) => r.id), ['R2']);
  assert.deepEqual(e.noBudget.map((r) => r.id), ['R3']);
  assert.deepEqual(e.over.map((r) => r.id), ['R1']);
});

test('outcomes and the decision timeline come straight from the cases', () => {
  const cases = [
    mk('S', { status: 'submitted_to_sap', decision: { route: 'straight_through' } }),
    mk('A', { status: 'approved', overrides: [{ action: 'approve', actor: ME, ts: '2026-12-05T12:00:00+00:00', from: 'pending_approval', to: 'approved' }] }),
    mk('X', { status: 'exception', decision: { route: 'exception' }, overrides: [{ action: 'override', actor: 'admin@demo.dev', ts: '2026-12-05T11:00:00+00:00', from: 'Need Review', to: 'Dispute' }] }),
  ];
  const o = outcomes(cases);
  assert.equal(o.authorised, 2);
  assert.equal(o.held, 1);
  assert.equal(o.pending, 1);
  assert.equal(o.completed, 2);
  assert.deepEqual(o.route, { straight: 1, human: 2 });
  const ev = decisionEvents(cases);
  assert.deepEqual(ev.map((e) => [e.caseId, e.action, e.open]), [['A', 'approve', false], ['X', 'override', true]]);
});
