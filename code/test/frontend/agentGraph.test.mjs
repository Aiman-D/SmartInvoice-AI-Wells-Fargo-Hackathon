import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRAPH, nodeRuns } from '../../src/frontend/src/lib/agentGraph.js';

test('graph lists every pipeline node once, with the three parallel readers in one column', () => {
  const ids = GRAPH.flat().map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(GRAPH[5].map((n) => n.id), ['match_lines', 'analyse_notes', 'screen_text']);
});

test('trace steps fold into their node; worst status wins; skipped nodes are absent', () => {
  const runs = nodeRuns([
    { step: 'lookup_work_order', status: 'ok', ms: 2, summary: 'found' },
    { step: 'extract_work_order', status: 'ok', ms: 3 },
    { step: 'lookup_supplier', status: 'ok', ms: 1 },
    { step: 'find_contract', status: 'review', ms: 1, summary: 'expired' },
    { step: 'analyse_notes', status: 'disagreement', ms: 5 },
  ]);
  assert.equal(runs.work_order.ms, 5);
  assert.equal(runs.master_data.status, 'review');
  assert.equal(runs.analyse_notes.status, 'disagreement');
  assert.equal(runs.vision_assist, undefined);
});
