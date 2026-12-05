import React from 'react';
import { Badge } from '../ui/Badge';

const TONE = { PASS: 'ok', FAIL: 'danger', REVIEW: 'warn' };

export function ChecksList({ checks = [] }) {
  const groups = {};
  checks.forEach((c) => (groups[c.group || 'other'] ||= []).push(c));
  return (
    <div className="space-y-4">
      {Object.entries(groups).map(([g, list]) => (
        <div key={g}>
          <div className="eyebrow mb-1.5 capitalize">{g.replace(/_/g, ' ')}</div>
          <ul className="divide-y divide-line rounded border border-line">
            {list.map((c) => (
              <li key={c.id} className="flex gap-3 px-3 py-2">
                <Badge variant={TONE[c.status] || 'neutral'} className="h-fit w-14 justify-center">{c.status}</Badge>
                <div className="min-w-0 text-xs">
                  <div className="font-medium text-ink">{c.name}</div>
                  <div className="text-ink-2">{c.reason}</div>
                  {(c.evidence || []).length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {c.evidence.map((e, i) => (
                        <span key={i} className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs text-ink-2">
                          {e.doc}.{e.field}: {String(e.value)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
