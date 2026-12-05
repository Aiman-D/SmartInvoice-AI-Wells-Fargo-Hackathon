import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  RefreshCw,
  FilePlus2,
  ShieldAlert,
  ArrowRight,
  FileStack,
  Zap,
  AlertOctagon,
  ScanText,
  Gauge,
  ListChecks,
  History,
  PieChart,
  Search,
  X,
  CalendarDays,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { ResetDemoButton } from '../components/invoice/ResetDemoButton';
import { shortReason } from '../components/invoice/Verdict';
import { ClassificationBreakdown, CLASS_STYLE } from '../components/invoice/ClassificationBreakdown';
import { Card, StatCard } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataTable } from '../components/ui/DataTable';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Carousel } from '../components/ui/Carousel';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';
import { Sparkline } from '../components/ui/Sparkline';
import { ErrorBanner, EmptyState, StatCardSkeleton, CardSkeleton, TableSkeleton } from '../components/ui/States';
import { EASE_OUT } from '../components/ui/motion';
import {
  ClassBadge,
  StatusBadge,
  ConfBar,
  BackendRequired,
  useBackendReady,
  openCase,
  pct,
  fmtTime,
  CLASSES,
  isFollowUp,
  caseInvoiceNumber,
  caseVendor,
  caseVendorId,
  caseAmount,
  caseCurrency,
  caseDate,
  caseWorkOrder,
  fmtMoney,
  fmtDate,
  relativeTime,
  dailyCounts,
} from '../components/invoice/shared';

const PAGE_SIZE = 10;
const percent = (n) => `${Math.round(n * 100)}%`;

function greetingFor(date) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

const isToday = (t) => {
  if (!t) return false;
  const d = new Date(t);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
};

export function ProcessorDashboardPage() {
  const { setActiveTab, user, roleConfig } = useApp();
  const { ready } = useBackendReady();

  const [dash, setDash] = useState(null);
  const [cases, setCases] = useState([]);
  const [samplesCount, setSamplesCount] = useState(0);
  const [filter, setFilter] = useState('mine');
  const [clsFilter, setClsFilter] = useState('');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [now] = useState(() => new Date());

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, c, s] = await Promise.all([invoiceApi.dashboard(), invoiceApi.cases(), invoiceApi.samples().catch(() => [])]);
      setDash(d);
      setCases(Array.isArray(c) ? c : []);
      setSamplesCount(Array.isArray(s) ? s.length : 0);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  // ---- Derived data (all from the API responses above) ----
  const myEmail = (user?.email || '').toLowerCase();
  const mySubmissions = useMemo(() => (myEmail ? cases.filter((c) => (c.prepared_by || '').toLowerCase() === myEmail) : []), [cases, myEmail]);
  const followUpCases = useMemo(() => cases.filter(isFollowUp), [cases]);
  const total = dash?.total || 0;
  const byClass = dash?.by_classification || {};
  const authorisedCount = byClass.Authorised || 0;
  const submittedToSap = dash?.by_status?.submitted_to_sap || 0;
  const myToday = mySubmissions.filter((c) => isToday(c.created_at)).length;
  const myTrend = useMemo(() => dailyCounts(mySubmissions, 7, now), [mySubmissions, now]);

  // Same behaviour as before: fall back to "All" when the user has no submissions yet.
  useEffect(() => {
    if (cases.length > 0 && mySubmissions.length === 0 && filter === 'mine') {
      setFilter('all');
    }
  }, [cases.length, mySubmissions.length, filter]);

  useEffect(() => setShowAll(false), [filter, clsFilter, query]);

  const scoped = filter === 'mine' ? mySubmissions : filter === 'followup' ? followUpCases : cases;
  const q = query.trim().toLowerCase();
  const filtered = scoped.filter((c) => {
    if (clsFilter && c.classification !== clsFilter) return false;
    if (!q) return true;
    return [c.id, caseInvoiceNumber(c), caseVendor(c), caseVendorId(c), caseWorkOrder(c)].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
  });
  const shownCount = showAll ? filtered.length : Math.min(PAGE_SIZE, filtered.length);

  const firstName = (user?.name || 'Processor').split(' ')[0];
  const initialLoading = loading && !dash;

  const openTable = (cls) => {
    setClsFilter(cls);
    if (cls) setFilter('all');
    document.getElementById('recent-activity')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-6">
      <Hero
        now={now}
        firstName={firstName}
        org={user?.org}
        portalTitle={roleConfig.portalTitle}
        ready={ready}
        loading={loading}
        hasData={!!dash}
        total={total}
        mine={mySubmissions.length}
        myToday={myToday}
        followUps={followUpCases.length}
        stpRate={dash?.stp_rate}
        samplesCount={samplesCount}
        onProcess={() => setActiveTab('invoice-process')}
        onAttack={() => setActiveTab('invoice-attack')}
        onRefresh={load}
        onResetError={setError}
      />

      {!ready ? (
        <BackendRequired />
      ) : (
        <>
          {error && <ErrorBanner message={error} onRetry={load} />}

          {/* ---- KPI cards ---- */}
          <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {initialLoading ? (
              Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)
            ) : (
              <>
                <StatCard
                  label="My submissions"
                  icon={FileStack}
                  tone="accent"
                  value={<AnimatedNumber value={mySubmissions.length} />}
                  delta={`of ${total} invoice${total === 1 ? '' : 's'} in the workspace`}
                  footer={
                    myTrend.activeDays >= 2 ? (
                      <div className="flex items-end justify-between gap-2">
                        <span className="text-2xs text-ink-3">Last 7 days</span>
                        <Sparkline data={myTrend.counts} label="My submissions per day, last 7 days" />
                      </div>
                    ) : (
                      <MiniMeter value={total ? mySubmissions.length / total : 0} label="Share of workspace" tone="bg-accent" />
                    )
                  }
                />
                <StatCard
                  label="Straight-through rate"
                  icon={Zap}
                  tone="ok"
                  value={<AnimatedNumber value={typeof dash?.stp_rate === 'number' ? dash.stp_rate * 100 : null} format={(n) => `${Math.round(n)}%`} />}
                  delta={`${authorisedCount} authorised without a manual hold`}
                  footer={<MiniMeter value={dash?.stp_rate || 0} label="Cleared automatically" tone="bg-ok" />}
                />
                <StatCard
                  label="Needs follow-up"
                  icon={AlertOctagon}
                  tone={followUpCases.length ? 'warn' : 'default'}
                  onClick={() => setActiveTab('invoice-exceptions')}
                  value={<AnimatedNumber value={followUpCases.length} />}
                  delta={followUpCases.length ? 'Held for review or approval' : 'Nothing is waiting'}
                  footer={
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
                      Open exception queue
                      <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  }
                />
                <StatCard
                  label="Avg. extraction confidence"
                  icon={ScanText}
                  tone="info"
                  value={
                    <AnimatedNumber value={typeof dash?.avg_confidence === 'number' ? dash.avg_confidence * 100 : null} format={(n) => `${Math.round(n)}%`} />
                  }
                  delta={`${samplesCount} sample pair${samplesCount === 1 ? '' : 's'} ready to process`}
                  footer={<ConfidenceMeter value={dash?.avg_confidence} />}
                />
              </>
            )}
          </section>

          {/* ---- Insights + classification ---- */}
          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              {initialLoading ? (
                <CardSkeleton lines={6} />
              ) : (
                <Carousel
                  className="h-full"
                  title="Operational insights"
                  subtitle="From the cases in this workspace"
                  slides={buildSlides({
                    dash,
                    cases,
                    followUpCases,
                    total,
                    authorisedCount,
                    submittedToSap,
                    onOpen: (id) => openCase(setActiveTab, id),
                    onQueue: () => setActiveTab('invoice-exceptions'),
                  })}
                />
              )}
            </div>
            <div className="lg:col-span-2">
              {initialLoading ? (
                <CardSkeleton lines={6} />
              ) : (
                <Card title="Classification breakdown" subtitle="Outcome of every processed invoice" icon={PieChart} className="h-full">
                  <ClassificationBreakdown byClass={byClass} total={total} onSelect={openTable} selected={clsFilter} />
                </Card>
              )}
            </div>
          </div>

          {/* ---- Recent invoice activity ---- */}
          <div id="recent-activity" className="scroll-mt-24">
            {initialLoading ? (
              <TableSkeleton rows={6} />
            ) : (
              <Card
                title="Recent invoice activity"
                subtitle="Select a row to open the case with its evidence and checks"
                icon={History}
                bodyClassName="p-0"
                action={
                  <SegmentedControl
                    ariaLabel="Filter cases"
                    value={filter}
                    onChange={setFilter}
                    options={[
                      {
                        value: 'mine',
                        label: 'Mine',
                        count: mySubmissions.length,
                      },
                      {
                        value: 'followup',
                        label: 'Follow-up',
                        count: followUpCases.length,
                      },
                      { value: 'all', label: 'All', count: cases.length },
                    ]}
                  />
                }
              >
                <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
                  <label className="relative min-w-[14rem] flex-1 sm:max-w-xs">
                    <span className="sr-only">Search cases</span>
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search invoice, vendor, case or work order"
                      className="field h-8 py-1 pl-8 text-xs"
                    />
                  </label>
                  <label className="sr-only" htmlFor="proc-cls-filter">
                    Classification
                  </label>
                  <select id="proc-cls-filter" value={clsFilter} onChange={(e) => setClsFilter(e.target.value)} className="field h-8 w-auto py-1 text-xs">
                    <option value="">All outcomes</option>
                    {CLASSES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  {(clsFilter || query) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setClsFilter('');
                        setQuery('');
                      }}
                    >
                      <X /> Clear
                    </Button>
                  )}
                  <span className="ml-auto text-2xs tabular text-ink-3">
                    {filtered.length === scoped.length
                      ? `${scoped.length} case${scoped.length === 1 ? '' : 's'}`
                      : `${filtered.length} of ${scoped.length} cases`}
                  </span>
                </div>

                <DataTable
                  ariaLabel="Recent invoice activity"
                  rows={filtered}
                  limit={showAll ? undefined : PAGE_SIZE}
                  onRowClick={(r) => openCase(setActiveTab, r.id)}
                  defaultSort={{ key: 'date', dir: 'desc' }}
                  empty={
                    <div className="p-5">
                      <EmptyState
                        compact
                        icon={filter === 'mine' && !q && !clsFilter ? FilePlus2 : Search}
                        title={filter === 'mine' && !q && !clsFilter ? 'You have not submitted any invoices yet' : 'No cases match this view'}
                        description={
                          filter === 'mine' && !q && !clsFilter
                            ? `Pick one of the ${samplesCount} sample pairs or upload an invoice to run the agent.`
                            : 'Try another filter or clear the search.'
                        }
                        action={
                          filter === 'mine' && !q && !clsFilter ? (
                            <Button size="sm" onClick={() => setActiveTab('invoice-process')}>
                              <FilePlus2 /> Process new invoice
                            </Button>
                          ) : undefined
                        }
                      />
                    </div>
                  }
                  columns={[
                    {
                      key: 'invoice',
                      label: 'Invoice',
                      sortable: true,
                      sortValue: (r) => caseInvoiceNumber(r) || r.id,
                      render: (r) => (
                        <div className="min-w-0">
                          <div className="whitespace-nowrap font-medium text-ink">{caseInvoiceNumber(r) || <span className="text-ink-3">Unreadable</span>}</div>
                          <div className="mt-0.5 whitespace-nowrap font-mono text-2xs text-ink-3">
                            {r.id}
                            {caseWorkOrder(r) ? ` · ${caseWorkOrder(r)}` : ''}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: 'vendor',
                      label: 'Vendor',
                      sortable: true,
                      sortValue: (r) => caseVendor(r),
                      render: (r) =>
                        caseVendor(r) ? (
                          <div className="min-w-0">
                            <div className="max-w-[12rem] truncate text-ink">{caseVendor(r)}</div>
                            {caseVendorId(r) && <div className="mt-0.5 font-mono text-2xs text-ink-3">{caseVendorId(r)}</div>}
                          </div>
                        ) : (
                          <span className="text-ink-3">—</span>
                        ),
                    },
                    {
                      key: 'amount',
                      label: 'Amount',
                      align: 'right',
                      sortable: true,
                      sortValue: (r) => caseAmount(r),
                      render: (r) => <span className="whitespace-nowrap font-medium tabular text-ink">{fmtMoney(caseAmount(r), caseCurrency(r))}</span>,
                    },
                    {
                      key: 'classification',
                      label: 'Classification',
                      sortable: true,
                      render: (r) => <ClassBadge value={r.classification} />,
                    },
                    {
                      key: 'confidence',
                      label: 'Confidence',
                      sortable: true,
                      render: (r) => <ConfBar value={r.confidence} />,
                    },
                    {
                      key: 'status',
                      label: 'Status',
                      sortable: true,
                      render: (r) => <StatusBadge value={r.status} />,
                    },
                    {
                      key: 'date',
                      label: 'Date',
                      sortable: true,
                      sortValue: (r) => r.created_at || '',
                      render: (r) => (
                        <div className="whitespace-nowrap" title={`Processed ${fmtTime(r.created_at)}`}>
                          <div className="text-ink">{fmtDate(caseDate(r))}</div>
                          <div className="mt-0.5 text-2xs text-ink-3">Processed {relativeTime(r.created_at)}</div>
                        </div>
                      ),
                    },
                  ]}
                />

                {filtered.length > PAGE_SIZE && (
                  <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
                    <span className="text-2xs text-ink-3">
                      Showing {shownCount} of {filtered.length}
                    </span>
                    <Button variant="secondary" size="xs" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? 'Show fewer' : `Show all ${filtered.length}`}
                    </Button>
                  </div>
                )}
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hero: personal greeting, date, a one-line summary from real data, primary action.
// ---------------------------------------------------------------------------
function Hero({
  now,
  firstName,
  org,
  portalTitle,
  ready,
  loading,
  hasData,
  total,
  mine,
  myToday,
  followUps,
  stpRate,
  samplesCount,
  onProcess,
  onAttack,
  onRefresh,
  onResetError,
}) {
  const dateLabel = now.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  let summary;
  if (!ready) summary = 'Connect the backend to load your workspace.';
  else if (!hasData) summary = 'Loading your workspace…';
  else if (!total) summary = `No invoices processed yet. ${samplesCount} sample pairs are ready to run through the agent.`;
  else
    summary = (
      <>
        You have submitted <strong className="font-semibold text-ink">{mine}</strong> of {total} invoices.{' '}
        {followUps ? (
          <>
            <strong className="font-semibold text-ink">{followUps}</strong> need
            {followUps === 1 ? 's' : ''} follow-up
          </>
        ) : (
          'Nothing needs follow-up'
        )}
        {typeof stpRate === 'number' ? `, and ${percent(stpRate)} cleared straight through.` : '.'}
      </>
    );

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: { duration: 0.4, ease: EASE_OUT },
      }}
      className="relative border-b border-line pb-7"
    >
      <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
            <span className="h-px w-8 bg-brand-gradient" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              {dateLabel}
            </span>
            <span className="hidden h-1 w-1 rounded-full bg-line-strong sm:block" aria-hidden="true" />
            <span>
              {portalTitle}
              {org ? ` · ${org}` : ''}
            </span>
          </div>
          <h1 className="mt-3 text-[30px] font-semibold leading-[36px] tracking-[-0.025em] text-ink sm:text-[36px] sm:leading-[42px]">
            {greetingFor(now)}, <span className="text-accent">{firstName}</span>
          </h1>
          <p className="mt-2.5 max-w-xl text-[15px] leading-relaxed text-ink-2">{summary}</p>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Button size="lg" onClick={onProcess}>
              <FilePlus2 /> Process new invoice
            </Button>
            <Button size="lg" variant="secondary" onClick={onAttack}>
              <ShieldAlert /> Test guardrail defences
            </Button>
            <Button size="lg" variant="ghost" iconOnly onClick={onRefresh} disabled={!ready || loading} aria-label="Refresh dashboard" title="Refresh">
              <RefreshCw className={loading ? 'animate-spin' : ''} />
            </Button>
            <ResetDemoButton size="lg" disabled={!ready} onDone={onRefresh} onError={onResetError} />
          </div>
        </div>

        {/* At a glance: the page's one compact navy accent; real counts only */}
        {ready && hasData && (
          <div className="shrink-0 overflow-hidden rounded-xl bg-navy-gradient shadow-raised ring-1 ring-navy-800 lg:w-[23rem]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
              <span className="text-2xs font-semibold uppercase tracking-[0.12em] text-navy-300">At a glance</span>
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" aria-hidden="true" />
            </div>
            <dl className="grid grid-cols-3 divide-x divide-white/10">
              <Glance label="Submitted today" value={myToday} />
              <Glance label="Need follow-up" value={followUps} highlight={followUps > 0} />
              <Glance label="Samples ready" value={samplesCount} />
            </dl>
          </div>
        )}
      </div>
    </motion.section>
  );
}

function Glance({ label, value, highlight = false }) {
  return (
    <div className="px-4 py-3.5">
      <dt className="text-2xs leading-tight text-navy-300">{label}</dt>
      <dd className={`mt-1 text-2xl font-semibold tracking-tight ${highlight ? 'text-[#FFC266]' : 'text-white'}`}>
        <AnimatedNumber value={value} />
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small meters used in KPI card footers
// ---------------------------------------------------------------------------
function MiniMeter({ value = 0, label, tone = 'bg-accent' }) {
  const w = Math.max(0, Math.min(1, value || 0)) * 100;
  return (
    <div>
      <div className="flex justify-between text-2xs text-ink-3">
        <span>{label}</span>
        <span className="tabular">{Math.round(w)}%</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-subtle">
        <motion.div
          className={`h-full rounded-full ${tone}`}
          initial={{ width: 0 }}
          whileInView={{ width: `${w}%` }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, delay: 0.2, ease: EASE_OUT }}
        />
      </div>
    </div>
  );
}

// Confidence meter with the same bands as ConfBar (≥85% high, ≥60% medium)
function ConfidenceMeter({ value }) {
  const v = typeof value === 'number' ? value : 0;
  const tone = v >= 0.85 ? 'bg-ok' : v >= 0.6 ? 'bg-warn' : 'bg-danger';
  const band = v >= 0.85 ? 'High' : v >= 0.6 ? 'Medium' : 'Low';
  return <MiniMeter value={v} label={`${band} confidence band`} tone={tone} />;
}

// ---------------------------------------------------------------------------
// Insight slides — every figure comes from the dashboard or case list
// ---------------------------------------------------------------------------
function buildSlides({ dash, cases, followUpCases, total, authorisedCount, submittedToSap, onOpen, onQueue }) {
  const pending = [...followUpCases].sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0)).slice(0, 3);
  const withConf = cases.filter((c) => typeof c.confidence === 'number');
  const bands = [
    {
      label: 'High',
      hint: '85% and above',
      n: withConf.filter((c) => c.confidence >= 0.85).length,
      tone: 'bg-ok',
    },
    {
      label: 'Medium',
      hint: '60–84%',
      n: withConf.filter((c) => c.confidence >= 0.6 && c.confidence < 0.85).length,
      tone: 'bg-warn',
    },
    {
      label: 'Low',
      hint: 'Below 60%',
      n: withConf.filter((c) => c.confidence < 0.6).length,
      tone: 'bg-danger',
    },
  ];
  const recent = [...cases].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))).slice(0, 4);

  return [
    {
      id: 'performance',
      eyebrow: 'Processing performance',
      title: 'How invoices are flowing',
      icon: Gauge,
      content: total ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <InsightStat label="Processed" value={total} />
          <InsightStat
            label="Straight-through"
            value={typeof dash?.stp_rate === 'number' ? dash.stp_rate * 100 : null}
            format={(n) => `${Math.round(n)}%`}
            sub={`${authorisedCount} authorised`}
          />
          <InsightStat label="Submitted to SAP" value={submittedToSap} />
          <InsightStat
            label="Hours saved"
            value={typeof dash?.hours_saved_estimate === 'number' ? dash.hours_saved_estimate : null}
            format={(n) => n.toFixed(n < 10 ? 2 : 0)}
            sub="Estimate from the API"
          />
        </div>
      ) : (
        <SlideEmpty text="Process an invoice to see throughput and straight-through figures." />
      ),
    },
    {
      id: 'followups',
      eyebrow: 'Pending follow-ups',
      title: followUpCases.length
        ? `${followUpCases.length} case${followUpCases.length === 1 ? '' : 's'} waiting, lowest confidence first`
        : 'Nothing is waiting',
      icon: ListChecks,
      content: pending.length ? (
        <div className="space-y-2">
          {pending.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onOpen(c.id)}
              className="group flex w-full items-start gap-3 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-raised focus-ring"
            >
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${CLASS_STYLE[c.classification]?.bar || 'bg-ink-3'}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-medium text-ink">{c.id}</span>
                  <ClassBadge value={c.classification} />
                  <span className="text-2xs tabular text-ink-3">{pct(c.confidence)} confidence</span>
                </span>
                <span className="mt-1 line-clamp-1 block text-xs text-ink-2">{shortReason(c)}</span>
              </span>
              <ArrowRight
                className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                aria-hidden="true"
              />
            </button>
          ))}
          {followUpCases.length > pending.length && (
            <button
              type="button"
              onClick={onQueue}
              className="inline-flex items-center gap-1 rounded px-1 text-xs font-medium text-accent hover:underline focus-ring"
            >
              View all {followUpCases.length} in the exception queue <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        <SlideEmpty text="Every processed invoice has been cleared or decided." />
      ),
    },
    {
      id: 'confidence',
      eyebrow: 'Extraction confidence',
      title:
        typeof dash?.avg_confidence === 'number'
          ? `Average ${pct(dash.avg_confidence)} across ${withConf.length} case${withConf.length === 1 ? '' : 's'}`
          : 'Confidence by case',
      icon: ScanText,
      content: withConf.length ? (
        <div className="space-y-3.5">
          {bands.map((b, i) => {
            const share = withConf.length ? (b.n / withConf.length) * 100 : 0;
            return (
              <div key={b.label}>
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-ink">
                    {b.label} <span className="font-normal text-ink-3">· {b.hint}</span>
                  </span>
                  <span className="tabular text-ink-3">
                    <span className="font-semibold text-ink">{b.n}</span> · {Math.round(share)}%
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-subtle">
                  <motion.div
                    className={`h-full rounded-full ${b.tone}`}
                    initial={{ width: 0 }}
                    animate={{ width: `${share}%` }}
                    transition={{
                      duration: 0.7,
                      delay: 0.1 + i * 0.08,
                      ease: EASE_OUT,
                    }}
                  />
                </div>
              </div>
            );
          })}
          <p className="text-2xs text-ink-3">Low-confidence cases are routed to a person; scanned documents read without OCR land here.</p>
        </div>
      ) : (
        <SlideEmpty text="Confidence bands appear once invoices have been processed." />
      ),
    },
    {
      id: 'activity',
      eyebrow: 'Recent processing activity',
      title: 'Latest updates',
      icon: History,
      content: recent.length ? (
        <ol className="relative space-y-3 border-l border-line pl-5">
          {recent.map((c) => (
            <li key={c.id} className="relative">
              <span
                className={`absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-surface ${CLASS_STYLE[c.classification]?.bar || 'bg-ink-3'}`}
                aria-hidden="true"
              />
              <button type="button" onClick={() => onOpen(c.id)} className="group block w-full rounded text-left focus-ring">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span className="font-mono font-medium text-ink group-hover:text-accent">{c.id}</span>
                  <span className="text-ink-2">
                    {c.classification ? `classified ${c.classification}` : 'processed'}
                    {caseVendor(c) ? ` · ${caseVendor(c)}` : ''}
                  </span>
                </div>
                <div className="mt-0.5 text-2xs text-ink-3">
                  {relativeTime(c.updated_at || c.created_at)}
                  {c.prepared_by ? ` · by ${c.prepared_by}` : ''}
                </div>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <SlideEmpty text="Activity appears here as invoices are processed." />
      ),
    },
  ];
}

function InsightStat({ label, value, format, sub }) {
  return (
    <div className="rounded-lg border border-line bg-subtle/50 px-3.5 py-3">
      <div className="text-2xs font-medium text-ink-3">{label}</div>
      <div className="mt-1 text-xl font-semibold tracking-tight text-ink">
        <AnimatedNumber value={value} format={format} />
      </div>
      {sub && <div className="mt-0.5 text-2xs text-ink-3">{sub}</div>}
    </div>
  );
}

function SlideEmpty({ text }) {
  return <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-line-strong text-center text-xs text-ink-3">{text}</div>;
}
