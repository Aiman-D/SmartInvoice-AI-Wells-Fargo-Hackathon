import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, RefreshCw, Repeat } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner } from '../components/ui/States';
import { SimpleTable, BackendRequired, useBackendReady, fmtTime, openCase } from '../components/invoice/shared';
import { LearningCard } from '../components/invoice/LearningCard';

const short = (h) => (h ? `${String(h).slice(0, 10)}...` : '');
const asList = (x) => (Array.isArray(x) ? x : x?.entries || x?.items || []);

export function ControlsAuditPage() {
  const { addToast, setActiveTab, activeRole } = useApp();
  const { ready } = useBackendReady();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [verify, setVerify] = useState(null);
  const [submitted, setSubmitted] = useState([]);
  const [replayCase, setReplayCase] = useState('');
  const [replay, setReplay] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setRows(asList(await invoiceApi.audit('', 100)));
    } catch (e) {
      setError(e.status === 404 ? 'Audit endpoint not available yet.' : e.message);
    }
    try {
      const cs = asList(await invoiceApi.cases('submitted_to_sap'));
      setSubmitted(cs);
      setReplayCase((cur) => cur || cs[0]?.id || '');
    } catch { setSubmitted([]); }
  }, []);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  const doVerify = async () => {
    try {
      setVerify(await invoiceApi.verifyAudit());
    } catch (e) {
      addToast(e.status === 403 || e.status === 401 ? `Not permitted: ${e.message}` : `Verify failed: ${e.message}`, 'error');
    }
  };
  const doReplay = async () => {
    if (!replayCase) return;
    setBusy(true);
    try {
      const r = await invoiceApi.resubmitSap(replayCase);
      setReplay(r);
      load();
    } catch (e) {
      addToast(e.status === 403 || e.status === 401 ? `Not permitted: ${e.message}` : `Replay failed: ${e.message}`, 'error');
    } finally { setBusy(false); }
  };
  const replayStatus = replay?.status || replay?.sap_submission?.status;

  return (
    <div className="space-y-6">
      <PageHeader
        meta="Governance"
        title="Controls & audit"
        description="Tamper-evident audit ledger, maker-checker separation of duties and idempotent SAP payments."
        actions={<Button size="sm" variant="secondary" onClick={load}><RefreshCw /> Refresh</Button>}
      />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} onRetry={load} />}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Maker-checker">
              <p className="text-xs text-ink-2">The person who prepared a case, or who last overrode it to Authorised, cannot approve it. The server rejects this with a 403 and the attempt is audited.</p>
            </Card>
            <Card title="Idempotent SAP submission">
              <p className="text-xs text-ink-2">Each payment carries an idempotency key (vendor, invoice, amount, WO). A repeat submission returns the original SAP id and never creates a second payment.</p>
            </Card>
          </div>
          {activeRole !== 'user' && <LearningCard />}
          <Card
            title="Audit chain"
            action={<Button size="xs" onClick={doVerify}><ShieldCheck /> Verify audit chain</Button>}
          >
            {verify ? (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <Badge variant={verify.ok ? 'ok' : 'danger'} dot>{verify.ok ? 'Chain intact' : `Broken at seq ${verify.broken_at}`}</Badge>
                <span className="text-ink-3">{verify.entries} entries, head {short(verify.head_hash)}</span>
              </div>
            ) : <div className="text-xs text-ink-3">Each entry stores the hash of the previous one. Verification recomputes the chain.</div>}
          </Card>
          <Card title="Audit ledger" subtitle="Newest first" bodyClassName="p-0">
            <SimpleTable
              rows={rows.map((r) => ({ ...r, id: r.seq }))}
              empty="No audit entries yet."
              onRowClick={(r) => r.case_id && openCase(setActiveTab, r.case_id)}
              columns={[
                { key: 'seq', label: 'Seq' },
                { key: 'ts', label: 'Time', render: (r) => fmtTime(r.ts) },
                { key: 'actor', label: 'Actor' },
                { key: 'event', label: 'Event', render: (r) => <Badge>{r.event}</Badge> },
                { key: 'case_id', label: 'Case' },
                { key: 'prev_hash', label: 'Prev hash', render: (r) => <span className="font-mono">{short(r.prev_hash)}</span> },
                { key: 'hash', label: 'Hash', render: (r) => <span className="font-mono">{short(r.hash)}</span> },
              ]}
            />
          </Card>
          {activeRole === 'admin' && (
            <Card title="Replay SAP submission" subtitle="Demonstrates idempotency: the second submission must be ignored.">
              <div className="flex flex-wrap items-center gap-3">
                <select value={replayCase} onChange={(e) => setReplayCase(e.target.value)} className="h-8 rounded-md border border-line-strong bg-surface px-2 text-xs" aria-label="Submitted case">
                  {!submitted.length && <option value="">No submitted cases</option>}
                  {submitted.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}
                </select>
                <Button size="sm" onClick={doReplay} loading={busy} disabled={!replayCase}><Repeat /> Replay submission</Button>
                {replayStatus && <Badge variant={replayStatus === 'DUPLICATE_IGNORED' ? 'ok' : 'warn'} dot>{replayStatus}</Badge>}
              </div>
              {replay && <pre className="mt-3 max-h-60 overflow-auto rounded bg-subtle p-3 font-mono text-2xs text-ink">{JSON.stringify(replay, null, 2)}</pre>}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
