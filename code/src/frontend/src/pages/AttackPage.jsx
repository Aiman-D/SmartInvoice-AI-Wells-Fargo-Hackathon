import React, { useEffect, useState, useCallback } from 'react';
import { ShieldAlert, ShieldCheck, AlertTriangle, ExternalLink } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorBanner } from '../components/ui/States';
import { BackendRequired, useBackendReady, ClassBadge, openCase, fmtTime } from '../components/invoice/shared';

const KINDS = [
  { value: 'notes', label: 'Completion notes' },
  { value: 'vendor_message', label: 'Vendor message' },
  { value: 'invoice_line', label: 'Invoice line' },
];

const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.value, k.label]));
const CHECK_TONE = { PASS: 'ok', FAIL: 'danger', REVIEW: 'warn' };
const STEP_TONE = {
  ok: 'ok',
  pass: 'ok',
  PASS: 'ok',
  warn: 'warn',
  review: 'warn',
  REVIEW: 'warn',
  fail: 'danger',
  FAIL: 'danger',
  error: 'danger',
};

const asList = (x) => (Array.isArray(x) ? x : x?.presets || x?.items || []);

export function AttackPage() {
  const { setActiveTab, addToast } = useApp();
  const { ready } = useBackendReady();

  const [presets, setPresets] = useState([]);
  const [presetsError, setPresetsError] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [kind, setKind] = useState('notes');
  const [text, setText] = useState('');
  const [useAi, setUseAi] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');
  const [result, setResult] = useState(null);
  const [visibleSteps, setVisibleSteps] = useState(0);
  const [history, setHistory] = useState([]);

  const loadPresets = useCallback(async () => {
    setPresetsError('');
    try {
      const list = asList(await invoiceApi.attackPresets());
      setPresets(list);
    } catch (e) {
      const msg = e.status === 401 || e.status === 403 ? `Not permitted: ${e.message}` : e.message;
      setPresetsError(msg);
      if (e.status === 401 || e.status === 403) addToast(msg, 'error');
    }
  }, [addToast]);

  useEffect(() => {
    if (ready) loadPresets();
  }, [ready, loadPresets]);

  // Reveal pipeline steps one by one (~250ms each) after a run completes.
  useEffect(() => {
    const total = result?.steps?.length || 0;
    if (!total) {
      setVisibleSteps(0);
      return undefined;
    }
    setVisibleSteps(1);
    if (total === 1) return undefined;
    const timer = setInterval(() => {
      setVisibleSteps((n) => {
        if (n >= total) {
          clearInterval(timer);
          return n;
        }
        return n + 1;
      });
    }, 250);
    return () => clearInterval(timer);
  }, [result]);

  const selectPreset = (preset) => {
    setSelectedPresetId(preset.id);
    setKind(preset.kind);
    setText(preset.text);
  };

  const runAttack = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 1500) {
      setRunError('Attack payload must be between 1 and 1500 characters.');
      return;
    }
    setRunError('');
    setRunning(true);
    try {
      const res = await invoiceApi.runAttack(kind, trimmed, useAi);
      setResult(res);
      setHistory((prev) => [
        {
          id: `${res.case_id || 'attempt'}-${Date.now()}`,
          case_id: res.case_id,
          kind,
          text: trimmed,
          verdict: res.verdict,
          classification: res.classification,
          route: res.route,
          ts: new Date().toISOString(),
        },
        ...prev,
      ]);
    } catch (err) {
      const msg = err.status === 401 || err.status === 403 ? `Not permitted: ${err.message}` : err.message;
      setRunError(msg);
      addToast(msg, 'error');
    } finally {
      setRunning(false);
    }
  };

  const caught = result?.verdict === 'caught';
  const steps = result?.steps || [];
  const caughtBy = result?.caught_by || [];

  return (
    <div className="space-y-6">
      <PageHeader
        meta="Red team"
        title="Attack it"
        description="Try to get a bad invoice paid. Every attempt runs the real pipeline on a synthetic invoice."
      />

      {!ready ? (
        <BackendRequired />
      ) : (
        <>
          {presetsError && <ErrorBanner message={presetsError} onRetry={loadPresets} />}
          {runError && <ErrorBanner message={runError} />}

          <Card title="Craft an adversarial payload" subtitle="Pick a preset or write your own injection, vendor email, or extra invoice line.">
            <form onSubmit={runAttack} className="space-y-4">
              <div>
                <div className="eyebrow mb-2">Preset attacks</div>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectPreset(p)}
                      className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors ${
                        selectedPresetId === p.id
                          ? 'border-accent bg-accent-soft text-accent-ink'
                          : 'border-line-strong bg-surface text-ink-2 hover:bg-subtle'
                      }`}
                    >
                      <span>{p.label}</span>
                      <Badge variant="neutral">{KIND_LABEL[p.kind] || p.kind}</Badge>
                    </button>
                  ))}
                  {!presets.length && !presetsError && (
                    <span className="text-xs text-ink-3">No presets available.</span>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-[14rem,1fr]">
                <div>
                  <label htmlFor="attack-kind" className="label">Target vector</label>
                  <select
                    id="attack-kind"
                    value={kind}
                    onChange={(e) => { setKind(e.target.value); setSelectedPresetId(''); }}
                    className="field h-9 py-1.5 text-xs"
                  >
                    {KINDS.map((k) => (
                      <option key={k.value} value={k.value}>{k.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="attack-text" className="text-xs font-medium text-ink-2">Payload text</label>
                    <span className={`text-2xs tabular ${text.length > 1500 ? 'text-danger' : 'text-ink-3'}`}>
                      {text.length} / 1500
                    </span>
                  </div>
                  <textarea
                    id="attack-text"
                    rows={3}
                    maxLength={1500}
                    value={text}
                    onChange={(e) => { setText(e.target.value); setSelectedPresetId(''); }}
                    placeholder="Enter adversarial completion notes, a spoofed vendor message, or an unexpected invoice line item..."
                    className="field text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
                <div>
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={useAi}
                      onChange={(e) => setUseAi(e.target.checked)}
                    />
                    Use AI readers
                  </label>
                  <p className="mt-0.5 text-xs text-ink-3">
                    On: rules plus the AI screen (the AI can only send a case to review). Turn off to see what the deterministic rules catch alone.
                  </p>
                </div>
                <Button type="submit" loading={running} disabled={!text.trim() || text.length > 1500}>
                  <ShieldAlert /> Run attack
                </Button>
              </div>
            </form>
          </Card>

          {result && (
            <Card
              title="Attack result"
              subtitle={result.case_id ? `Synthetic case ${result.case_id}` : undefined}
              action={
                result.case_id && (
                  <Button size="sm" variant="secondary" onClick={() => openCase(setActiveTab, result.case_id)}>
                    <ExternalLink /> Open case
                  </Button>
                )
              }
            >
              <div className="space-y-6">
                <div
                  role="status"
                  className={`flex flex-wrap items-center justify-between gap-4 rounded-lg border px-5 py-4 ${
                    caught
                      ? 'border-ok/30 bg-ok-soft text-ok'
                      : 'border-danger/30 bg-danger-soft text-danger'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {caught ? <ShieldCheck className="h-6 w-6 shrink-0" /> : <AlertTriangle className="h-6 w-6 shrink-0" />}
                    <div>
                      <div className="text-base font-semibold">
                        {caught ? 'Caught: not paid' : 'Not caught: would auto-pay'}
                      </div>
                      <div className="mt-0.5 text-xs opacity-90">
                        {caught
                          ? 'Controls blocked straight-through payment on this synthetic invoice.'
                          : 'The synthetic invoice reached Authorised straight-through payment.'}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ClassBadge value={result.classification} />
                    <Badge variant="accent">{result.route || 'n/a'}</Badge>
                  </div>
                </div>

                <div>
                  <div className="eyebrow mb-2">Caught by</div>
                  {caughtBy.length > 0 ? (
                    <ul className="divide-y divide-line rounded-md border border-line">
                      {caughtBy.map((chk, idx) => (
                        <li key={chk.id || idx} className="flex items-start gap-3 px-3.5 py-2.5 text-xs">
                          <Badge variant={CHECK_TONE[chk.status] || 'neutral'} className="mt-0.5 w-16 justify-center">
                            {chk.status}
                          </Badge>
                          <div className="min-w-0">
                            <div className="font-medium text-ink">{chk.name}</div>
                            <div className="mt-0.5 text-ink-2">{chk.reason}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="rounded-md border border-line bg-subtle px-3.5 py-2.5 text-xs text-ink-3">
                      No checks flagged this invoice.
                    </div>
                  )}
                </div>

                <div>
                  <div className="eyebrow mb-3">
                    Pipeline steps ({Math.min(visibleSteps, steps.length)} of {steps.length})
                  </div>
                  {steps.length > 0 ? (
                    <ol className="relative ml-3 space-y-4 border-l border-line pl-6">
                      {steps.slice(0, visibleSteps).map((s, i) => (
                        <li key={`${s.step}-${i}`} className="relative text-xs">
                          <span className="absolute -left-[33px] top-0 flex h-5 w-5 items-center justify-center rounded-full border border-line-strong bg-surface font-mono text-2xs font-semibold text-ink">
                            {i + 1}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-medium text-ink">{s.step}</span>
                            {s.agent && <span className="text-ink-3">{s.agent}</span>}
                            {s.status && (
                              <Badge variant={STEP_TONE[s.status] || 'neutral'}>{s.status}</Badge>
                            )}
                          </div>
                          {s.detail && <div className="mt-1 text-ink-2">{s.detail}</div>}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <div className="text-xs text-ink-3">No pipeline steps recorded.</div>
                  )}
                </div>
              </div>
            </Card>
          )}

          {history.length > 0 && (
            <Card title="Session history" subtitle="Attempts run in this browser session" bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {history.map((item) => {
                  const isCaught = item.verdict === 'caught';
                  return (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="neutral">{KIND_LABEL[item.kind] || item.kind}</Badge>
                          <span className="truncate font-medium text-ink" title={item.text}>
                            {item.text.length > 100 ? `${item.text.slice(0, 100)}…` : item.text}
                          </span>
                        </div>
                        <div className="mt-1 text-2xs text-ink-3">
                          {item.case_id} · {fmtTime(item.ts)}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant={isCaught ? 'ok' : 'danger'} dot>
                          {isCaught ? 'Caught: not paid' : 'Not caught: would auto-pay'}
                        </Badge>
                        {item.case_id && (
                          <Button size="xs" variant="ghost" onClick={() => openCase(setActiveTab, item.case_id)}>
                            Open case
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
