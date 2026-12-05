import React, { useEffect, useState, useCallback } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { RefreshCw, Trash2, ScrollText, ClipboardCheck, ShieldCheck, Activity, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { invoiceApi } from '../lib/invoiceApi';
import { ROLES, ROLE_ORDER } from '../config/roleConfig';
import { OutcomeButton } from '../components/invoice/OutcomeButton';
import { VendorRiskCard } from '../components/invoice/VendorRisk';
import { VendorSpendCard } from '../components/invoice/VendorSpend';
import { BatchMetricsHistory } from '../components/invoice/BatchMetricsHistory';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner } from '../components/ui/States';
import { SimpleTable, BackendRequired, useBackendReady, openCase, pct, fmtTime, CLASSES } from '../components/invoice/shared';

const BAR_COLORS = {
  Authorised: 'bg-ok',
  'Work not done': 'bg-ink-3',
  Dispute: 'bg-danger',
  'Need Review': 'bg-warn',
};

export function AdminDashboardPage() {
  const prefersReducedMotion = useReducedMotion();
  const { setActiveTab, user, roleConfig, addToast } = useApp();
  const { ready } = useBackendReady();

  const [dash, setDash] = useState(null);
  const [auditVerify, setAuditVerify] = useState(null);
  const [auditEntries, setAuditEntries] = useState([]);
  const [users, setUsers] = useState([]);
  const [updatingEmail, setUpdatingEmail] = useState('');
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, v, a, u] = await Promise.all([
        invoiceApi.dashboard(),
        invoiceApi.verifyAudit().catch(() => null),
        invoiceApi.audit('', 6).catch(() => []),
        api.getUsers().catch(() => []),
      ]);
      setDash(d);
      setAuditVerify(v);
      setAuditEntries(Array.isArray(a) ? a : a?.entries || []);
      setUsers(Array.isArray(u) ? u : []);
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

  const handleRoleChange = async (targetEmail, nextRole) => {
    setUpdatingEmail(targetEmail);
    try {
      await api.updateUserRole(targetEmail, nextRole);
      addToast(`Updated ${targetEmail} to ${ROLES[nextRole]?.label || nextRole}`, 'success');
      const updated = await api.getUsers().catch(() => []);
      setUsers(Array.isArray(updated) ? updated : []);
    } catch (e) {
      addToast(e.message || 'Could not update role', 'error');
    } finally {
      setUpdatingEmail('');
    }
  };

  const total = dash?.total || 0;
  const byClass = dash?.by_classification || {};

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      {/* Editorial Controls Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-6 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="eyebrow">{roleConfig.portalTitle}{user?.org ? ` · ${user.org}` : ''}</p>
          <h1 className="font-editorial mt-1 text-2xl tracking-tight text-ink sm:text-3xl">
            Finance Controls &amp; Governance
          </h1>
          <p className="mt-1 text-xs text-ink-2">{roleConfig.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={refresh} loading={loading} disabled={!ready}>
            <RefreshCw /> Refresh
          </Button>
          <OutcomeButton disabled={!ready} onError={setError} onDone={refresh} />
          <Button variant="secondary" size="sm" onClick={() => setActiveTab('invoice-controls')}>
            <ScrollText /> Audit ledger
          </Button>
          <Button size="sm" onClick={() => setActiveTab('invoice-eval')}>
            <ClipboardCheck /> Evaluation
          </Button>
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
      </div>

      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} onRetry={refresh} />}

          {/* 4 Governance KPIs */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setActiveTab('invoice-controls')}
              className="rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-line-strong"
            >
              <span className="text-xs text-ink-3">Audit chain integrity</span>
              <div className={`mt-1.5 flex items-center gap-2 text-2xl font-semibold ${auditVerify && !auditVerify.ok ? 'text-danger' : 'text-ok'}`}>
                <ShieldCheck className="h-5 w-5" />
                <span>{auditVerify ? (auditVerify.ok ? 'Intact' : 'Broken') : '—'}</span>
              </div>
              <p className="mt-1 text-2xs text-ink-3">
                {auditVerify ? `${auditVerify.entries} chained entries` : 'Click to inspect ledger'}
              </p>
            </button>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Registered accounts</span>
              <div className="mt-1.5 text-2xl font-semibold tabular text-ink">{users.length}</div>
              <p className="mt-1 text-2xs text-ink-3">Role-based access directory</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Processed / STP rate</span>
              <div className="mt-1.5 text-2xl font-semibold tabular text-ink">{total} · {pct(dash?.stp_rate)}</div>
              <p className="mt-1 text-2xs text-ink-3">{dash?.exception_queue ?? 0} currently in exception queue</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <span className="text-xs text-ink-3">Approver agreement</span>
              <div className="mt-1.5 text-2xl font-semibold tabular text-ink">{pct(dash?.learning?.agreement_rate)}</div>
              <p className="mt-1 text-2xs text-ink-3">{dash?.hours_saved_estimate ?? 0} est. hours saved</p>
            </div>
          </div>

          {/* RBAC User Management & Recent Audit Feed */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <Card
                title="User & role access control"
                subtitle="Assign AP Processor, Approver, or Auditor / Admin permissions"
                bodyClassName="p-0"
              >
                <SimpleTable
                  rows={users.map((u) => ({ ...u, id: u.email }))}
                  empty="No users found."
                  columns={[
                    { key: 'name', label: 'Name', render: (u) => <span className="font-medium text-ink">{u.name}</span> },
                    { key: 'email', label: 'Email', render: (u) => <span className="font-mono text-xs text-ink-2">{u.email}</span> },
                    { key: 'org', label: 'Department' },
                    {
                      key: 'role',
                      label: 'Role',
                      render: (u) => (
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={u.role === 'admin' ? 'danger' : u.role === 'company' ? 'accent' : 'info'}>
                            {ROLES[u.role]?.label || u.role}
                          </Badge>
                          {u.requested_role && u.requested_role !== u.role && (
                            <Button
                              size="xs"
                              variant="secondary"
                              disabled={updatingEmail === u.email}
                              onClick={() => handleRoleChange(u.email, u.requested_role)}
                              title={`Approve pending request for ${ROLES[u.requested_role]?.label || u.requested_role}`}
                            >
                              Approve {ROLES[u.requested_role]?.label || u.requested_role}
                            </Button>
                          )}
                          <select
                            aria-label={`Change role for ${u.email}`}
                            value={u.role}
                            disabled={updatingEmail === u.email || u.email === user?.email}
                            onChange={(e) => handleRoleChange(u.email, e.target.value)}
                            className="h-7 rounded-md border border-line-strong bg-surface px-2 text-xs text-ink disabled:opacity-50"
                          >
                            {ROLE_ORDER.map((rk) => (
                              <option key={rk} value={rk}>{ROLES[rk].label}</option>
                            ))}
                          </select>
                        </div>
                      ),
                    },
                  ]}
                />
              </Card>
            </div>

            <Card
              title="System controls"
              subtitle="Audit, policy & scale tools"
            >
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('invoice-dial')}
                  className="flex w-full items-center justify-between rounded-lg border border-line bg-subtle/50 px-3 py-2.5 text-left transition-colors hover:bg-subtle"
                >
                  <span className="flex items-center gap-2 text-xs font-medium text-ink">
                    <SlidersHorizontal className="h-4 w-4 text-accent" /> Automation dial
                  </span>
                  <span className="text-2xs text-ink-3">Thresholds</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('invoice-scale')}
                  className="flex w-full items-center justify-between rounded-lg border border-line bg-subtle/50 px-3 py-2.5 text-left transition-colors hover:bg-subtle"
                >
                  <span className="flex items-center gap-2 text-xs font-medium text-ink">
                    <Activity className="h-4 w-4 text-ink-2" /> Scale &amp; reliability
                  </span>
                  <span className="text-2xs text-ink-3">Benchmarks</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('invoice-eval')}
                  className="flex w-full items-center justify-between rounded-lg border border-line bg-subtle/50 px-3 py-2.5 text-left transition-colors hover:bg-subtle"
                >
                  <span className="flex items-center gap-2 text-xs font-medium text-ink">
                    <ClipboardCheck className="h-4 w-4 text-ink-2" /> Evaluation suite
                  </span>
                  <span className="text-2xs text-ink-3">Hold-out</span>
                </button>
              </div>
            </Card>
          </div>

          {/* Latest Audit Events + Classification */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card
              title="Latest audit ledger events"
              subtitle="Tamper-evident hash chain"
              action={
                <Button size="xs" variant="secondary" onClick={() => setActiveTab('invoice-controls')}>
                  Full ledger
                </Button>
              }
              bodyClassName="p-0"
            >
              <SimpleTable
                rows={auditEntries.map((r) => ({ ...r, id: r.seq }))}
                empty="No audit events recorded yet."
                onRowClick={(r) => r.case_id && openCase(setActiveTab, r.case_id)}
                columns={[
                  { key: 'seq', label: 'Seq' },
                  { key: 'actor', label: 'Actor' },
                  { key: 'event', label: 'Event', render: (r) => <Badge>{r.event}</Badge> },
                  { key: 'case_id', label: 'Case', render: (r) => r.case_id || '—' },
                  { key: 'ts', label: 'Time', render: (r) => <span className="text-xs text-ink-3">{fmtTime(r.ts)}</span> },
                ]}
              />
            </Card>

            <Card title="Classification distribution" subtitle="Across all processed cases">
              <div className="space-y-3">
                {CLASSES.map((c) => {
                  const count = byClass[c] || 0;
                  const width = total ? (count / total) * 100 : 0;
                  return (
                    <div key={c} className="flex items-center gap-3 text-xs">
                      <div className="w-28 text-ink-2">{c}</div>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-subtle">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${BAR_COLORS[c] || 'bg-accent'}`}
                          style={{ width: `${width}%` }}
                        />
                      </div>
                      <div className="w-10 text-right font-mono text-ink">{count}</div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          <BatchMetricsHistory refreshKey={refreshKey} />
          <VendorSpendCard view="admin" refreshKey={refreshKey} />
          <VendorRiskCard refreshKey={refreshKey} />
        </>
      )}
    </motion.div>
  );
}
