import React from 'react';
import { BookOpen } from 'lucide-react';

// Policy and contract clauses an answer relies on. Each clause shows its ID, so a person can check the source.
export function PolicyCitations({ citations, note, compact = false }) {
  if (!citations?.length && !note) return null;
  return (
    <div className={`rounded-md border border-line ${compact ? 'bg-surface' : 'bg-subtle'} px-3 py-2`}>
      <div className="mb-1.5 flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-ink-3">
        <BookOpen className="h-3.5 w-3.5" /> Policy basis
      </div>
      <ul className="space-y-1.5">
        {(citations || []).map((c) => (
          <li key={c.id} className="text-xs">
            <details>
              <summary className="cursor-pointer text-ink">
                <code className="mr-1.5 rounded bg-accent-soft px-1 font-mono text-accent-ink">{c.id}</code>
                {c.title}
              </summary>
              <p className="mt-1 pl-1 text-ink-2">{c.text}</p>
              {c.doc && <p className="mt-0.5 pl-1 text-2xs text-ink-3">{c.doc}</p>}
            </details>
          </li>
        ))}
      </ul>
      {note && <p className="mt-1.5 text-2xs text-warn">{note}</p>}
    </div>
  );
}
