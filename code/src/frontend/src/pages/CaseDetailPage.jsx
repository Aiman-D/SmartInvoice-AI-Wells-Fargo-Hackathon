import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, AlertTriangle, RefreshCw, FileText, ListChecks } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ErrorBanner, EmptyState, Skeleton } from '../components/ui/States';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { useConfirm } from '../components/ui/ConfirmDialog';
import { ReviewAgentPanel } from '../components/invoice/ReviewAgentPanel';
import { CaseCostCard } from '../components/invoice/CostPanel';
import { AgentGraph } from '../components/invoice/AgentGraph';
import { PrecedentsCard } from '../components/invoice/LearningCard';
import { WhatWouldPass } from '../components/invoice/WhatWouldPass';
import { issues } from '../components/invoice/Verdict';
import { BackendRequired, useBackendReady, openCase, caseCurrency, CLASSES, relativeTime } from '../components/invoice/shared';
import { CaseHeadline } from '../components/case/CaseHeadline';
import { AmountVsBudget, QuantityComparison, ChecksGlance } from '../components/case/Reconciliation';
import { DocumentCanvas } from '../components/case/DocumentCanvas';
import { InspectorTabs, EvidencePanel, ChecksPanel } from '../components/case/EvidenceInspector';
import { RecordsPanel, OutputsPanel, AuditPanel } from '../components/case/CaseRecords';
import { ReviewAgentBrief } from '../components/case/ReviewAgentBrief';
import { DecisionBar, OPEN_STATUSES } from '../components/case/DecisionBar';
import { DOCS, documentEvidence, flaggedFields, focusFrom, hasBox } from '../components/case/caseEvidence';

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

function Band({ eyebrow, title, children, className = '' }) {
  return (
    <div className={`min-w-0 py-6 ${className}`}>
      <div className="mb-4">
        <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">{eyebrow}</div>
        <h2 className="mt-0.5 text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
      </div>
      {children}
    </div>
  );
}

function CaseSkeleton() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Loading case">
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-8">
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-12 w-72" />
          <Skeleton className="h-4 w-full max-w-xl" />
          <Skeleton className="h-4 w-2/3 max-w-lg" />
        </div>
        <div className="space-y-3 lg:col-span-4">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[7fr_5fr]">
        <Skeleton className="h-[28rem] w-full" />
        <Skeleton className="h-[28rem] w-full" />
      </div>
    </div>
  );
}

// Case detail — "Evidence workbench": editorial headline, reconciliation charts, the document on the left,
// the evidence inspector on the right, and a fixed decision dock for permitted roles.
export function CaseDetailPage() {
  const { setActiveTab, activeRole, roleConfig, addToast, user } = useApp();
  const { ready } = useBackendReady();
  const isDesktop = useIsDesktop();
  const [confirmDialog, confirm] = useConfirm();
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [doc, setDoc] = useState('invoice');
  const [page, setPage] = useState(0);
  const [focus, setFocus] = useState(null);
  const [preview, setPreview] = useState(null);
  const [tab, setTab] = useState('evidence');
  const [pane, setPane] = useState('inspector');
  const [busy, setBusy] = useState(false);
  const [overrideCls, setOverrideCls] = useState(CLASSES[0]);
  const [note, setNote] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [retryingId, setRetryingId] = useState('');

  // A different case starts from a clean workbench.
  useEffect(() => {
    setDoc('invoice');
    setPage(0);
    setFocus(null);
    setPreview(null);
    setTab('evidence');
    setDecisionError('');
  }, [id]);

  const load = useCallback(async () => {
    if (!id) return;
    setError('');
    try {
      setC(await invoiceApi.getCase(id));
    } catch (e) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const askVendor = async () => {
    setBusy(true);
    try {
      const r = await invoiceApi.askVendor(id);
      addToast(`${r.questions.length} question(s) emailed to ${r.to}`, 'success');
      await load();
    } catch (e) {
      addToast(e.status === 403 ? 'Only an approver or admin can contact the vendor.' : `Could not ask the vendor: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const retryNotif = async (notificationId) => {
    setRetryingId(notificationId);
    try {
      const res = await invoiceApi.retryNotification(notificationId);
      addToast(
        res.status === 'sent' ? `Notification ${res.id} sent.` : `Retry finished with status: ${res.status}`,
        res.status === 'sent' ? 'success' : 'warning'
      );
      await load();
    } catch (e) {
      addToast(e.message || 'Retry failed.', 'error');
    } finally {
      setRetryingId('');
    }
  };

  const decide = async (action) => {
    if (action === 'override' && !note.trim()) {
      addToast('An override needs a note.', 'warning');
      return;
    }
    if (action === 'approve') {
      const ok = await confirm({
        title: 'Approve and submit to SAP?',
        description: `The payment request for ${id} will be submitted to SAP. This cannot be undone.`,
        confirmLabel: 'Approve and submit',
        tone: 'primary',
      });
      if (!ok) return;
    }
    if (action === 'reject') {
      const ok = await confirm({
        title: `Reject ${id}?`,
        description: 'The case is closed as rejected and nothing is paid. No further decision is possible afterwards.',
        confirmLabel: 'Reject case',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusy(true);
    setDecisionError('');
    try {
      await invoiceApi.decide(id, {
        action,
        note,
        ...(action === 'override' ? { classification: overrideCls } : {}),
      });
      addToast(`Case ${action} recorded`, 'success');
      setNote('');
      await load();
    } catch (e) {
      const denied = e.status === 403 || e.status === 401;
      if (denied) setDecisionError(e.message);
      addToast(denied ? e.message : `Failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const currency = c ? caseCurrency(c) : 'USD';

  // Every located value on both documents, tinted when a failing check cites it (the evidence map).
  const marks = useMemo(() => {
    if (!c) return [];
    const flagged = flaggedFields(c.checks);
    return DOCS.flatMap((d) => documentEvidence(c, d, currency))
      .filter((r) => hasBox(r.source))
      .map((r) => ({ ...r, status: flagged[`${r.doc}.${r.field}`] }));
  }, [c, currency]);

  const locate = useCallback(
    (t) => {
      const f = focusFrom(t);
      setFocus(f);
      setPreview(null);
      if (DOCS.includes(f.doc)) {
        setDoc(f.doc);
        setPage(f.page);
      }
      if (!isDesktop && f.bbox) {
        setPane('document');
        requestAnimationFrame(() => document.getElementById('workbench')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    },
    [isDesktop],
  );

  // From the canvas: select the value and bring its row into view in the inspector.
  const onMark = (m) => {
    locate({ ...m, tone: m.status || 'accent' });
    setTab('evidence');
    requestAnimationFrame(() => document.getElementById(`ev-${m.key.replace(/\./g, '-')}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  // From the charts: locate a named field.
  const locateField = ({ doc: d, field }) => {
    const r = documentEvidence(c, d, currency).find((x) => x.field === field && x.kind === 'field');
    if (r) locate(r);
  };

  const back = (
    <Button variant="secondary" size="sm" onClick={() => setActiveTab(roleConfig.homeTab)}>
      <ArrowLeft /> Back
    </Button>
  );
  if (!ready)
    return (
      <div className="space-y-6">
        <PageHeader title="Case" actions={back} />
        <BackendRequired />
      </div>
    );
  if (!id)
    return (
      <div className="space-y-6">
        <PageHeader title="Case" actions={back} />
        <EmptyState title="No case selected" description="Open a case from the dashboard or exception queue." />
      </div>
    );
  if (error)
    return (
      <div className="space-y-6">
        <PageHeader title={id} actions={back} />
        <ErrorBanner message={error} onRetry={load} />
      </div>
    );
  if (!c) return <CaseSkeleton />;

  const canAct = ['company', 'admin'].includes(activeRole);
  const humanRouted = c.decision?.route && c.decision.route !== 'straight_through';
  const open = issues(c);
  const failCount = open.filter((k) => k.status === 'FAIL').length;
  const me = user?.email;
  const lastToAuthorised = [...(c.overrides || [])].reverse().find((o) => o.action === 'override' && o.to === 'Authorised');
  const makerChecker =
    me && me === c.prepared_by
      ? `You prepared ${c.id}, so you cannot approve or override it. A different approver is required.`
      : me && lastToAuthorised?.actor === me
        ? `You overrode ${c.id} to Authorised, so a different approver must approve it.`
        : null;

  const tabs = [
    {
      id: 'evidence',
      label: 'Evidence',
      count: open.length,
      tone: failCount ? 'danger' : open.length ? 'warn' : undefined,
    },
    { id: 'checks', label: 'Checks', count: (c.checks || []).length },
    ...(humanRouted ? [{ id: 'review', label: 'Review agent' }] : []),
    { id: 'agent', label: 'Agent run' },
    { id: 'records', label: 'Records' },
    { id: 'outputs', label: 'Outputs' },
    { id: 'audit', label: 'Audit' },
  ];
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'evidence';
  const canvasHeight = !canAct ? 'lg:h-[calc(100vh-7rem)]' : OPEN_STATUSES.includes(c.status) ? 'lg:h-[calc(100vh-14.5rem)]' : 'lg:h-[calc(100vh-11.5rem)]';

  return (
    <div className="relative">
      <div className="mb-6 flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={() => setActiveTab(roleConfig.homeTab)}>
          <ArrowLeft /> Back
        </Button>
        <div className="flex items-center gap-2 text-2xs text-ink-3">
          {c.updated_at && <span className="hidden sm:inline">Updated {relativeTime(c.updated_at)}</span>}
          <Button variant="ghost" size="sm" iconOnly onClick={load} aria-label="Reload case" title="Reload case">
            <RefreshCw />
          </Button>
        </div>
      </div>

      <CaseHeadline c={c} currency={currency} onOpenCase={(dup) => openCase(setActiveTab, dup)} />

      {(humanRouted && c.classification === 'Authorised') || decisionError ? (
        <div className="mt-6 space-y-3">
          {humanRouted && c.classification === 'Authorised' && (
            <div className="flex gap-3 rounded-lg border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <div className="font-medium">Authorised, but held for a person to approve</div>
                <ul className="mt-1 list-disc pl-4 text-xs">
                  {(c.decision.reasons || []).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {decisionError && (
            <div className="flex gap-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <div className="font-medium">Action blocked</div>
                <div className="text-xs">{decisionError}</div>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {c.precedents?.length > 0 && (
        <div className="mt-6">
          <PrecedentsCard precedents={c.precedents} />
        </div>
      )}

      {/* Reconciliation: real amounts and quantities, side by side */}
      <section aria-label="Reconciliation" className="mt-9 grid border-y border-line lg:grid-cols-2 lg:divide-x lg:divide-line">
        <Band eyebrow="Reconciliation" title="Amount against budget" className="lg:pr-8">
          <AmountVsBudget c={c} currency={currency} onLocate={locateField} />
          <ChecksGlance
            checks={c.checks}
            onOpen={() => {
              setTab('checks');
              setPane('inspector');
              document.getElementById('workbench')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </Band>
        <Band eyebrow="Reconciliation" title="Quantities: requested, completed, billed" className="border-t border-line lg:border-t-0 lg:pl-8">
          <QuantityComparison c={c} />
        </Band>
      </section>

      {/* Mobile: switch between the document and the inspector */}
      <div className="sticky top-16 z-20 -mx-4 mt-6 border-b border-line bg-canvas/90 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
        <SegmentedControl
          ariaLabel="Workbench view"
          value={pane}
          onChange={setPane}
          options={[
            {
              value: 'document',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Document
                </span>
              ),
            },
            {
              value: 'inspector',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <ListChecks className="h-3.5 w-3.5" aria-hidden="true" /> Evidence
                </span>
              ),
              count: open.length,
            },
          ]}
        />
      </div>

      <div id="workbench" className="mt-4 grid scroll-mt-32 gap-6 lg:mt-8 lg:scroll-mt-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8">
        <div className={`${pane === 'document' ? 'block' : 'hidden'} lg:sticky lg:top-20 lg:block lg:self-start`}>
          <DocumentCanvas
            c={c}
            doc={doc}
            onDoc={(d) => {
              setDoc(d);
              setPage(0);
            }}
            page={page}
            onPage={setPage}
            focus={focus}
            preview={isDesktop ? preview : null}
            marks={marks}
            onMark={onMark}
            onClearFocus={() => setFocus(null)}
            className={`h-[72vh] min-h-[26rem] ${canvasHeight}`}
          />
          {!isDesktop && focus && (
            <button
              type="button"
              onClick={() => setPane('inspector')}
              className="mt-3 w-full rounded-lg border border-line bg-surface py-2 text-xs font-medium text-accent focus-ring"
            >
              Back to evidence
            </button>
          )}
        </div>

        <div className={`${pane === 'inspector' ? 'block' : 'hidden'} min-w-0 space-y-5 lg:block`}>
          {humanRouted && <ReviewAgentBrief c={c} canRun={canAct} currency={currency} onOpen={() => setTab('review')} />}

          <div>
            <InspectorTabs tabs={tabs} value={activeTab} onChange={setTab} />
            <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`} className="pt-5">
              {activeTab === 'evidence' && <EvidencePanel c={c} doc={doc} currency={currency} focusKey={focus?.key} onLocate={locate} onPreview={setPreview} />}
              {activeTab === 'checks' && (
                <div className="space-y-6">
                  <ChecksPanel c={c} currency={currency} focusKey={focus?.key} onLocate={locate} />
                  {c.counterfactuals && <WhatWouldPass counterfactuals={c.counterfactuals} />}
                </div>
              )}
              {activeTab === 'review' && humanRouted && (
                <ReviewAgentPanel
                  key={c.id}
                  caseId={c.id}
                  investigation={c.investigation}
                  canRun={canAct}
                  onDone={load}
                  onError={(e) =>
                    addToast(e.status === 403 ? 'Only an approver or admin can run the review agent.' : `Review agent failed: ${e.message}`, 'error')
                  }
                />
              )}
              {activeTab === 'agent' && (
                <div className="space-y-6">
                  {c.trace?.length > 0 ? (
                    <div>
                      <h3 className="mb-1 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">How the agent processed this case</h3>
                      <p className="mb-3 text-xs text-ink-3">Steps that ran, from the case trace.</p>
                      <AgentGraph trace={c.trace} />
                    </div>
                  ) : (
                    <p className="text-xs text-ink-3">No agent trace was recorded for this case.</p>
                  )}
                  {c.cost && <CaseCostCard cost={c.cost} />}
                </div>
              )}
              {activeTab === 'records' && <RecordsPanel c={c} />}
              {activeTab === 'outputs' && <OutputsPanel
                  c={c}
                  canAct={canAct}
                  busy={busy}
                  onAskVendor={askVendor}
                  retryingId={retryingId}
                  onRetryNotification={retryNotif}
                  onReload={load}
                />}
              {activeTab === 'audit' && <AuditPanel c={c} />}
            </div>
          </div>
        </div>
      </div>

      {canAct ? (
        <DecisionBar
          c={c}
          busy={busy}
          note={note}
          onNote={setNote}
          overrideCls={overrideCls}
          onOverrideCls={setOverrideCls}
          onDecide={decide}
          onAskVendor={askVendor}
          makerChecker={makerChecker}
        />
      ) : (
        <p className="mt-10 border-t border-line pt-4 text-xs text-ink-3">
          Decisions on this case are made by an Approver or Admin. Your role can review the evidence.
        </p>
      )}
      {confirmDialog}
    </div>
  );
}
