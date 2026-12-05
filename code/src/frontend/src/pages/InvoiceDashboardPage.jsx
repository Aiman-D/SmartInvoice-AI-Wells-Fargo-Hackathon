import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, FilePlus2, Trash2, AlertOctagon, ScrollText, ClipboardCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { invoiceApi } from '../lib/invoiceApi';
import { ROLES, ROLE_ORDER } from '../config/roleConfig';
import { OutcomeButton } from '../components/invoice/OutcomeButton';
import { ReasonCell } from '../components/invoice/Verdict';
import { Card, StatCard, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner } from '../components/ui/States';
import { ApproverLearning } from '../components/invoice/ApproverLearning';
import { VendorRiskCard } from '../components/invoice/VendorRisk';
import { ClassBadge, StatusBadge, ConfBar, SimpleTable, BackendRequired, useBackendReady, openCase, pct, fmtTime, CLASSES } from '../components/invoice/shared';

const ROLE_TITLES = {
  user: 'Processor dashboard',
  company: 'Approver dashboard',
  admin: 'Finance controls dashboard',
};

export function InvoiceDashboardPage() {
  const { setActiveTab, activeRole, roleConfig, user, addToast } = useApp();
  const [clearing, setClearing] = useState(false);
  const { ready } = useBackendReady();
  const [dash, setDash] = useState(null);
  const [cases, setCases] = useState([]);
  const [caseFilter, setCaseFilter] = useState(() =>
    activeRole === 'company' ? 'pending' : activeRole === 'user' ? 'mine' : 'all'
  );
  const [auditVerify, setAuditVerify] = useState(null);
  const [users, setUsers] = useState([]);
  const [updatingEmail, setUpdatingEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    setCaseFilter(activeRole === 'company' ? 'pending' : activeRole === 'user' ? 'mine' : 'all');
  }, [activeRole]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, c] = await Promise.all([invoiceApi.dashboard(), invoiceApi.cases()]);
      setDash(d);
      setCases(c);

      if (activeRole === 'admin') {
        const [v, u] = await Promise.all([
          invoiceApi.verifyAudit().catch(() => null),
          api.getUsers().catch(() => []),
        ]);
        setAuditVerify(v);
        setUsers(Array.isArray(u) ? u : []);
      } else {
        setAuditVerify(null);
        setUsers([]);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [activeRole]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const clearCases = async () => {
    if (!window.confirm('Delete all cases for a fresh demo? The audit log is kept. This cannot be undone.')) return;
    setClearing(true);
    try {
      const r = await invoiceApi.resetCases();
      addToast(`Cleared ${r.cleared} cases`, 'success');
      await load();
      setRefreshKey((k) => k + 1);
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

  const refresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    load();
  }, [load]);

  const byClass = dash?.by_classification || {};
  const total = dash?.total || 0;
  const colors = { Authorised: 'bg-ok', 'Work not done': 'bg-ink-3', Dispute: 'bg-danger', 'Need Review': 'bg-warn' };

  const pendingCases = cases
    .filter((c) => ['exception', 'pending_approval'].includes(c.status))
    .sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0));

  const mySubmissions = user?.email
    ? cases.filter((c) => (c.prepared_by || '').toLowerCase() === user.email.toLowerCase())
    : [];

  const activeRows =
    caseFilter === 'pending'
      ? pendingCases
      : caseFilter === 'mine'
      ? mySubmissions
      : cases;

  const caseTabs = [
    ...(activeRole === 'company' ? [{ id: 'pending', label: `Needs review (${pendingCases.length})` }] : []),
    ...(activeRole === 'user' ? [{ id: 'mine', label: `My submissions (${mySubmissions.length})` }] : []),
    { id: 'all', label: `All cases (${cases.length})` },
    ...(activeRole !== 'company' ? [{ id: 'pending', label: `Needs review (${pendingCases.length})` }] : []),
  ];

  const caseColumns = [
    { key: 'id', label: 'Case', render: (r) => <span className="whitespace-nowrap font-medium">{r.id}</span> },
    { key: 'wo', label: 'Work order', render: (r) => <span className="whitespace-nowrap">{r.work_order?.fields?.wo_number?.value ?? ''}</span> },
    { key: 'classification', label: 'Result', render: (r) => <ClassBadge value={r.classification} /> },
    { key: 'confidence', label: 'Confidence', render: (r) => <ConfBar value={r.confidence} /> },
    { key: 'why', label: 'Reason', render: (r) => <ReasonCell c={r} /> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
    { key: 'updated', label: 'Updated', render: (r) => <span className="whitespace-nowrap text-xs text-ink-3">{fmtTime(r.updated_at)}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        meta={`${roleConfig.portalTitle}${user?.org ? ` · ${user.org}` : ''}`}
        title={ROLE_TITLES[activeRole] || 'Invoice processing'}
        description={roleConfig.subtitle}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={refresh} loading={loading} disabled={!ready}><RefreshCw /> Refresh</Button>
            {activeRole !== 'user' && (
              <OutcomeButton disabled={!ready} onError={setError} onDone={() => { load(); setRefreshKey((k) => k + 1); }} />
            )}
            {activeRole === 'company' && (
              <Button size="sm" onClick={() => setActiveTab('invoice-exceptions')}>
                <AlertOctagon /> Review queue ({pendingCases.length})
              </Button>
            )}
            {activeRole === 'admin' && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('invoice-controls')}>
                  <ScrollText /> Controls &amp; audit
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('invoice-eval')}>
                  <ClipboardCheck /> Evaluation
                </Button>
                <Button variant="secondary" size="sm" loading={clearing} disabled={!ready} onClick={clearCases}
                  title="Admin: delete all cases for a fresh demo. The audit log is kept.">
                  <Trash2 /> Clear cases
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant={activeRole === 'company' ? 'secondary' : 'primary'}
              onClick={() => setActiveTab('invoice-process')}
            >
              <FilePlus2 /> Process invoice
            </Button>
          </>
        }
      />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} onRetry={refresh} />}

          {/* Role-specific KPI row */}
          {activeRole === 'user' && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <StatCard label="Processed cases" value={total} />
              <StatCard label="My submissions" value={mySubmissions.length} delta={user?.email || ''} />
              <StatCard label="Straight-through rate" value={pct(dash?.stp_rate)} />
              <StatCard label="Needs follow-up" value={dash?.exception_queue ?? 0} tone={dash?.exception_queue ? 'danger' : undefined} />
              <StatCard label="Avg confidence" value={pct(dash?.avg_confidence)} />
            </div>
          )}

          {activeRole === 'company' && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <StatCard label="Pending approval" value={dash?.exception_queue ?? 0} tone={dash?.exception_queue ? 'danger' : undefined} delta="Exceptions & held cases" />
              <StatCard label="Total cases" value={total} />
              <StatCard label="Straight-through rate" value={pct(dash?.stp_rate)} />
              <StatCard label="Approver agreement" value={pct(dash?.learning?.agreement_rate)} />
              <StatCard label="Est. hours saved" value={dash?.hours_saved_estimate ?? 0} />
            </div>
          )}

          {activeRole === 'admin' && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <StatCard label="Total cases" value={total} />
              <StatCard
                label="Audit chain"
                value={auditVerify ? (auditVerify.ok ? 'Intact' : 'Broken') : '—'}
                tone={auditVerify && !auditVerify.ok ? 'danger' : undefined}
                delta={auditVerify ? `${auditVerify.entries} entries` : ''}
              />
              <StatCard label="Straight-through rate" value={pct(dash?.stp_rate)} />
              <StatCard label="Exception queue" value={dash?.exception_queue ?? 0} tone={dash?.exception_queue ? 'danger' : undefined} />
              <StatCard label="Registered users" value={users.length} delta="RBAC directory" />
            </div>
          )}

          {/* Unified single Cases card (no redundant duplicate tables) */}
          <Card
            title={
              caseFilter === 'pending'
                ? 'Awaiting review'
                : caseFilter === 'mine'
                ? 'My submitted cases'
                : 'Recent cases'
            }
            subtitle={
              caseFilter === 'pending'
                ? 'Held and exception cases ordered by lowest confidence first'
                : caseFilter === 'mine'
                ? `Cases submitted by ${user?.email || 'you'}`
                : 'Latest processed invoices across the workspace'
            }
            action={
              <div className="inline-flex rounded-md border border-line bg-subtle p-0.5 text-xs">
                {caseTabs.map((t) => {
                  const active = caseFilter === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCaseFilter(t.id)}
                      className={`rounded px-2.5 py-1 font-medium transition-colors ${
                        active ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            }
            bodyClassName="p-0"
          >
            <SimpleTable
              rows={activeRows.slice(0, 10)}
              onRowClick={(r) => openCase(setActiveTab, r.id)}
              empty={
                caseFilter === 'pending'
                  ? 'No cases waiting for review right now.'
                  : caseFilter === 'mine'
                  ? 'You have not submitted any cases yet — click Process invoice to start.'
                  : 'No cases yet. Process an invoice to get started.'
              }
              columns={caseColumns}
            />
          </Card>

          {/* Classification breakdown (all roles) */}
          <Card title="Classification breakdown">
            <div className="space-y-2.5">
              {CLASSES.map((c) => (
                <div key={c} className="flex items-center gap-3 text-xs">
                  <div className="w-28 text-ink-2">{c}</div>
                  <div className="h-2.5 flex-1 overflow-hidden rounded bg-subtle">
                    <div className={`h-full ${colors[c]}`} style={{ width: `${total ? ((byClass[c] || 0) / total) * 100 : 0}%` }} />
                  </div>
                  <div className="w-8 text-right tabular text-ink">{byClass[c] || 0}</div>
                </div>
              ))}
            </div>
          </Card>

          {/* Admin user & role management */}
          {activeRole === 'admin' && (
            <Card
              title="User & role access control"
              subtitle="Manage portal permissions for registered accounts (AP Processor, Approver, Auditor / Admin)"
              bodyClassName="p-0"
            >
              <SimpleTable
                rows={users.map((u) => ({ ...u, id: u.email }))}
                empty="No users found."
                columns={[
                  { key: 'name', label: 'Name', render: (u) => <span className="font-medium text-ink">{u.name}</span> },
                  { key: 'email', label: 'Email', render: (u) => <span className="font-mono text-xs text-ink-2">{u.email}</span> },
                  { key: 'org', label: 'Organization' },
                  {
                    key: 'role',
                    label: 'Role',
                    render: (u) => (
                      <div className="flex items-center gap-2">
                        <Badge variant={u.role === 'admin' ? 'danger' : u.role === 'company' ? 'accent' : 'info'}>
                          {ROLES[u.role]?.label || u.role}
                        </Badge>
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
          )}

          {/* Approver & Admin learning + vendor risk */}
          {activeRole !== 'user' && dash?.learning && (
            <ApproverLearning learning={dash.learning} onOpenCase={(id) => openCase(setActiveTab, id)} />
          )}
          <VendorRiskCard refreshKey={refreshKey} />
        </>
      )}
    </div>
  );
}
