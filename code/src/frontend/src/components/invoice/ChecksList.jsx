import React, { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

const TONE = { PASS: 'ok', FAIL: 'danger', REVIEW: 'warn' };

function groupChecks(checks) {
  const groups = {};
  checks.forEach((c) => (groups[c.group || 'other'] ||= []).push(c));
  return Object.entries(groups).map(([name, list]) => ({
    name,
    list,
    fail: list.filter((c) => c.status === 'FAIL').length,
    review: list.filter((c) => c.status === 'REVIEW').length,
  }));
}

function CheckRow({ c }) {
  return (
    <li className="flex gap-3 px-3 py-2">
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
  );
}

// Checks grouped by area. Each group collapses; groups with a failed or review check start open.
export function ChecksList({ checks = [] }) {
  const groups = useMemo(() => groupChecks(checks), [checks]);
  const [open, setOpen] = useState(() =>
    Object.fromEntries(groups.map((g) => [g.name, g.fail + g.review > 0])),
  );
  const isOpen = (name) => open[name] ?? false;
  const setAll = (value) => setOpen(Object.fromEntries(groups.map((g) => [g.name, value])));
  const allOpen = groups.every((g) => isOpen(g.name));

  if (!groups.length) return <p className="text-xs text-ink-3">No checks recorded.</p>;

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button size="xs" variant="ghost" onClick={() => setAll(!allOpen)}>
          {allOpen ? 'Collapse all' : 'Expand all'}
        </Button>
      </div>
      {groups.map((g) => {
        const expanded = isOpen(g.name);
        const passed = g.list.length - g.fail - g.review;
        const panelId = `checks-${g.name}`;
        return (
          <div key={g.name} className="rounded-md border border-line">
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setOpen((prev) => ({ ...prev, [g.name]: !expanded }))}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-subtle/60 ${
                expanded ? 'border-b border-line' : ''
              }`}
            >
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 text-ink-3 transition-transform ${expanded ? 'rotate-90' : ''}`}
              />
              <span className="flex-1 text-xs font-medium capitalize text-ink">{g.name.replace(/_/g, ' ')}</span>
              <span className="flex flex-wrap items-center justify-end gap-1.5">
                {g.fail > 0 && <Badge variant="danger">{g.fail} fail</Badge>}
                {g.review > 0 && <Badge variant="warn">{g.review} review</Badge>}
                <span className="text-2xs text-ink-3 tabular">
                  {passed} of {g.list.length} passed
                </span>
              </span>
            </button>
            {expanded && (
              <ul id={panelId} className="divide-y divide-line">
                {g.list.map((c) => (
                  <CheckRow key={c.id} c={c} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
