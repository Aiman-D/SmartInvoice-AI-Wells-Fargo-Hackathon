import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';
import { fmtMoney } from '../invoice/shared';
import { flowOf } from './adminModel';

// Colours by outcome, from the design tokens.
const OUT_FILL = {
  submitted_to_sap: '#0E7C7B',
  approved: '#12A15E',
  rejected: '#C2261C',
  pending_approval: '#2251D1',
  exception: '#E08A12',
  other: '#5C6680',
};
const ROUTE_FILL = '#8E9DC0';
const ROUTE_TAB = {
  straight_through: 'invoice-integrations',
  human_review: 'invoice-exceptions',
  exception: 'invoice-exceptions',
  unrouted: 'invoice-controls',
};
const TAB_LABEL = { 'invoice-integrations': 'Integrations', 'invoice-exceptions': 'Exception queue', 'invoice-controls': 'Controls & audit' };

const W = 940;
const H = 320;
const NODE = 10;
const GAP = 18;
const X = [205, 470, 745];

const moneyLine = (m) =>
  [m.readable ? `${fmtMoney(m.amount)} readable` : null, m.unreadable ? `${m.unreadable} unreadable` : null].filter(Boolean).join(' · ') || 'no amounts';

function layout(flow) {
  const cols = [[{ id: 'all', label: 'Processed', ...flow.total }], flow.routes, flow.outcomes];
  const maxNodes = Math.max(...cols.map((c) => c.length));
  const unit = flow.total.n ? (H - GAP * (maxNodes - 1)) / flow.total.n : 0;
  const nodes = {};
  cols.forEach((col, ci) => {
    const used = col.reduce((s, n) => s + n.n * unit, 0) + GAP * (col.length - 1);
    let y = (H - used) / 2;
    for (const n of col) {
      nodes[`${ci}:${n.id}`] = { ...n, col: ci, x: X[ci], y, h: Math.max(2, n.n * unit), out: 0, in: 0 };
      y += n.n * unit + GAP;
    }
  });
  const band = (a, b, n, fill, meta) => {
    const t = n * unit;
    const y0 = a.y + a.out;
    const y1 = b.y + b.in;
    a.out += t;
    b.in += t;
    const x0 = a.x + NODE;
    const x1 = b.x;
    const mx = (x0 + x1) / 2;
    const d = `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1} L${x1},${y1 + t} C${mx},${y1 + t} ${mx},${y0 + t} ${x0},${y0 + t} Z`;
    return { d, fill, ...meta };
  };
  const links = [];
  for (const r of flow.routes)
    links.push(
      band(nodes['0:all'], nodes[`1:${r.id}`], r.n, ROUTE_FILL, { key: `all>${r.id}`, route: r.id, outcome: null, m: r, title: `Processed → ${r.label}` }),
    );
  for (const l of flow.links) {
    const r = flow.routes.find((x) => x.id === l.from);
    const o = flow.outcomes.find((x) => x.id === l.to);
    links.push(
      band(nodes[`1:${l.from}`], nodes[`2:${l.to}`], l.n, OUT_FILL[l.to], {
        key: `${l.from}>${l.to}`,
        route: l.from,
        outcome: l.to,
        m: l,
        title: `${r.label} → ${o.label}`,
      }),
    );
  }
  return { nodes: Object.values(nodes), links };
}

// Where every case stands now: current route, then current status. Band width = number of cases.
export function InvoiceFlow({ cases, onNavigate }) {
  const reduce = useReducedMotion();
  const flow = useMemo(() => flowOf(cases), [cases]);
  const { nodes, links } = useMemo(() => layout(flow), [flow]);
  const [hot, setHot] = useState(null);

  const lit = (l) => !hot || (hot.kind === 'link' ? hot.key === l.key : hot.col === 0 || l.route === hot.id || l.outcome === hot.id);
  const tabFor = (n) => (n.col === 2 ? n.tab : n.col === 1 ? ROUTE_TAB[n.id] : 'invoice-exceptions');
  const info = hot
    ? hot.kind === 'link'
      ? { title: hot.title, m: hot.m, ids: hot.m.ids, tab: hot.outcome ? flow.outcomes.find((o) => o.id === hot.outcome)?.tab : ROUTE_TAB[hot.route] }
      : { title: hot.label, m: hot, tab: tabFor(hot) }
    : null;

  if (!flow.total.n) {
    return (
      <p className="rounded-xl border border-dashed border-line-strong px-6 py-14 text-center text-sm text-ink-3">
        No invoices have been processed yet, so there is no flow to show.
      </p>
    );
  }

  return (
    <div>
      {/* desktop: flow diagram */}
      <div className="relative hidden md:block">
        <svg
          viewBox={`0 -30 ${W} ${H + 38}`}
          className="h-auto w-full overflow-visible"
          role="group"
          aria-label="Invoice flow: processed, current route, current status"
        >
          {[
            ['All cases', X[0] + NODE, 'end'],
            ['Current route', X[1], 'start'],
            ['Current status', X[2], 'start'],
          ].map(([t, x, anchor]) => (
            <text key={t} x={x} y={-14} textAnchor={anchor} className="fill-ink-3 text-[10px] font-semibold uppercase tracking-[0.12em]" aria-hidden="true">
              {t}
            </text>
          ))}
          {links.map((l, i) => (
            <motion.path
              key={l.key}
              d={l.d}
              fill={l.fill}
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: lit(l) ? (hot ? 0.62 : 0.36) : 0.08 }}
              transition={{ duration: reduce ? 0 : 0.45, delay: hot || reduce ? 0 : 0.15 + i * 0.04, ease: EASE_OUT }}
              onMouseEnter={() => setHot({ kind: 'link', ...l })}
              onMouseLeave={() => setHot(null)}
              onClick={() => onNavigate(l.outcome ? flow.outcomes.find((o) => o.id === l.outcome)?.tab : ROUTE_TAB[l.route])}
              className="cursor-pointer"
            >
              <title>{`${l.title}: ${l.m.n} case${l.m.n === 1 ? '' : 's'} · ${moneyLine(l.m)}`}</title>
            </motion.path>
          ))}
          {nodes.map((n) => {
            const left = n.col === 0;
            const tx = left ? n.x - 10 : n.x + NODE + 8;
            const ty = n.y + n.h / 2;
            return (
              <g
                key={`${n.col}:${n.id}`}
                role="button"
                tabIndex={0}
                aria-label={`${n.label}: ${n.n} case${n.n === 1 ? '' : 's'}, ${moneyLine(n)}. Open ${TAB_LABEL[tabFor(n)]}`}
                onMouseEnter={() => setHot({ kind: 'node', ...n })}
                onMouseLeave={() => setHot(null)}
                onFocus={() => setHot({ kind: 'node', ...n })}
                onBlur={() => setHot(null)}
                onClick={() => onNavigate(tabFor(n))}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onNavigate(tabFor(n)))}
                className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-accent [&:focus-visible>rect]:stroke-[3]"
              >
                <rect x={n.x} y={n.y} width={NODE} height={n.h} rx={2} fill={n.col === 2 ? OUT_FILL[n.id] : '#0B1530'} />
                <text
                  x={tx}
                  y={ty - 3}
                  textAnchor={left ? 'end' : 'start'}
                  className="fill-ink text-[13px] font-semibold"
                  style={{ paintOrder: 'stroke', stroke: '#FAF8F4', strokeWidth: 4 }}
                >
                  {n.label} <tspan className="fill-ink-3 font-mono font-normal">{n.n}</tspan>
                </text>
                <text
                  x={tx}
                  y={ty + 13}
                  textAnchor={left ? 'end' : 'start'}
                  className="fill-ink-3 text-[11px]"
                  style={{ paintOrder: 'stroke', stroke: '#FAF8F4', strokeWidth: 4 }}
                >
                  {moneyLine(n)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* phones: the same data as a list */}
      <ul className="space-y-4 md:hidden" aria-label="Invoice flow by route">
        {flow.routes.map((r) => (
          <li key={r.id} className="border-l-2 border-navy-300 pl-3">
            <button
              type="button"
              onClick={() => onNavigate(ROUTE_TAB[r.id])}
              className="flex w-full items-baseline justify-between gap-2 rounded text-left focus-ring"
            >
              <span className="text-sm font-semibold text-ink">{r.label}</span>
              <span className="font-mono text-xs text-ink-2">{r.n}</span>
            </button>
            <ul className="mt-1.5 space-y-1">
              {flow.links
                .filter((l) => l.from === r.id)
                .map((l) => {
                  const o = flow.outcomes.find((x) => x.id === l.to);
                  return (
                    <li key={l.to}>
                      <button type="button" onClick={() => onNavigate(o.tab)} className="flex w-full items-center gap-2 rounded text-left text-xs focus-ring">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: OUT_FILL[l.to] }} aria-hidden="true" />
                        <span className="flex-1 text-ink-2">{o.label}</span>
                        <span className="font-mono text-ink">{l.n}</span>
                      </button>
                    </li>
                  );
                })}
            </ul>
          </li>
        ))}
      </ul>

      {/* hover / focus readout */}
      <div className="mt-3 min-h-[3.25rem] border-t border-dotted border-line-strong pt-2.5 text-xs" aria-live="polite">
        {info ? (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-semibold text-ink">{info.title}</span>
            <span className="font-mono text-ink-2">
              {info.m.n} case{info.m.n === 1 ? '' : 's'}
            </span>
            <span className="text-ink-3">{moneyLine(info.m)}</span>
            {info.ids && <span className="font-mono text-2xs text-ink-3">{info.ids.join(', ')}</span>}
            {info.tab && (
              <span className="ml-auto inline-flex items-center gap-1 text-2xs text-accent">
                Click to open {TAB_LABEL[info.tab]} <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </span>
            )}
          </div>
        ) : (
          <p className="text-ink-3">Hover or focus a band to read its cases and amounts. A snapshot of current state, not work in flight.</p>
        )}
      </div>
    </div>
  );
}
