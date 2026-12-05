// Admin control center model: flow counts and amounts, four-eyes record, attention items, journal and finance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowOf, fourEyes, attentionItems, statusCounts, journal, finance, daily, blockedFor } from '../../src/frontend/src/components/admin/adminModel.js';

const mk = (id, over = {}) => ({
  id,
  status: 'submitted_to_sap',
  classification: 'Authorised',
  prepared_by: 'user@demo.dev',
  created_at: '2026-12-05T10:00:00+00:00',
  overrides: [],
  invoice: { fields: { total: { value: 100 } } },
  work_order: { fields: { authorized_total: { value: 120 } } },
  decision: { route: 'straight_through' },
  ...over,
});

test('flow: counts and readable amounts per route and status, unreadable counted separately', () => {
  const cases = [
    mk('A'),
    mk('B', { status: 'approved', decision: { route: 'human_review' } }),
    mk('C', { status: 'exception', decision: { route: 'exception' }, invoice: { fields: { total: { value: null } } } }),
    mk('D', { status: 'exception', decision: { route: 'exception' }, invoice: { fields: { total: { value: 40 } } } }),
    mk('E', { status: 'weird', decision: null }),
  ];
  const f = flowOf(cases);
  assert.equal(f.total.n, 5);
  assert.equal(f.total.amount, 340);
  assert.equal(f.total.unreadable, 1);
  assert.deepEqual(f.routes.map((r) => [r.id, r.n]), [['straight_through', 1], ['human_review', 1], ['exception', 2], ['unrouted', 1]]);
  const ex = f.links.find((l) => l.from === 'exception' && l.to === 'exception');
  assert.deepEqual([ex.n, ex.amount, ex.readable, ex.unreadable], [2, 40, 1, 1]);
  assert.ok(f.outcomes.some((o) => o.id === 'other' && o.n === 1));
  // every case is accounted for exactly once in the route -> status links
  assert.equal(f.links.reduce((s, l) => s + l.n, 0), 5);
});

test('four-eyes: real identities only; missing identity is unverified, never assumed separated', () => {
  const approve = (actor, ts = '2026-12-05T12:00:00+00:00') => ({ action: 'approve', actor, ts, from: 'pending_approval', to: 'approved' });
  const rows = fourEyes([
    mk('OK', { status: 'approved', overrides: [approve('company@demo.dev')] }),
    mk('NOPREP', { status: 'approved', prepared_by: null, overrides: [approve('company@demo.dev')] }),
    mk('NOACTOR', { status: 'approved', overrides: [approve(null)] }),
    mk('SAME', { status: 'approved', prepared_by: 'company@demo.dev', overrides: [approve('company@demo.dev')] }),
    mk('OVR', {
      status: 'approved',
      overrides: [{ action: 'override', to: 'Authorised', actor: 'admin@demo.dev', ts: '2026-12-05T11:00:00+00:00' }, approve('admin@demo.dev')],
    }),
    mk('AUTO'),
  ]);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.OK.state, 'separated');
  assert.equal(by.NOPREP.state, 'unverified');
  assert.equal(by.NOPREP.preparer, null);
  assert.equal(by.NOACTOR.state, 'unverified');
  assert.equal(by.SAME.state, 'conflict');
  assert.equal(by.OVR.state, 'conflict');
  assert.equal(by.AUTO, undefined, 'straight-through cases have no human approval');
});

test('attention: only real items; broken chain first; none when all is well', () => {
  assert.deepEqual(attentionItems({ users: [], cases: [], me: 'admin@demo.dev', verify: { ok: true }, metrics: { requests_by_status: { 200: 5 } } }), []);
  const items = attentionItems({
    users: [{ email: 'a', role: 'user', requested_role: 'company' }, { email: 'b', role: 'company', requested_role: 'company' }],
    cases: [mk('X', { status: 'pending_approval', overrides: [{ action: 'override', to: 'Authorised', actor: 'admin@demo.dev', ts: '2026-12-05T11:00:00+00:00' }] })],
    me: 'admin@demo.dev',
    verify: { ok: false, broken_at: 7 },
    metrics: { requests_by_status: { 200: 5, 403: 2, 500: 1 } },
  });
  assert.deepEqual(items.map((i) => i.id), ['chain', 'requests', 'blocked', 'errors']);
  assert.match(items[1].label, /^1 role request/);
});

test('request status buckets and maker-checker blocking', () => {
  assert.deepEqual(statusCounts({ requests_by_status: { 200: 10, 201: 1, 401: 1, 403: 2, 404: 3, 502: 1 } }), { ok: 11, denied: 3, client: 3, server: 1, total: 18 });
  assert.deepEqual(blockedFor([mk('P', { status: 'exception', prepared_by: 'me' }), mk('Q', { status: 'approved', prepared_by: 'me' })], 'me').map((c) => c.id), ['P']);
});

test('journal merges both logs newest first and classifies kinds', () => {
  const j = journal(
    [
      { seq: 1, ts: '2026-12-05T10:00:00+00:00', actor: 'agent', event: 'routed', case_id: 'C1', detail: {} },
      { seq: 2, ts: '2026-12-05T12:00:00+00:00', actor: 'company@demo.dev', event: 'human_decision', case_id: 'C1', detail: { action: 'approve', from: 'pending_approval', to: 'approved' } },
    ],
    [
      { id: 'A1', category: 'auth', actor: 'admin@demo.dev', action: 'Signed in as admin', timestamp: '2026-12-05T11:00:00+00:00' },
      { id: 'A2', category: 'rbac', actor: 'admin@demo.dev', action: 'Changed x role', timestamp: '2026-12-05T13:00:00+00:00' },
      { id: 'A3', category: 'auth', actor: 'x', action: 'no time', timestamp: null },
    ],
  );
  assert.deepEqual(j.map((e) => e.kind), ['role', 'decision', 'access', 'pipeline']);
});

test('finance and daily trend use only what exists', () => {
  const cases = [
    mk('A'),
    mk('H1', { status: 'exception', decision: { route: 'exception' }, invoice: { fields: { total: { value: 200 } } }, duplicate_of: ['A'] }),
    mk('H2', { status: 'pending_approval', invoice: { fields: { total: { value: null } } } }),
  ];
  const f = finance(cases);
  assert.equal(f.exposure, 200);
  assert.deepEqual(f.unreadable, ['H2']);
  assert.deepEqual(f.overBudget, { n: 1, amount: 80, ids: ['H1'] });
  assert.deepEqual(f.duplicates, ['H1']);
  assert.equal(f.authorised, 1);
  assert.equal(f.held, 2);
  assert.equal(daily(cases).enough, false);
  assert.equal(daily([...cases, mk('Z', { created_at: '2026-12-07T10:00:00+00:00' })]).enough, true);
});
