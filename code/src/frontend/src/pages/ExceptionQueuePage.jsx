import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, Inbox, SearchX, MousePointerClick } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Button } from '../components/ui/Button';
import { ErrorBanner, Skeleton } from '../components/ui/States';
import { EASE_OUT } from '../components/ui/motion';
import { BackendRequired, useBackendReady, openCase } from '../components/invoice/shared';
import { OPEN_STATUSES, toRow, matches, groupRows } from '../components/queue/queueModel';
import { QueueOverview } from '../components/queue/QueueOverview';
import { QueueToolbar } from '../components/queue/QueueToolbar';
import { QueueList } from '../components/queue/QueueList';
import { CasePreview, PreviewSheet } from '../components/queue/CasePreview';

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

function QueueSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading queue">
      {[0, 1].map((g) => (
        <div key={g} className="space-y-3">
          <Skeleton className="h-3 w-40" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2 border-b border-line py-3 pl-5">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-2.5 w-1/2" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// Exception command center: overview band, queue grouped by next action, and a contextual preview.
// Open cases only (exception, pending approval). No decisions here — they happen in the workbench.
export function ExceptionQueuePage() {
  const { setActiveTab } = useApp();
  const { ready } = useBackendReady();
  const isDesktop = useIsDesktop();
  const [cases, setCases] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('confidence');
  const [selectedId, setSelectedId] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const details = useRef(new Map());
  const [detailState, setDetailState] = useState('idle');
  const [, bump] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setCases(await invoiceApi.cases());
      details.current.clear();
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

  const all = useMemo(() => cases.filter((c) => OPEN_STATUSES.includes(c.status)).map(toRow), [cases]);
  const visible = useMemo(() => all.filter((r) => matches(r, { q, cls, status })), [all, q, cls, status]);
  const groups = useMemo(() => groupRows(visible, sort), [visible, sort]);
  const ordered = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const counts = useMemo(
    () => ({
      all: all.filter((r) => matches(r, { q, cls })).length,
      pending_approval: all.filter((r) => matches(r, { q, cls, status: 'pending_approval' })).length,
      exception: all.filter((r) => matches(r, { q, cls, status: 'exception' })).length,
    }),
    [all, q, cls],
  );
  const selected = all.find((r) => r.id === selectedId) || null;

  // Desktop keeps a case in the preview: the first in queue order when the selection is filtered out.
  useEffect(() => {
    if (!isDesktop) return;
    if (!ordered.length) return setSelectedId(null);
    if (!ordered.some((r) => r.id === selectedId)) setSelectedId(ordered[0].id);
  }, [isDesktop, ordered, selectedId]);

  // Fetch the full case only when one is selected and not yet cached (vendor risk, review agent).
  useEffect(() => {
    if (!selectedId) return;
    if (details.current.has(selectedId)) return setDetailState('ok');
    let alive = true;
    setDetailState('loading');
    invoiceApi
      .getCase(selectedId)
      .then((d) => {
        details.current.set(selectedId, d);
        if (alive) {
          setDetailState('ok');
          bump((n) => n + 1);
        }
      })
      .catch(() => alive && setDetailState('error'));
    return () => {
      alive = false;
    };
  }, [selectedId]);

  const select = (id) => {
    setSelectedId(id);
    if (!isDesktop) setSheetOpen(true);
  };
  const openWorkbench = (id) => {
    setSheetOpen(false);
    openCase(setActiveTab, id);
  };
  const clearAll = () => {
    setQ('');
    setCls('');
    setStatus('');
  };

  const pending = all.filter((r) => r.c.status === 'pending_approval').length;
  const preview = selected && (
    <CasePreview
      r={selected}
      detail={details.current.get(selected.id)}
      detailState={detailState}
      onOpen={openWorkbench}
      onOpenCase={openWorkbench}
      onClose={isDesktop ? undefined : () => setSheetOpen(false)}
    />
  );

  return (
    <div>
      {/* editorial header */}
      <header className="flex flex-wrap items-end justify-between gap-4 pb-6">
        <div className="max-w-2xl">
          <div className="flex items-center gap-3 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
            <span className="h-px w-8 bg-brand-gradient" aria-hidden="true" />
            Human review
          </div>
          <h1 className="mt-2.5 text-[34px] font-semibold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[40px]">Exception queue</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
            {!loaded
              ? 'Cases the agent would not auto-submit.'
              : all.length
                ? `${all.length} case${all.length === 1 ? '' : 's'} need${all.length === 1 ? 's' : ''} a person${pending ? `, ${pending} awaiting approval` : ''}. Grouped by the next action, lowest confidence first.`
                : 'Nothing needs a person right now.'}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={load} loading={loading} disabled={!ready}>
          <RefreshCw /> Refresh
        </Button>
      </header>

      {!ready ? (
        <BackendRequired />
      ) : (
        <>
          {error && (
            <div className="mb-5">
              <ErrorBanner message={error} onRetry={load} />
            </div>
          )}

          {loaded && all.length > 0 && <QueueOverview rows={all} cls={cls} onCls={setCls} selectedId={selectedId} onSelect={select} />}

          {loaded && all.length > 0 && (
            <div className="sticky top-16 z-20 -mx-4 mt-5 bg-canvas/90 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:-mx-8 md:px-8">
              <QueueToolbar
                q={q}
                onQ={setQ}
                cls={cls}
                onCls={setCls}
                status={status}
                onStatus={setStatus}
                sort={sort}
                onSort={setSort}
                counts={counts}
                shown={visible.length}
                total={all.length}
              />
            </div>
          )}

          <div className="mt-4 grid gap-10 lg:grid-cols-[minmax(0,1fr)_25rem]">
            <div className="min-w-0">
              {!loaded ? (
                <QueueSkeleton />
              ) : !all.length ? (
                <div className="flex flex-col items-center border-y border-line py-16 text-center">
                  <Inbox className="h-7 w-7 text-ink-3" aria-hidden="true" />
                  <p className="mt-3 text-base font-semibold text-ink">The queue is clear</p>
                  <p className="mt-1 max-w-sm text-sm text-ink-3">Every processed invoice was either submitted to SAP or closed. New exceptions appear here.</p>
                </div>
              ) : !visible.length ? (
                <div className="flex flex-col items-center border-y border-line py-14 text-center">
                  <SearchX className="h-6 w-6 text-ink-3" aria-hidden="true" />
                  <p className="mt-3 text-sm font-semibold text-ink">No open cases match these filters</p>
                  <button type="button" onClick={clearAll} className="mt-2 rounded text-xs font-medium text-accent hover:text-accent-hover focus-ring">
                    Clear all filters
                  </button>
                </div>
              ) : (
                <QueueList groups={groups} selectedId={selectedId} onSelect={select} onOpen={openWorkbench} />
              )}
            </div>

            {/* desktop: sticky preview */}
            <aside className="hidden lg:block" aria-label="Case preview">
              <div className="sticky top-[9.5rem] max-h-[calc(100vh-11rem)] overflow-y-auto rounded-xl border border-line bg-surface p-6 shadow-card">
                <AnimatePresence mode="wait">
                  {preview || (
                    <motion.div
                      key="empty"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.3, ease: EASE_OUT }}
                      className="flex flex-col items-center py-16 text-center"
                    >
                      <MousePointerClick className="h-6 w-6 text-ink-3" aria-hidden="true" />
                      <p className="mt-3 text-sm font-medium text-ink">Select a case to preview it</p>
                      <p className="mt-1 text-xs text-ink-3">Use ↑ ↓ to move through the queue.</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </aside>
          </div>

          {/* mobile: bottom sheet */}
          {!isDesktop && (
            <PreviewSheet open={sheetOpen && !!selected} onClose={() => setSheetOpen(false)}>
              {preview}
            </PreviewSheet>
          )}
        </>
      )}
    </div>
  );
}
