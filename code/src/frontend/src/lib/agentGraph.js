// The agent pipeline as columns of LangGraph nodes (same graph the backend compiles in agent.py),
// and which nodes ran for one case, read from the case trace.
export const GRAPH = [
  [{ id: 'plan', label: 'Plan' }],
  [{ id: 'extract_invoice', label: 'Extract invoice' }],
  [{ id: 'vision_assist', label: 'AI vision', optional: 'Only when the extractor is unsure' }],
  [{ id: 'work_order', label: 'Find work order' }],
  [{ id: 'master_data', label: 'Supplier, contract, approval' }],
  [{ id: 'match_lines', label: 'Match lines (AI)' }, { id: 'analyse_notes', label: 'Read notes (rules + AI)' },
    { id: 'screen_text', label: 'Screen text (AI)' }],
  [{ id: 'run_checks', label: 'Run checks' }],
  [{ id: 'classify', label: 'Classify' }],
  [{ id: 'decide', label: 'Decide' }],
];

// Trace steps written inside a node under a tool-level name.
const NODE_OF = {
  extract_work_order: 'work_order', lookup_work_order: 'work_order',
  lookup_supplier: 'master_data', find_contract: 'master_data', approval_for: 'master_data', accounting_for: 'master_data',
  approver_precedent: 'classify',
};
const WORSE = { ok: 0, review: 1, disagreement: 1, error: 2 };

// { nodeId: { status, ms, summaries[] } } for nodes that ran. Missing node = skipped.
export function nodeRuns(trace) {
  const out = {};
  for (const t of trace || []) {
    const id = NODE_OF[t.step] || t.step;
    const r = out[id] || (out[id] = { status: 'ok', ms: 0, summaries: [] });
    if ((WORSE[t.status] ?? 1) > (WORSE[r.status] ?? 1)) r.status = t.status;
    r.ms += Number(t.ms) || 0;
    if (t.summary) r.summaries.push(t.summary);
  }
  return out;
}
