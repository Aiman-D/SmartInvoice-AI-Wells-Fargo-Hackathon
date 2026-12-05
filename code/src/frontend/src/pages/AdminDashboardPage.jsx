import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { RefreshCw, Trash2, ScrollText, ClipboardCheck, Activity, SlidersHorizontal, Plug, ArrowUpRight, ShieldAlert, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { invoiceApi } from '../lib/invoiceApi';
import { ROLES } from '../config/roleConfig';
import { OutcomeButton } from '../components/invoice/OutcomeButton';
import { VendorRiskCard } from '../components/invoice/VendorRisk';
import { Button } from '../components/ui/Button';
import { ErrorBanner, Skeleton } from '../components/ui/States';
import { EASE_OUT } from '../components/ui/motion';
import { BackendRequired, useBackendReady, openCase, fmtMoney, pct } from '../components/invoice/shared';
import { attentionItems, journal, finance } from '../components/admin/adminModel';
import { InvoiceFlow } from '../components/admin/InvoiceFlow';
import { SystemIntegrity } from '../components/admin/SystemIntegrity';
import { AccessGovernance } from '../components/admin/AccessGovernance';
import { ActivityJournal } from '../components/admin/ActivityJournal';
import { FinancialOversight } from '../components/admin/FinancialOversight';

const TONE = {
  danger: 'border-danger/40 bg-danger-soft text-danger',
  warn: 'border-warn/40 bg-warn-soft text-warn',
  info: 'border-accent/30 bg-accent-soft text-accent-ink',
};

const TOOLS = [
  { tab: 'invoice-controls', label: 'Controls & audit', hint: 'Full hash-chained ledger', Icon: ScrollText },
  { tab: 'invoice-dial', label: 'Automation dial', hint: 'Thresholds', Icon: SlidersHorizontal },
  { tab: 'invoice-scale', label: 'Scale & reliability', hint: 'Benchmarks and jobs', Icon: Activity },
  { tab: 'invoice-eval', label: 'Evaluation suite', hint: 'Hold-out accuracy', Icon: ClipboardCheck },
  { tab: 'invoice-integrations', label: 'Integrations', hint: 'Mock mailbox and SAP', Icon: Plug },
];

// Average time per pipeline step across the recorded case traces (from /invoices/cost).
function StepTimes({ cost }) {
  const steps = cost.slowest_steps;
  const max = Math.max(1, ...steps.map((s) => s.avg_ms));
  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">Where processing time goes</h3>
        <span className="text-2xs text-ink-3">average per step across {cost.invoices} case traces · from records</span>
      </div>
      <ul className="mt-3 space-y-2">
        {steps.map((s, i) => (
          <li key={s.step} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_4.5rem] items-center gap-3 text-xs">
            <span className="truncate font-mono text-2xs text-ink-2">{s.step}</span>
            <span className="h-1.5 rounded-full bg-subtle">
              <motion.span
                className="block h-full rounded-full bg-navy-600"
                initial={{ width: 0 }}
                animate={{ width: `${(s.avg_ms / max) * 100}%` }}
                transition={{ duration: 0.5, delay: i * 0.05, ease: EASE_OUT }}
              />
            </span>
            <span className="text-right font-mono tabular text-ink">{Math.round(s.avg_ms)} ms</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const settle = (p) => p.then((v) => ({ ok: true, v })).catch((e) => ({ ok: false, e: e?.message || 'Request failed' }));

// Executive Control Center: is the operation healthy, is it governed, and where is the money.
// Every figure comes from the API; live, since-restart, simulated and unavailable figures are labelled as such.
export function AdminDashboardPage() {
  const reduce = useReducedMotion();
  const { setActiveTab, user, roleConfig, addToast, health } = useApp();
  const { ready } = useBackendReady();
  const me = user?.email || '';

  const [data, setData] = useState(null);
  const [users, setUsers] = useState([]);
  const [updatingEmail, setUpdatingEmail] = useState('');
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [cases, dash, verify, audit, u, overview, metrics, jobs, cost, sap, mail] = await Promise.all([
      settle(invoiceApi.cases()),
      settle(invoiceApi.dashboard()),
      settle(invoiceApi.verifyAudit()),
      settle(invoiceApi.audit('', 200)),
      settle(api.getUsers()),
      settle(api.getAdminOverview()),
      settle(invoiceApi.opsMetrics()),
      settle(invoiceApi.jobs()),
      settle(invoiceApi.cost()),
      settle(invoiceApi.sapPayments()),
      settle(invoiceApi.mailbox()),
    ]);
    if (!cases.ok) setError(cases.e);
    const v = (r, fallback = null) => (r.ok ? r.v : fallback);
    const list = (r) => (r.ok ? (Array.isArray(r.v) ? r.v : r.v?.entries || []) : null);
    setData({
      cases: Array.isArray(v(cases)) ? v(cases) : [],
      dash: v(dash),
      verify: v(verify),
      verifyError: verify.ok ? '' : verify.e,
      audit: list(audit) || [],
      access: v(overview)?.audit_events || [],
      metrics: v(metrics),
      jobs: list(jobs),
      cost: v(cost),
      sap: list(sap),
      mail: list(mail),
      partial: [dash, verify, audit, u, overview, metrics, cost].filter((r) => !r.ok).length,
    });
    setUsers(Array.isArray(v(u)) ? v(u) : []);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const refresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    load();
  }, [load]);

  // Unchanged: Admin-only reset with the browser confirmation.
  const clearCases = async () => {
    if (!window.confirm('Delete all cases for a fresh demo? The audit log is kept. This cannot be undone.')) return;
    setClearing(true);
    try {
      const r = await invoiceApi.resetCases();
      addToast(`Cleared ${r.cleared} cases`, 'success');
      refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setClearing(false);
    }
  };

  // Unchanged: role change and request approval through PATCH /auth/users/{email}/role (Admin-only on the server).
  const handleRoleChange = async (targetEmail, nextRole) => {
    setUpdatingEmail(targetEmail);
    try {
      await api.updateUserRole(targetEmail, nextRole);
      addToast(`Updated ${targetEmail} to ${ROLES[nextRole]?.label || nextRole}`, 'success');
      const updated = await api.getUsers().catch(() => []);
      setUsers(Array.isArray(updated) ? updated : []);
      const overview = await api.getAdminOverview().catch(() => null);
      if (overview?.audit_events) setData((d) => (d ? { ...d, access: overview.audit_events } : d));
    } catch (e) {
      addToast(e.message || 'Could not update role', 'error');
    } finally {
      setUpdatingEmail('');
    }
  };

  const cases = data?.cases || [];
  const f = useMemo(() => finance(cases), [cases]);
  const entries = useMemo(() => journal(data?.audit, data?.access), [data]);
  const attention = useMemo(() => (data ? attentionItems({ users, cases, me, verify: data.verify, metrics: data.metrics }) : []), [data, users, cases, me]);
  const sentAuto = cases.filter((c) => c.status === 'submitted_to_sap').length;
  const approvedN = cases.filter((c) => c.status === 'approved').length;
  const broken = data?.verify?.ok === false;
  const goCase = (id) => openCase(setActiveTab, id);
  const goAttention = (a) => (a.tab ? setActiveTab(a.tab) : document.getElementById(a.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));

  return (
    <motion.div initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, ease: EASE_OUT }}>
      {/* editorial header */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="max-w-3xl">
          <div className="flex items-center gap-3 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
            <span className="h-px w-8 bg-ink" aria-hidden="true" />
            {roleConfig.portalTitle} · Executive control center
          </div>
          <h1 className="mt-3 font-editorial text-[36px] leading-[1.08] tracking-[-0.01em] text-ink sm:text-[46px]">
            {!data
              ? 'The state of the operation'
              : cases.length
                ? `${cases.length} invoice${cases.length === 1 ? '' : 's'} processed.`
                : 'No invoices processed yet.'}
          </h1>
          {data && cases.length > 0 && (
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
              {sentAuto} went straight to SAP ({pct(cases.length ? sentAuto / cases.length : null)}), {approvedN} {approvedN === 1 ? 'was' : 'were'} approved by
              a person, and {f.held} {f.held === 1 ? 'is' : 'are'} held{f.exposureCases ? ` with ${fmtMoney(f.exposure)} readable` : ''}
              {f.unreadable.length ? ` (${f.unreadable.length} unreadable)` : ''}.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={refresh} loading={loading} disabled={!ready}>
            <RefreshCw /> Refresh
          </Button>
          <OutcomeButton disabled={!ready} onError={setError} onDone={refresh} />
          <Button variant="secondary" size="sm" onClick={() => setActiveTab('invoice-controls')}>
            <ScrollText /> Audit ledger
          </Button>
          <Button size="sm" onClick={() => setActiveTab('invoice-eval')}>
            <ClipboardCheck /> Evaluation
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

          {/* a broken audit chain is shown before anything else */}
          {broken && (
            <button
              type="button"
              role="alert"
              onClick={() => setActiveTab('invoice-controls')}
              className="mt-6 flex w-full items-center gap-3 rounded-xl bg-danger px-5 py-4 text-left text-white shadow-raised focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-danger/40"
            >
              <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-base font-semibold">The audit chain failed verification</span>
                <span className="block text-xs text-white/90">
                  Broken{data.verify.broken_at ? ` at entry ${data.verify.broken_at}` : ''}. Records after that point cannot be trusted until investigated.
                </span>
              </span>
              <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
            </button>
          )}

          {/* attention strip */}
          {attention.filter((a) => a.id !== 'chain').length > 0 && (
            <div className="mt-6 flex flex-wrap items-center gap-2" aria-label="Needs your attention">
              <span className="mr-1 inline-flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Needs attention
              </span>
              {attention
                .filter((a) => a.id !== 'chain')
                .map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => goAttention(a)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-shadow hover:shadow-raised focus-ring ${TONE[a.tone]}`}
                  >
                    {a.label} <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                ))}
            </div>
          )}

          {data?.partial > 0 && <p className="mt-3 text-2xs text-ink-3">Some sources did not respond; their figures show as “—”.</p>}

          {/* flow + integrity */}
          <div className="mt-8 grid gap-10 border-t-[3px] border-double border-ink/70 pt-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <section aria-labelledby="flow-title" className="min-w-0">
              <h2 id="flow-title" className="font-editorial text-[26px] leading-tight text-ink">
                Invoice flow
              </h2>
              <p className="mt-1 max-w-xl text-xs text-ink-3">
                Where every case stands now: its current route and current status. Band width is the number of cases; click a band to open the matching page.
              </p>
              <div className="mt-6">{data ? <InvoiceFlow cases={cases} onNavigate={setActiveTab} /> : <Skeleton className="h-72 w-full rounded-xl" />}</div>
              {data?.cost?.slowest_steps?.length > 0 && <StepTimes cost={data.cost} />}
            </section>
            <div>
              {data ? (
                <SystemIntegrity
                  health={health}
                  metrics={data.metrics}
                  verify={data.verify}
                  verifyError={data.verifyError}
                  cost={data.cost}
                  jobs={data.jobs}
                  sap={data.sap}
                  mail={data.mail}
                  onNavigate={setActiveTab}
                />
              ) : (
                <Skeleton className="h-[34rem] w-full rounded-2xl" />
              )}
            </div>
          </div>

          {data && (
            <>
              <div className="mt-12 border-y border-line py-10">
                <FinancialOversight cases={cases} onNavigate={setActiveTab} onOpenCase={goCase} />
              </div>

              <div className="mt-12 grid gap-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                <AccessGovernance users={users} me={me} updatingEmail={updatingEmail} onRoleChange={handleRoleChange} cases={cases} onOpenCase={goCase} />
                <ActivityJournal
                  entries={entries}
                  sources={`Latest ${data.audit.length} hash-chained invoice events and ${data.access.length} access-log events (sign-ins and role changes).`}
                  onOpenCase={goCase}
                  onNavigate={setActiveTab}
                />
              </div>

              {/* vendor risk: the existing card, unchanged */}
              <section aria-labelledby="vendor-title" className="mt-14 border-t-[3px] border-double border-ink/70 pt-8">
                <h2 id="vendor-title" className="font-editorial text-[26px] leading-tight text-ink">
                  Vendor risk
                </h2>
                <p className="mb-4 mt-1 text-xs text-ink-3">Advisory signals only. They never change a classification or a decision; the rules do.</p>
                <VendorRiskCard refreshKey={refreshKey} />
              </section>

              {/* system tools */}
              <section aria-labelledby="tools-title" className="mt-12">
                <h2 id="tools-title" className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
                  System tools
                </h2>
                <div className="mt-3 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
                  {TOOLS.map((t) => (
                    <button
                      key={t.tab}
                      type="button"
                      onClick={() => setActiveTab(t.tab)}
                      className="group flex items-start gap-3 bg-surface px-4 py-3.5 text-left transition-colors hover:bg-subtle focus-visible:relative focus-visible:z-10 focus-ring"
                    >
                      <t.Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-3 group-hover:text-accent" aria-hidden="true" />
                      <span>
                        <span className="block text-[13px] font-medium text-ink">{t.label}</span>
                        <span className="block text-2xs text-ink-3">{t.hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* danger zone */}
              <section aria-labelledby="danger-title" className="mt-12 rounded-xl border border-danger/40 bg-danger-soft/40 p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="max-w-xl">
                    <h2 id="danger-title" className="flex items-center gap-2 text-sm font-semibold text-danger">
                      <Trash2 className="h-4 w-4" aria-hidden="true" /> Danger zone
                    </h2>
                    <p className="mt-1 text-xs text-ink-2">
                      Clear cases deletes every case for a fresh demo. The audit log is kept. This cannot be undone, and you will be asked to confirm.
                    </p>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    loading={clearing}
                    disabled={!ready}
                    onClick={clearCases}
                    title="Admin: delete all cases for a fresh demo. The audit log is kept."
                  >
                    <Trash2 /> Clear cases
                  </Button>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </motion.div>
  );
}
