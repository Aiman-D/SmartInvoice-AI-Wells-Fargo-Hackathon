import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ShieldCheck, ShieldAlert, ShieldQuestion, ArrowUpRight } from 'lucide-react';
import { statusCounts } from './adminModel';

// Where a figure comes from. Every row carries one of these so live, counted, simulated and missing never blur.
const TAGS = {
  live: { label: 'Live', cls: 'bg-[#5FD4CF]/15 text-[#7FE0D8] ring-[#5FD4CF]/30' },
  restart: { label: 'Since restart', cls: 'bg-white/10 text-navy-100 ring-white/15' },
  records: { label: 'From records', cls: 'bg-white/10 text-navy-100 ring-white/15' },
  simulated: { label: 'Simulated', cls: 'bg-[#F5B85C]/15 text-[#F5C77E] ring-[#F5B85C]/30' },
  none: { label: 'Not reported', cls: 'bg-transparent text-navy-300 ring-white/15 italic' },
};

function Tag({ kind }) {
  const t = TAGS[kind];
  return <span className={`inline-flex shrink-0 rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.08em] ring-1 ${t.cls}`}>{t.label}</span>;
}

function Row({ label, tag, children, sub }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-2">
      <dt className="min-w-0">
        <span className="block text-xs text-navy-200">{label}</span>
        {sub && <span className="block text-2xs text-navy-300">{sub}</span>}
      </dt>
      <dd className="flex items-center gap-2 text-right">
        <span className="font-mono text-[13px] text-white">{children}</span>
        <Tag kind={tag} />
      </dd>
    </div>
  );
}

const uptime = (s) => {
  if (!s && s !== 0) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};

function AuditSeal({ verify, verifyError, onOpen }) {
  const reduce = useReducedMotion();
  if (verify?.ok === false) {
    return (
      <motion.button
        type="button"
        onClick={onOpen}
        initial={reduce ? false : { scale: 0.98 }}
        animate={{ scale: 1 }}
        className="block w-full rounded-xl bg-danger p-4 text-left text-white ring-2 ring-[#FF9C8F] focus-visible:outline-none focus-visible:ring-4"
        role="alert"
      >
        <div className="flex items-center gap-2 text-lg font-semibold">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" /> Audit chain broken
        </div>
        <p className="mt-1 text-xs text-white/90">
          Verification failed{verify.broken_at ? ` at entry ${verify.broken_at}` : ''} of {verify.entries}. The record may have been altered. Open Controls
          &amp; audit now.
        </p>
      </motion.button>
    );
  }
  if (!verify) {
    return (
      <div className="rounded-xl border border-dashed border-white/25 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldQuestion className="h-5 w-5 text-navy-300" aria-hidden="true" /> Audit chain not verified
        </div>
        <p className="mt-1 text-xs text-navy-300">{verifyError || 'The verification endpoint did not respond.'}</p>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group block w-full rounded-xl border border-[#5FD4CF]/30 bg-[#5FD4CF]/[0.08] p-4 text-left transition-colors hover:bg-[#5FD4CF]/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-lg font-semibold text-white">
          <ShieldCheck className="h-6 w-6 text-[#5FD4CF]" aria-hidden="true" /> Audit chain intact
        </span>
        <Tag kind="live" />
      </div>
      <p className="mt-1 text-xs text-navy-200">
        All <span className="font-mono text-white">{verify.entries}</span> hash-chained entries verified on load.
      </p>
      {verify.head_hash && (
        <p className="mt-1 truncate font-mono text-2xs text-navy-300" title={verify.head_hash}>
          head {verify.head_hash}
        </p>
      )}
      <span className="mt-2 inline-flex items-center gap-1 text-2xs text-[#7FE0D8] group-hover:underline">
        Open Controls &amp; audit <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
      </span>
    </button>
  );
}

// The one navy panel: live service health, counters since restart, simulated integrations, and what is not reported.
export function SystemIntegrity({ health, metrics, verify, verifyError, cost, jobs, sap, mail, onNavigate }) {
  const s = statusCounts(metrics);
  const running = (jobs || []).filter((j) => j.status === 'running' || j.status === 'queued').length;
  return (
    <section aria-labelledby="integrity-title" className="rounded-2xl bg-navy-gradient p-5 text-navy-100 shadow-pop ring-1 ring-navy-800 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="integrity-title" className="font-editorial text-[24px] leading-tight text-white">
          System integrity
        </h2>
        <span className={`inline-flex items-center gap-1.5 text-2xs ${health.connected ? 'text-[#7FE0D8]' : 'text-[#FF9C8F]'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${health.connected ? 'bg-[#5FD4CF]' : 'bg-[#FF9C8F]'}`} aria-hidden="true" />
          {health.connected ? 'API connected' : health.checking ? 'checking…' : 'API unreachable'}
        </span>
      </div>

      <div className="mt-4">
        <AuditSeal verify={verify} verifyError={verifyError} onOpen={() => onNavigate('invoice-controls')} />
      </div>

      <dl className="mt-4 divide-y divide-white/10">
        <Row label="API response time" tag="live" sub={`uptime ${uptime(health.uptime)}`}>
          {health.latencyMs != null ? `${health.latencyMs} ms` : '—'}
        </Row>
        <Row label="AI provider" tag="live">
          {health.aiProvider || '—'}
        </Row>
        <Row
          label="Requests served"
          tag="restart"
          sub={metrics ? `${s.denied} denied (401/403) · ${s.client} other 4xx · ${s.server} server errors` : 'metrics unavailable'}
        >
          {metrics ? metrics.requests_total : '—'}
        </Row>
        <Row label="Average request latency" tag="restart">
          {metrics ? `${Math.round(metrics.avg_latency_ms)} ms` : '—'}
        </Row>
        <Row label="Rate-limited requests" tag="restart">
          {metrics ? metrics.rate_limited_total : '—'}
        </Row>
        <Row label="Document cache hit rate" tag="restart" sub={metrics?.cache ? `${metrics.cache.hits} hits · ${metrics.cache.misses} misses` : ''}>
          {metrics?.cache ? `${Math.round(metrics.cache.hit_rate * 100)}%` : '—'}
        </Row>
        <Row label="Background jobs" tag="restart" sub={jobs ? `${running} running or queued now` : ''}>
          {metrics ? `${metrics.jobs_finished_total}/${metrics.jobs_started_total} done` : '—'}
        </Row>
        <Row label="Processing time p50 · p95" tag="records" sub={cost ? `across ${cost.invoices} case traces` : ''}>
          {cost ? `${Math.round(cost.p50_ms)} · ${Math.round(cost.p95_ms)} ms` : '—'}
        </Row>
        <Row label="Database" tag="none" sub="No database health endpoint exists">
          —
        </Row>
        <Row label="SAP outbox" tag="simulated" sub="Mock SAP endpoint, not a real ERP">
          {sap ? `${sap.length} requests` : '—'}
        </Row>
        <Row label="Mailbox" tag="simulated" sub="Mock mailbox, no email is delivered">
          {mail ? `${mail.length} messages` : '—'}
        </Row>
      </dl>
      <button
        type="button"
        onClick={() => onNavigate('invoice-scale')}
        className="mt-3 inline-flex items-center gap-1 rounded text-2xs text-navy-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
      >
        Scale &amp; reliability details <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
      </button>
    </section>
  );
}
