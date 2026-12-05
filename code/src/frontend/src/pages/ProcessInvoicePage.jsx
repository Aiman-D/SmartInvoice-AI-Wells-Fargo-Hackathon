import React, { useEffect, useState, useRef } from 'react';
import { Play, CheckCircle2, Loader2, Circle, Copy, ExternalLink } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { FileDropzone } from '../components/ui/FileDropzone';
import { ErrorBanner } from '../components/ui/States';
import { BackendRequired, useBackendReady, openCase, ClassBadge, StatusBadge, fmtTime } from '../components/invoice/shared';

// Each stage of the pipeline and the trace steps it covers (see backend app/invoice/agent.py).
const STEPS = [
  { label: 'Planner', steps: ['plan'] },
  { label: 'Extraction agent', steps: ['extract_invoice', 'vision_assist', 'extract_work_order', 'match_lines'] },
  { label: 'Lookup tools', steps: ['lookup_work_order', 'lookup_supplier', 'find_contract', 'approval_for', 'accounting_for'] },
  { label: 'Notes agent', steps: ['analyse_notes'] },
  { label: 'Validation agent (rules + AI text screen)', steps: ['screen_text', 'run_checks'] },
  { label: 'Classification agent (rules)', steps: ['classify'] },
  { label: 'Decision gate (rules)', steps: ['decide'] },
  { label: 'Payment / exception agent', steps: ['build_payment_request', 'submit_to_sap', 'request_approval', 'send_exception_email'] },
];

export function ProcessInvoicePage() {
  const { setActiveTab } = useApp();
  const { ready } = useBackendReady();
  const [samples, setSamples] = useState([]);
  const [wo, setWo] = useState('');
  const [invFile, setInvFile] = useState(null);
  const [woFile, setWoFile] = useState(null);
  const [useAi, setUseAi] = useState(true);
  const [running, setRunning] = useState(false);
  const [stepIdx, setStepIdx] = useState(-1);
  const [trace, setTrace] = useState(null);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState([]);
  const timer = useRef(null);

  useEffect(() => {
    if (!ready) return;
    invoiceApi.samples().then(setSamples).catch((e) => setError(e.message));
  }, [ready]);
  useEffect(() => () => clearInterval(timer.current), []);

  // Has this exact invoice file been processed before? Then offer the existing case instead of a new one.
  useEffect(() => {
    setExisting([]);
    if (!ready || (!wo && !invFile)) return undefined;
    let live = true;
    const ask = invFile ? invoiceApi.existingForUpload(invFile) : invoiceApi.existingForSample(wo);
    ask.then((r) => live && setExisting(r.cases || [])).catch(() => {});
    return () => { live = false; };
  }, [ready, wo, invFile]);

  const canRun = (wo || invFile) && !running;

  const run = async () => {
    setError('');
    setTrace(null);
    setRunning(true);
    setStepIdx(0);
    // The call is one request; the step list advances while we wait, then shows the real trace.
    timer.current = setInterval(() => setStepIdx((i) => Math.min(i + 1, STEPS.length - 1)), 700);
    try {
      const res = wo && !invFile ? await invoiceApi.processSample(wo, useAi) : await invoiceApi.processUpload(invFile, woFile, useAi);
      clearInterval(timer.current);
      setStepIdx(STEPS.length);
      setTrace(res.trace || []);
      setTimeout(() => openCase(setActiveTab, res.id), 1200);
    } catch (e) {
      clearInterval(timer.current);
      setError(e.message);
      setRunning(false);
      setStepIdx(-1);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader meta="Agent" title="Process invoice" description="Pick a sample work order and invoice pair, or upload your own, then run the agent." />
      {!ready ? <BackendRequired /> : (
        <>
          {error && <ErrorBanner message={error} />}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="1. Choose documents" subtitle="Sample pairs from the organiser data set">
              <div className="flex flex-wrap gap-1.5">
                {samples.map((s) => (
                  <button
                    key={s.wo}
                    onClick={() => { setWo(s.wo); setInvFile(null); setWoFile(null); }}
                    className={`flex items-center gap-1.5 rounded border px-2 py-1 text-xs ${wo === s.wo ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line-strong bg-surface text-ink-2 hover:bg-subtle'}`}
                  >
                    {s.wo}
                    {s.kind && s.kind.includes('scan') && <Badge variant="warn">scan</Badge>}
                  </button>
                ))}
                {!samples.length && <div className="text-xs text-ink-3">No samples found on the server.</div>}
              </div>
              <div className="eyebrow mb-2 mt-5">Or upload</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FileDropzone accept=".pdf,.png,.jpg,.jpeg" label="Invoice (PDF or image)" onFileSelected={(f) => { setInvFile(f); setWo(''); }} />
                <FileDropzone accept=".pdf,.png,.jpg,.jpeg" label="Work order (optional)" onFileSelected={setWoFile} />
              </div>
            </Card>
            <Card title="2. Run the agent">
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Use AI reasoning
              </label>
              <p className="mt-1 text-xs text-ink-3">AI gives a second reading of the completion notes and re-reads unclear scans. Rules decide the outcome either way.</p>
              <div className="mt-4 text-xs text-ink-2">Selected: {invFile ? invFile.name : wo || 'nothing yet'}</div>
              {existing.length > 0 && !running ? (
                <div className="mt-3 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3 text-sm">
                  <div className="flex items-center gap-2 font-medium text-ink"><Copy className="h-4 w-4 text-accent" /> Already processed</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-2">
                    This invoice file is already on <span className="font-medium text-ink">{existing[0].id}</span>
                    <ClassBadge value={existing[0].classification} /> <StatusBadge value={existing[0].status} />
                    <span className="text-ink-3">{fmtTime(existing[0].created_at)}</span>
                  </div>
                  {existing.length > 1 && (
                    <div className="mt-1 text-xs text-ink-3">Also re-submitted on {existing.slice(1).map((e) => e.id).join(', ')}.</div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button size="sm" onClick={() => openCase(setActiveTab, existing[0].id)}><ExternalLink /> Open {existing[0].id}</Button>
                    <button type="button" onClick={run} className="text-xs text-ink-2 underline hover:text-ink">
                      Submit again as a duplicate
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-ink-3">Submitting again creates a new case that the rules hold for review as a duplicate. It is never paid twice.</p>
                </div>
              ) : (
                <Button className="mt-3" onClick={run} disabled={!canRun} loading={running && !trace}><Play /> Run agent</Button>
              )}
              {stepIdx >= 0 && (
                <ol className="mt-5 space-y-2">
                  {STEPS.map((s, i) => {
                    const done = i < stepIdx;
                    const hits = (trace || []).filter((x) => s.steps.includes(x.step));
                    const t = hits[hits.length - 1];
                    const ai = hits.some((x) => x.step === 'vision_assist');
                    return (
                      <li key={s.label} className="flex items-start gap-2 text-xs">
                        {done ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-ok" /> : i === stepIdx ? <Loader2 className="mt-0.5 h-3.5 w-3.5 animate-spin text-accent" /> : <Circle className="mt-0.5 h-3.5 w-3.5 text-ink-3" />}
                        <div>
                          <span className="font-medium text-ink">{s.label}</span>
                          {ai && <Badge variant="accent" className="ml-1.5">AI vision used</Badge>}
                          {t?.summary && <span className="ml-2 text-ink-3">{t.summary}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
