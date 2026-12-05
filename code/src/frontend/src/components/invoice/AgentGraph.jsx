import React from 'react';
import { ChevronRight } from 'lucide-react';
import { GRAPH, nodeRuns } from '../../lib/agentGraph';

const TONE = {
  ok: 'border-ok/50 bg-ok-soft text-ink',
  review: 'border-warn/60 bg-warn-soft text-ink',
  disagreement: 'border-warn/60 bg-warn-soft text-ink',
  error: 'border-danger/60 bg-danger-soft text-ink',
};

// The LangGraph pipeline for one case: green ran fine, amber raised something for review, grey was skipped.
export function AgentGraph({ trace }) {
  const runs = nodeRuns(trace);
  return (
    <div>
      <div className="flex items-center gap-1 overflow-x-auto pb-2">
        {GRAPH.map((col, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />}
            <div className={`flex shrink-0 flex-col gap-1 ${col.length > 1 ? 'rounded border border-dashed border-line p-1' : ''}`}>
              {col.map((n) => {
                const r = runs[n.id];
                const tip = r ? r.summaries.join(' ') : (n.optional || 'Not run for this case');
                return (
                  <div key={n.id} title={tip}
                    className={`w-28 rounded border px-2 py-1 text-2xs ${r ? TONE[r.status] || TONE.review : 'border-dashed border-line text-ink-3'}`}>
                    <div className="font-medium leading-tight">{n.label}</div>
                    <div className="text-ink-3">{r ? `${r.status} · ${r.ms < 1 ? '<1' : Math.round(r.ms)} ms` : 'skipped'}</div>
                  </div>
                );
              })}
            </div>
          </React.Fragment>
        ))}
      </div>
      <p className="mt-1 text-2xs text-ink-3">
        LangGraph pipeline. The three readers in the dashed box run in parallel; AI vision runs only when the
        extractor is unsure. Rules decide the result; AI steps can only add review flags. Hover a step for detail.
      </p>
    </div>
  );
}
