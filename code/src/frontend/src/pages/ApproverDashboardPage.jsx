import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, AlertOctagon, FilePlus2, Inbox, MousePointerClick } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { ResetDemoButton } from '../components/invoice/ResetDemoButton';
import { OutcomeButton } from '../components/invoice/OutcomeButton';
import { ApproverLearning } from '../components/invoice/ApproverLearning';
import { Button } from '../components/ui/Button';
import { ErrorBanner, Skeleton } from '../components/ui/States';
import { EASE_OUT } from '../components/ui/motion';
import { BackendRequired, useBackendReady, openCase, fmtMoney } from '../components/invoice/shared';
import { ledger, exposureOf, outcomes } from '../components/approver/approverModel';
import { DecisionLedger } from '../components/approver/DecisionLedger';
import { DecisionBrief } from '../components/approver/DecisionBrief';
import { ExposureBand } from '../components/approver/ExposureBand';
import { OutcomeLedger } from '../components/approver/OutcomeLedger';
import { VendorSignals } from '../components/approver/VendorSignals';
import { PreviewSheet } from '../components/queue/CasePreview';

function useIsDesktop() {
  const q = '(min-width: 1024px)';
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return match;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function LedgerSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading decisions">
      {[0, 1].map((g) => (
        <div key={g} className="space-y-3">
          <Skeleton className="h-4 w-48" />
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center justify-between gap-4 border-b border-line py-3">
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
              <Skeleton className="h-3.5 w-20" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// Decision Intelligence Center: what needs the Approver's decision, whether they may make it, and what it is worth.
// Read-only: every approve, reject and override happens in the Case Detail workbench, where the server enforces the rules.
export function ApproverDashboardPage() {
  const { setActiveTab, user, roleConfig } = useApp();
  const { ready } = useBackendReady();
  const isDesktop = useIsDesktop();
  const me = user?.email || '';

  const [dash, setDash] = useState(null);
  const [cases, setCases] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, c] = await Promise.all([invoiceApi.dashboard(), invoiceApi.cases()]);
      setDash(d);
      setCases(Array.isArray(c) ? c : []);
      setLoaded(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const refresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    load();
  }, [load]);

  const groups = useMemo(() => ledger(cases, me), [cases, me]);
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const count = Object.fromEntries(groups.map((g) => [g.id, g.rows.length]));
  const exp = useMemo(() => exposureOf(rows), [rows]);
  const out = useMemo(() => outcomes(cases), [cases]);
  const selected = rows.find((r) => r.id === selectedId) || null;

  // Desktop keeps a case in the brief: the first in priority order.
  useEffect(() => {
    if (!isDesktop) return;
    if (!rows.length) return setSelectedId(null);
    if (!rows.some((r) => r.id === selectedId)) setSelectedId(rows[0].id);
  }, [isDesktop, rows, selectedId]);

  const openWorkbench = (id) => {
    setSheetOpen(false);
    openCase(setActiveTab, id);
  };
  const select = (id) => {
    setSelectedId(id);
    if (!isDesktop) setSheetOpen(true);
  };
  // From a chart or timeline: select the case and bring its ledger row into view.
  const focusCase = (id) => {
    select(id);
    requestAnimationFrame(() => document.querySelector(`#decision-ledger [data-case="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  const onCase = (id, isOpen = rows.some((r) => r.id === id)) => (isOpen ? focusCase(id) : openWorkbench(id));

  const firstName = (user?.name || 'Approver').split(' ')[0];
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const headline = !loaded
    ? 'Your decisions'
    : count.ready
      ? `${plural(count.ready, 'decision')} ${count.ready === 1 ? 'is' : 'are'} ready for you, ${firstName}.`
      : rows.length
        ? `Nothing is ready for your approval, ${firstName}.`
        : `No decisions are waiting, ${firstName}.`;

  const brief = selected && <DecisionBrief key={selected.id} r={selected} onOpen={openWorkbench} onClose={isDesktop ? undefined : () => setSheetOpen(false)} />;

  return (
    <div>
      {/* editorial header */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="max-w-3xl">
          <div className="flex items-center gap-3 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
            <span className="h-px w-8 bg-ink" aria-hidden="true" />
            {roleConfig.portalTitle} · {today}
          </div>
          <h1 className="mt-3 font-editorial text-[36px] leading-[1.08] tracking-[-0.01em] text-ink sm:text-[46px]">{headline}</h1>
          {loaded && rows.length > 0 && (
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
              {count.different
                ? `${plural(count.different, 'case')} ${count.different === 1 ? 'needs' : 'need'} a different approver`
                : 'No maker-checker conflicts'}
              {' · '}
              {plural(count.held, 'held exception')}. Open a case in the workbench to decide.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={refresh} loading={loading} disabled={!ready}>
            <RefreshCw /> Refresh
          </Button>
          <ResetDemoButton disabled={!ready} onDone={refresh} onError={setError} />
          <OutcomeButton disabled={!ready} onError={setError} onDone={refresh} />
          <Button variant="secondary" size="sm" onClick={() => setActiveTab('invoice-process')}>
            <FilePlus2 /> Process invoice
          </Button>
          <Button size="sm" onClick={() => setActiveTab('invoice-exceptions')}>
            <AlertOctagon /> Exception queue{loaded ? ` (${rows.length})` : ''}
          </Button>
        </div>
      </header>

      {!ready ? (
        <div className="mt-8">
          <BackendRequired />
        </div>
      ) : (
        <>
          {error && (
            <div className="mt-6">
              <ErrorBanner message={error} onRetry={refresh} />
            </div>
          )}

          {/* ledger summary: one ruled line of facts, not cards */}
          <dl className="mt-7 grid grid-cols-2 border-y-[3px] border-double border-ink/70 sm:grid-cols-4" aria-label="Summary">
            {[
              { k: 'Pending approval', v: loaded ? out.status.pending_approval : '—', note: `${count.ready || 0} ready for you` },
              { k: 'Exceptions', v: loaded ? out.status.exception : '—', note: `${count.held || 0} held for you · not paid` },
              {
                k: 'Readable pending amount',
                v: loaded ? (exp.readable.length ? fmtMoney(exp.total) : '—') : '—',
                note: loaded ? (exp.unreadable.length ? `${exp.unreadable.length} unreadable, not included` : 'every amount readable') : '',
                warn: exp.unreadable.length > 0,
              },
              { k: 'Authorised · held', v: loaded ? `${out.authorised} · ${out.held}` : '—', note: `of ${out.total} cases on record` },
            ].map((f, i) => (
              <div
                key={f.k}
                className={`border-line py-4 pr-4 ${i % 2 ? 'border-l pl-4' : ''} ${i >= 2 ? 'border-t sm:border-t-0' : ''} ${i === 2 ? 'sm:border-l sm:pl-4' : ''}`}
              >
                <dt className="text-2xs uppercase tracking-[0.1em] text-ink-3">{f.k}</dt>
                <dd className="mt-1.5 font-editorial text-[28px] leading-none tabular text-ink">{f.v}</dd>
                <dd className={`mt-1 text-2xs ${f.warn ? 'text-warn' : 'text-ink-3'}`}>{f.note}</dd>
              </div>
            ))}
          </dl>

          {/* ledger + brief */}
          <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_23rem]">
            <section id="decision-ledger" aria-label="Decision ledger" className="min-w-0">
              {!loaded ? (
                <LedgerSkeleton />
              ) : rows.length ? (
                <DecisionLedger groups={groups} selectedId={selectedId} onSelect={select} onOpen={openWorkbench} />
              ) : (
                <div className="flex flex-col items-center border-y border-line py-16 text-center">
                  <Inbox className="h-7 w-7 text-ink-3" aria-hidden="true" />
                  <p className="mt-3 font-editorial text-xl text-ink">Every case is settled</p>
                  <p className="mt-1 max-w-sm text-sm text-ink-3">
                    Nothing is pending approval or held as an exception. New decisions appear here as invoices are processed.
                  </p>
                </div>
              )}
            </section>

            <aside className="hidden lg:block" aria-label="Decision brief">
              <div className="sticky top-20">
                <AnimatePresence mode="wait">
                  {brief ||
                    (loaded && rows.length > 0 && (
                      <motion.div
                        key="empty"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.3, ease: EASE_OUT }}
                        className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong py-16 text-center"
                      >
                        <MousePointerClick className="h-6 w-6 text-ink-3" aria-hidden="true" />
                        <p className="mt-3 text-sm font-medium text-ink">Select a case for its brief</p>
                      </motion.div>
                    ))}
                  {!loaded && <Skeleton key="sk" className="h-[28rem] w-full rounded-2xl" />}
                </AnimatePresence>
              </div>
            </aside>
          </div>

          {loaded && (
            <>
              {rows.length > 0 && (
                <div className="mt-12">
                  <ExposureBand rows={rows} selectedId={selectedId} onSelect={focusCase} />
                </div>
              )}
              <div className={rows.length ? '' : 'mt-12 border-t border-line'}>
                <OutcomeLedger cases={cases} onCase={onCase} />
              </div>

              {/* accountability */}
              <section aria-labelledby="accountability-title" className="border-t-[3px] border-double border-ink/70 pt-8">
                <h2 id="accountability-title" className="font-editorial text-[26px] leading-tight text-ink">
                  Accountability
                </h2>
                <p className="mt-1 text-xs text-ink-3">How people's decisions compare with the agent's, and what the vendor record suggests.</p>
                <div className="mt-6 grid gap-12 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                  <div>
                    <h3 className="mb-4 text-sm font-semibold text-ink">Agent versus approver</h3>
                    {dash?.learning ? (
                      <ApproverLearning learning={dash.learning} onOpenCase={(id) => openWorkbench(id)} />
                    ) : (
                      <p className="text-xs text-ink-3">No learning data was returned.</p>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-ink">Vendor signals</h3>
                    <VendorSignals refreshKey={refreshKey} onCase={(id) => onCase(id)} />
                  </div>
                </div>
              </section>
            </>
          )}

          {/* phones and tablets: the brief as a bottom sheet */}
          {!isDesktop && (
            <PreviewSheet open={sheetOpen && !!selected} onClose={() => setSheetOpen(false)}>
              {brief}
            </PreviewSheet>
          )}
        </>
      )}
    </div>
  );
}
