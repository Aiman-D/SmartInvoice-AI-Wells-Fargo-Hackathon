import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Crosshair, Search, ChevronLeft, ChevronRight, MapPinOff, AlertOctagon, AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Tooltip } from '../ui/Tooltip';
import { EASE_OUT } from '../ui/motion';
import { issues } from '../invoice/Verdict';
import { pct } from '../invoice/shared';
import { DOC_LABEL, DOCS, documentEvidence, flaggedFields, hasBox, humanize, showValue } from './caseEvidence';

// ---------------------------------------------------------------------------
// Tab bar: underlined, horizontally scrollable on narrow screens
// ---------------------------------------------------------------------------
export function InspectorTabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" aria-label="Evidence inspector" className="-mb-px flex gap-5 overflow-x-auto border-b border-line px-1">
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={active}
            aria-controls={`panel-${t.id}`}
            onClick={() => onChange(t.id)}
            className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t py-2.5 text-[13px] font-medium transition-colors focus-ring ${
              active ? 'text-ink' : 'text-ink-3 hover:text-ink'
            }`}
          >
            {t.label}
            {typeof t.count === 'number' && (
              <span
                className={`rounded px-1 text-2xs tabular ${t.tone === 'danger' ? 'bg-danger-soft text-danger' : t.tone === 'warn' ? 'bg-warn-soft text-warn' : 'bg-subtle text-ink-3'}`}
              >
                {t.count}
              </span>
            )}
            {active && (
              <motion.span
                layoutId="inspector-tab"
                className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-accent"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

const STATUS_STYLE = {
  FAIL: {
    icon: AlertOctagon,
    text: 'text-danger',
    pill: 'bg-danger text-white',
    rule: 'bg-danger',
  },
  REVIEW: {
    icon: AlertTriangle,
    text: 'text-warn',
    pill: 'bg-warn text-white',
    rule: 'bg-warn',
  },
  PASS: {
    icon: CheckCircle2,
    text: 'text-ok',
    pill: 'bg-ok-soft text-ok',
    rule: 'bg-ok',
  },
};

// One piece of check evidence as a chip; locatable when it points at a box on a document we can show.
export function EvidenceChip({ check, e, i, focusKey, onLocate, currency }) {
  const key = `chk.${check.id}.${i}`;
  const locatable = DOCS.includes(e.doc) && hasBox(e.source);
  const value = showValue(e.value, e.field, currency);
  const label = `${DOC_LABEL[e.doc] || e.doc} · ${humanize(e.field)}`;
  const content = (
    <>
      {locatable ? <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" /> : <MapPinOff className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />}
      <span className="shrink-0 text-ink-3">{label}</span>
      {value && <span className="truncate font-mono text-ink">{value}</span>}
    </>
  );
  const base = 'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-2xs';
  if (!locatable)
    return (
      <span
        className={`${base} border-dashed border-line-strong bg-surface text-ink-3`}
        title={e.doc === 'master' ? 'From master data, not a document' : 'No location on the document'}
      >
        {content}
      </span>
    );
  return (
    <button
      type="button"
      onClick={() =>
        onLocate({
          key,
          doc: e.doc,
          source: e.source,
          label: `${check.name}`,
          value,
          tone: check.status,
        })
      }
      aria-pressed={focusKey === key}
      className={`${base} transition-colors focus-ring ${
        focusKey === key ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-2 hover:border-accent/50 hover:bg-accent-soft/60'
      }`}
    >
      {content}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Evidence tab: discrepancies first, then every value read from the visible document
// ---------------------------------------------------------------------------
export function EvidencePanel({ c, doc, currency, focusKey, onLocate, onPreview }) {
  const [q, setQ] = useState('');
  const open = issues(c);
  const flagged = useMemo(() => flaggedFields(c.checks), [c.checks]);
  const rows = useMemo(() => documentEvidence(c, doc, currency), [c, doc, currency]);
  const fields = rows.filter((r) => r.kind === 'field');
  const shown = fields.filter((r) => !q || `${r.label} ${r.value}`.toLowerCase().includes(q.toLowerCase()));

  // every locatable piece of failing evidence, in order, for "step through"
  const walk = useMemo(
    () =>
      open.flatMap((k) =>
        (k.evidence || [])
          .map((e, i) => ({ k, e, i }))
          .filter(({ e }) => DOCS.includes(e.doc) && hasBox(e.source))
          .map(({ k, e, i }) => ({
            key: `chk.${k.id}.${i}`,
            doc: e.doc,
            source: e.source,
            label: k.name,
            value: showValue(e.value, e.field, currency),
            tone: k.status,
          })),
      ),
    [open, currency],
  );
  const at = walk.findIndex((w) => w.key === focusKey);
  const step = (d) => walk.length && onLocate(walk[(at + d + walk.length) % walk.length]);

  return (
    <div className="space-y-7">
      {/* Discrepancies */}
      <section aria-labelledby="disc-h">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 id="disc-h" className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
            {open.length ? `Discrepancies · ${open.length}` : 'Discrepancies'}
          </h3>
          {walk.length > 1 && (
            <div className="flex items-center gap-1 text-2xs text-ink-3">
              <span className="tabular">{at >= 0 ? `${at + 1} / ${walk.length}` : `${walk.length} on the documents`}</span>
              <button
                type="button"
                onClick={() => step(-1)}
                aria-label="Previous discrepancy"
                className="rounded p-1 hover:bg-subtle hover:text-ink focus-ring"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => step(1)} aria-label="Next discrepancy" className="rounded p-1 hover:bg-subtle hover:text-ink focus-ring">
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
        {open.length ? (
          <ol className="space-y-2.5">
            {open.map((k, idx) => {
              const s = STATUS_STYLE[k.status] || STATUS_STYLE.REVIEW;
              return (
                <motion.li
                  key={k.id}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.3,
                    delay: Math.min(idx, 6) * 0.05,
                    ease: EASE_OUT,
                  }}
                  className="relative overflow-hidden rounded-lg border border-line bg-surface py-3 pl-4 pr-3"
                >
                  <span className={`absolute inset-y-0 left-0 w-[3px] ${s.rule}`} aria-hidden="true" />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wider ${s.pill}`}>
                      {k.status === 'FAIL' ? 'Fail' : 'Review'}
                    </span>
                    <span className="text-[13px] font-semibold text-ink">{k.name}</span>
                    {k.severity === 'critical' && <span className="text-2xs font-medium text-ink-3">critical</span>}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">{k.reason}</p>
                  {(k.evidence || []).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {k.evidence.map((e, i) => (
                        <EvidenceChip key={i} check={k} e={e} i={i} focusKey={focusKey} onLocate={onLocate} currency={currency} />
                      ))}
                    </div>
                  )}
                </motion.li>
              );
            })}
          </ol>
        ) : (
          <p className="flex items-center gap-2 rounded-lg border border-ok/25 bg-ok-soft px-3 py-2.5 text-xs text-ok">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> No discrepancies — all {(c.checks || []).length} checks passed.
          </p>
        )}
      </section>

      {/* Fields on the visible document */}
      <section aria-labelledby="fields-h">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 id="fields-h" className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
            Read from the {DOC_LABEL[doc].toLowerCase()} · {fields.length}
          </h3>
          <label className="relative">
            <span className="sr-only">Filter fields</span>
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter"
              className="h-7 w-32 rounded-md border border-line bg-surface pl-6 pr-2 text-xs text-ink placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
            />
          </label>
        </div>
        {!fields.length ? (
          <p className="text-xs text-ink-3">No values were extracted from this document.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line" onMouseLeave={() => onPreview(null)}>
            {shown.map((r) => (
              <FieldRow key={r.key} r={r} flag={flagged[`${doc}.${r.field}`]} selected={focusKey === r.key} onLocate={onLocate} onPreview={onPreview} />
            ))}
            {!shown.length && <li className="py-3 text-xs text-ink-3">No field matches “{q}”.</li>}
          </ul>
        )}
      </section>

      <LineItems c={c} doc={doc} currency={currency} focusKey={focusKey} onLocate={onLocate} onPreview={onPreview} flagged={flagged} />
    </div>
  );
}

function FieldRow({ r, flag, selected, onLocate, onPreview }) {
  const locatable = hasBox(r.source);
  const target = {
    key: r.key,
    doc: r.doc,
    source: r.source,
    label: r.label,
    value: r.value,
    tone: flag || 'accent',
  };
  const conf = typeof r.confidence === 'number' ? r.confidence : null;
  return (
    <li id={`ev-${r.key.replace(/\./g, '-')}`}>
      <button
        type="button"
        onClick={() => onLocate(target)}
        onMouseEnter={() => locatable && onPreview(target)}
        onFocus={() => locatable && onPreview(target)}
        aria-pressed={selected}
        className={`group relative grid w-full grid-cols-[minmax(7rem,38%)_1fr_auto] items-start gap-3 px-2 py-2 text-left transition-colors focus-ring ${
          selected ? 'bg-accent-soft' : 'hover:bg-subtle/70'
        }`}
      >
        {selected && <motion.span layoutId="field-selected" className="absolute inset-y-0 left-0 w-[2px] bg-accent" aria-hidden="true" />}
        <span className="flex items-center gap-1.5 pt-px text-xs text-ink-3">
          {flag && (
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${flag === 'FAIL' ? 'bg-danger' : 'bg-warn'}`}
              title={flag === 'FAIL' ? 'Cited by a failed check' : 'Cited by a check needing review'}
            />
          )}
          <span className="truncate">{r.label}</span>
        </span>
        <span className={`min-w-0 break-words text-[13px] ${r.value ? 'font-medium text-ink' : 'italic text-ink-3'}`}>
          <span className="line-clamp-3">{r.value || 'Not found'}</span>
          {r.source?.method && (
            <span className="mt-0.5 block text-2xs font-normal not-italic text-ink-3">
              {r.source.method}
              {conf !== null && ` · ${pct(conf)}`}
            </span>
          )}
        </span>
        <span className="flex items-center gap-2 pt-0.5">
          {conf !== null && (
            <span className="h-1 w-8 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
              <span
                className={`block h-full ${conf >= 0.85 ? 'bg-ok' : conf >= 0.6 ? 'bg-warn' : 'bg-danger'}`}
                style={{ width: `${Math.round(conf * 100)}%` }}
              />
            </span>
          )}
          {locatable ? (
            <Crosshair
              className={`h-3.5 w-3.5 transition-colors ${selected ? 'text-accent' : 'text-ink-3/50 group-hover:text-accent'}`}
              aria-label="Show on document"
            />
          ) : (
            <Tooltip content="No location on the document">
              <MapPinOff className="h-3.5 w-3.5 text-ink-3/50" aria-label="No location on the document" />
            </Tooltip>
          )}
        </span>
      </button>
    </li>
  );
}

// Line items with the AI line-match result; every numeric cell can be located on the document.
function LineItems({ c, doc, currency, focusKey, onLocate, onPreview, flagged }) {
  const lines = c?.[doc]?.line_items || [];
  if (!lines.length) return null;
  const linesFlag = flagged[`${doc}.line_items`];
  return (
    <section aria-labelledby="lines-h">
      <h3 id="lines-h" className="mb-2 flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
        Line items · {lines.length}
        {linesFlag && (
          <span className={`h-1.5 w-1.5 rounded-full ${linesFlag === 'FAIL' ? 'bg-danger' : 'bg-warn'}`} title="Cited by a check that did not pass" />
        )}
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-y border-line text-2xs uppercase tracking-wider text-ink-3">
              <th className="py-1.5 pr-2 font-medium">Item</th>
              <th className="px-2 py-1.5 text-right font-medium">Qty</th>
              <th className="px-2 py-1.5 text-right font-medium">Rate</th>
              <th className="py-1.5 pl-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lines.map((l, i) => {
              const name = l.item?.value ?? l.item ?? `Line ${i + 1}`;
              return (
                <tr key={i} className="align-top">
                  <td className="py-2 pr-2">
                    <div className="font-medium text-ink">{String(name)}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5" title={l.match?.reason || ''}>
                      <code className="font-mono text-2xs text-ink-3">
                        {l.match?.applied === false ? `OTHER (AI suggests ${l.match.suggested})` : (l.service_code?.value ?? l.service_code)}
                      </code>
                      {l.match && (
                        <Badge variant={l.match.applied === false ? 'warn' : 'accent'} className="normal-case">
                          <Sparkles className="h-3 w-3" aria-hidden="true" /> AI {pct(l.match.confidence)}
                        </Badge>
                      )}
                    </div>
                  </td>
                  {['qty', 'unit_rate', 'amount'].map((part) => {
                    const f = l[part];
                    const key = `${doc}.line.${i}.${part}`;
                    const value = showValue(f?.value, part, currency);
                    const ok = hasBox(f?.source);
                    const target = {
                      key,
                      doc,
                      source: f?.source,
                      label: `${name} · ${part === 'unit_rate' ? 'rate' : part}`,
                      value,
                      tone: linesFlag || 'accent',
                    };
                    return (
                      <td key={part} className={`py-1 text-right ${part === 'amount' ? 'pl-2' : 'px-2'}`}>
                        <button
                          type="button"
                          disabled={!ok}
                          onClick={() => onLocate(target)}
                          onMouseEnter={() => ok && onPreview(target)}
                          onMouseLeave={() => onPreview(null)}
                          aria-pressed={focusKey === key}
                          className={`rounded px-1.5 py-1 tabular transition-colors focus-ring ${part === 'amount' ? 'font-semibold' : ''} ${
                            focusKey === key ? 'bg-accent-soft text-accent-ink' : ok ? 'text-ink hover:bg-subtle' : 'cursor-default text-ink'
                          }`}
                        >
                          {value || '—'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Checks tab: per-group pass/review/fail bars (click to filter) and the full list with evidence
// ---------------------------------------------------------------------------
const GROUP_LABEL = {
  completeness: 'Completeness',
  work_order: 'Work order match',
  quantity: 'Quantities',
  duplicate: 'Duplicates',
  contract: 'Contract & rates',
  security: 'Security screen',
};

export function ChecksPanel({ c, currency, focusKey, onLocate }) {
  const [group, setGroup] = useState(null);
  const checks = c.checks || [];
  const groups = useMemo(() => {
    const g = {};
    checks.forEach((k) => {
      const id = k.group || 'other';
      g[id] ||= { id, PASS: 0, REVIEW: 0, FAIL: 0, total: 0 };
      g[id][k.status] = (g[id][k.status] || 0) + 1;
      g[id].total += 1;
    });
    return Object.values(g).sort((a, b) => b.FAIL - a.FAIL || b.REVIEW - a.REVIEW);
  }, [checks]);
  const RANK = { FAIL: 0, REVIEW: 1, PASS: 2 };
  const list = checks.filter((k) => !group || (k.group || 'other') === group).sort((a, b) => (RANK[a.status] ?? 1) - (RANK[b.status] ?? 1));

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">By group</h3>
          {group && (
            <button type="button" onClick={() => setGroup(null)} className="text-2xs font-medium text-accent hover:text-accent-hover focus-ring rounded">
              Show all groups
            </button>
          )}
        </div>
        <ul className="space-y-1">
          {groups.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => setGroup(group === g.id ? null : g.id)}
                aria-pressed={group === g.id}
                className={`grid w-full grid-cols-[8.5rem_1fr_3rem] items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors focus-ring ${group === g.id ? 'bg-accent-soft' : 'hover:bg-subtle'}`}
              >
                <span className="truncate text-xs text-ink">{GROUP_LABEL[g.id] || humanize(g.id)}</span>
                <span className="flex h-2 overflow-hidden rounded-full bg-subtle" aria-label={`${g.PASS} passed, ${g.REVIEW} review, ${g.FAIL} failed`}>
                  {['PASS', 'REVIEW', 'FAIL'].map((s) =>
                    g[s] ? (
                      <motion.span
                        key={s}
                        className={s === 'PASS' ? 'bg-ok' : s === 'REVIEW' ? 'bg-warn' : 'bg-danger'}
                        initial={{ width: 0 }}
                        animate={{ width: `${(g[s] / g.total) * 100}%` }}
                        transition={{ duration: 0.6, ease: EASE_OUT }}
                      />
                    ) : null,
                  )}
                </span>
                <span className="text-right text-2xs tabular text-ink-3">
                  {g.PASS}/{g.total}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <ul className="divide-y divide-line border-y border-line">
        <AnimatePresence initial={false}>
          {list.map((k) => {
            const s = STATUS_STYLE[k.status] || STATUS_STYLE.REVIEW;
            const Icon = s.icon;
            return (
              <motion.li key={k.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex gap-3 py-2.5">
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${s.text}`} aria-label={k.status} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[13px] font-medium text-ink">{k.name}</span>
                    <span className="text-2xs text-ink-3">{GROUP_LABEL[k.group] || humanize(k.group || 'other')}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-2">{k.reason}</p>
                  {(k.evidence || []).length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {k.evidence.map((e, i) => (
                        <EvidenceChip key={i} check={k} e={e} i={i} focusKey={focusKey} onLocate={onLocate} currency={currency} />
                      ))}
                    </div>
                  )}
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}
