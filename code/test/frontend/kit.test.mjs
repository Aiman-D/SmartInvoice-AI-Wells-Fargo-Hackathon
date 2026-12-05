// Offline Node tests for the frontend logic (run with `npm test` in code/src/frontend).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreTransaction } from '../../src/frontend/src/lib/fraudEngine.js';
import { MOCK_ITEMS, computeMockMetrics, buildLocalMockAnalysis } from '../../src/frontend/src/lib/mockData.js';

test('offline seed alerts match the explainable engine', () => {
  for (const item of MOCK_ITEMS) {
    const r = scoreTransaction(item.metadata.features);
    assert.equal(r.score, item.score, item.id);
    assert.equal(r.priority, item.priority, item.id);
  }
});

test('engine is deterministic and every point has a reason', () => {
  const f = MOCK_ITEMS[0].metadata.features;
  const a = scoreTransaction(f);
  assert.deepEqual(a, scoreTransaction(f));
  assert.equal(a.score, Math.min(99, a.base_points + a.reasons.reduce((s, r) => s + r.points, 0)));
  assert.equal(a.typology, 'account_takeover');
  assert.equal(a.sar_review_required, true);
});

test('engine tolerates bad input', () => {
  const r = scoreTransaction({ amount: 'oops', mcc_risk: 'HIGH' });
  assert.ok(r.score >= 0 && r.score <= 99);
  assert.ok(r.reasons.some((x) => x.code === 'MCC_HIGH'));
});

test('offline metrics and analysis fallbacks work', () => {
  const m = computeMockMetrics(MOCK_ITEMS);
  assert.equal(m.total_records, MOCK_ITEMS.length);
  const a = buildLocalMockAnalysis('Account takeover: new device, wire to watchlist beneficiary', 'Fraud');
  assert.ok(a.risk_score >= 75);
});
