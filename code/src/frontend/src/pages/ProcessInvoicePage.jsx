import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  Play,
  Copy,
  ExternalLink,
  FileStack,
  Search,
  Check,
  FileText,
  ScanLine,
  ClipboardList,
  Sparkles,
  ShieldCheck,
  Info,
  Loader2,
  CheckCircle2,
  Workflow,
  ListChecks,
  FileSearch,
  Lightbulb,
  Timer,
  Settings2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { invoiceApi } from '../lib/invoiceApi';
import { Card, PageHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Switch } from '../components/ui/Switch';
import { Stepper } from '../components/ui/Stepper';
import { Tooltip } from '../components/ui/Tooltip';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { ErrorBanner, CardSkeleton, Skeleton } from '../components/ui/States';
import { EASE_OUT } from '../components/ui/motion';
import { DocumentDropzone, formatBytes } from '../components/invoice/DocumentDropzone';
import { PipelineTimeline, RunningIndicator } from '../components/invoice/PipelineTimeline';
import { OutcomePanel, ResultMetrics, KeyReasons, ValidationSummary } from '../components/invoice/ProcessResult';
import { DocumentIntelligence } from '../components/invoice/DocumentIntelligence';
import { BackendRequired, useBackendReady, openCase, ClassBadge, StatusBadge, fmtTime } from '../components/invoice/shared';

const STEPS = [
  { id: 'choose', label: 'Choose documents', hint: 'Sample pair or upload' },
  { id: 'configure', label: 'Configure', hint: 'AI assistance, duplicates' },
  { id: 'process', label: 'Process', hint: 'Agent pipeline' },
  { id: 'review', label: 'Review result', hint: 'Outcome and evidence' },
];

const viewMotion = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE_OUT } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.15 } },
};

export function ProcessInvoicePage() {
  const { setActiveTab } = useApp();
  const { ready } = useBackendReady();

  // ---- existing state (unchanged behaviour) ----
  const [samples, setSamples] = useState([]);
  const [wo, setWo] = useState('');
  const [invFile, setInvFile] = useState(null);
  const [woFile, setWoFile] = useState(null);
  const [useAi, setUseAi] = useState(true);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState([]);

  // ---- new presentation state ----
  const [samplesLoading, setSamplesLoading] = useState(false);
  const [source, setSource] = useState('samples');
  const [sampleQuery, setSampleQuery] = useState('');
  const [checkingDup, setCheckingDup] = useState(false);
  const [view, setView] = useState('setup'); // setup | processing | result
  const [result, setResult] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [roundTrip, setRoundTrip] = useState(null);
  const timer = useRef(null);
  const started = useRef(0);

  useEffect(() => {
    if (!ready) return;
    setSamplesLoading(true);
    invoiceApi
      .samples()
      .then(setSamples)
      .catch((e) => setError(e.message))
      .finally(() => setSamplesLoading(false));
  }, [ready]);
  useEffect(() => () => clearInterval(timer.current), []);

  // Has this exact invoice file been processed before? Then offer the existing case instead of a new one.
  useEffect(() => {
    setExisting([]);
    if (!ready || (!wo && !invFile)) return undefined;
    let live = true;
    setCheckingDup(true);
    const ask = invFile ? invoiceApi.existingForUpload(invFile) : invoiceApi.existingForSample(wo);
    ask
      .then((r) => live && setExisting(r.cases || []))
      .catch(() => {})
      .finally(() => live && setCheckingDup(false));
    return () => {
      live = false;
    };
  }, [ready, wo, invFile]);

  const hasSelection = !!(wo || invFile);
  const running = view === 'processing';
  const canRun = hasSelection && !running;
  const subject = invFile ? invFile.name : wo ? `sample ${wo}` : '';
  const stepIndex = view === 'result' ? 3 : view === 'processing' ? 2 : hasSelection ? 1 : 0;

  // One request runs the whole pipeline; the timeline shows real stage results when it returns.
  const run = async () => {
    setError('');
    setResult(null);
    setView('processing');
    started.current = performance.now();
    setElapsed(0);
    clearInterval(timer.current);
    timer.current = setInterval(() => setElapsed(performance.now() - started.current), 100);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const res = wo && !invFile ? await invoiceApi.processSample(wo, useAi) : await invoiceApi.processUpload(invFile, woFile, useAi);
      setRoundTrip(performance.now() - started.current);
      setResult(res);
      setView('result');
    } catch (e) {
      setError(e.message);
      setView('setup');
    } finally {
      clearInterval(timer.current);
    }
  };

  const reset = () => {
    setResult(null);
    setView('setup');
    setWo('');
    setInvFile(null);
    setWoFile(null);
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectSample = (s) => {
    setWo(s.wo);
    setInvFile(null);
    setWoFile(null);
  };

  const filteredSamples = useMemo(() => {
    const q = sampleQuery.trim().toLowerCase();
    return q ? samples.filter((s) => s.wo.toLowerCase().includes(q) || (s.kind || '').includes(q)) : samples;
  }, [samples, sampleQuery]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileSearch}
        meta="Document intelligence"
        title="Process invoice"
        description="Verify an invoice against its work order, contract and policy. The agent extracts the evidence, rules decide the outcome, and nothing is paid unless every safeguard passes."
      />

      <div className="rounded-xl border border-line bg-surface px-5 py-4 shadow-card">
        <Stepper steps={STEPS} current={stepIndex} />
      </div>

      {!ready ? (
        <BackendRequired />
      ) : (
        <>
          {error && <ErrorBanner message={error} onRetry={hasSelection && view === 'setup' ? run : undefined} />}

          <AnimatePresence mode="wait" initial={false}>
            {/* ================= SETUP ================= */}
            {view === 'setup' && (
              <motion.div key="setup" {...viewMotion} className="grid gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <Card
                    title="Document workspace"
                    subtitle="Choose a sample pair from the organiser data set or upload your own documents"
                    icon={FileStack}
                    bodyClassName="p-0"
                    action={
                      <SegmentedControl
                        ariaLabel="Document source"
                        value={source}
                        onChange={setSource}
                        options={[
                          { value: 'samples', label: 'Sample pairs', count: samples.length },
                          { value: 'upload', label: 'Upload' },
                        ]}
                      />
                    }
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      {source === 'samples' ? (
                        <motion.div key="samples" {...viewMotion} className="p-5">
                          <div className="mb-4 flex flex-wrap items-center gap-3">
                            <label className="relative min-w-[12rem] flex-1 sm:max-w-xs">
                              <span className="sr-only">Search samples</span>
                              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
                              <input value={sampleQuery} onChange={(e) => setSampleQuery(e.target.value)} placeholder="Search work order, e.g. WO-105" className="field h-8 py-1 pl-8 text-xs" />
                            </label>
                            <span className="flex items-center gap-3 text-2xs text-ink-3">
                              <span className="inline-flex items-center gap-1">
                                <FileText className="h-3 w-3" aria-hidden="true" /> Text PDF
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <ScanLine className="h-3 w-3" aria-hidden="true" /> Scanned (needs OCR)
                              </span>
                            </span>
                          </div>

                          {samplesLoading ? (
                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                              {Array.from({ length: 8 }).map((_, i) => (
                                <Skeleton key={i} className="h-[72px] w-full rounded-lg" />
                              ))}
                            </div>
                          ) : filteredSamples.length ? (
                            <LayoutGroup>
                              <div className="grid max-h-[26rem] grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3 xl:grid-cols-4" role="listbox" aria-label="Sample invoice and work order pairs">
                                {filteredSamples.map((s) => (
                                  <SampleCard key={s.wo} sample={s} selected={wo === s.wo} onSelect={() => selectSample(s)} />
                                ))}
                              </div>
                            </LayoutGroup>
                          ) : (
                            <div className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-xs text-ink-3">
                              {samples.length ? 'No sample matches this search.' : 'No samples found on the server.'}
                            </div>
                          )}
                        </motion.div>
                      ) : (
                        <motion.div key="upload" {...viewMotion} className="space-y-5 p-5">
                          <DocumentDropzone
                            label="Invoice"
                            description="The vendor's invoice to verify"
                            file={invFile}
                            onSelect={(f) => {
                              setInvFile(f);
                              setWo('');
                            }}
                            onRemove={() => setInvFile(null)}
                          />
                          <DocumentDropzone
                            label="Work order"
                            optional
                            compact
                            description="Without it, the agent looks the work order up"
                            file={woFile}
                            onSelect={setWoFile}
                            onRemove={() => setWoFile(null)}
                          />
                          <p className="flex items-start gap-2 text-2xs leading-relaxed text-ink-3">
                            <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Files are checked by their signature on the server, capped at 10 MB, and stored with a SHA-256 hash so the same file is never paid twice.
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </Card>
                </div>

                <div className="space-y-6">
                  <SelectionSummary wo={wo} invFile={invFile} woFile={woFile} samples={samples} />

                  <Card title="Processing configuration" icon={Settings2}>
                    <Switch
                      checked={useAi}
                      onChange={setUseAi}
                      label="AI assistance"
                      description="A second reading of the completion notes, line matching, a text screen for manipulation, and AI vision for unclear scans."
                    />
                    <div className="mt-4 space-y-2.5 border-t border-line pt-4">
                      <InfoRow icon={ShieldCheck} title="Rules decide the outcome" tip="Classification, the payment decision and every check are deterministic rules. AI can only add evidence or raise a review.">
                        AI never approves or pays.
                      </InfoRow>
                      <InfoRow icon={Copy} title="Duplicate detection" tip="The invoice file's SHA-256 hash is compared with every live case before processing, and the rules also check invoice numbers and work-order billing.">
                        <DuplicateStatus checking={checkingDup} hasSelection={hasSelection} existing={existing} />
                      </InfoRow>
                    </div>

                    <div className="mt-5">
                      {existing.length > 0 ? (
                        <AlreadyProcessed existing={existing} onOpen={() => openCase(setActiveTab, existing[0].id)} onRunAgain={run} />
                      ) : (
                        <Button size="lg" className="w-full" onClick={run} disabled={!canRun || checkingDup}>
                          {checkingDup ? <Loader2 className="animate-spin" /> : <Play />} {hasSelection ? 'Run agent' : 'Choose a document to start'}
                        </Button>
                      )}
                    </div>
                  </Card>
                </div>
              </motion.div>
            )}

            {/* ================= PROCESSING ================= */}
            {view === 'processing' && (
              <motion.div key="processing" {...viewMotion} className="grid gap-6 lg:grid-cols-5">
                <Card title="Agent execution" subtitle="Each stage shows its real result once the server responds" icon={Workflow} className="lg:col-span-3">
                  <RunningIndicator elapsedMs={elapsed} subject={subject} />
                  <div className="mt-5">
                    <PipelineTimeline running />
                  </div>
                </Card>
                <div className="space-y-6 lg:col-span-2">
                  <SelectionSummary wo={wo} invFile={invFile} woFile={woFile} samples={samples} useAi={useAi} compact />
                  <CardSkeleton lines={5} />
                </div>
              </motion.div>
            )}

            {/* ================= RESULT ================= */}
            {view === 'result' && result && (
              <motion.div key="result" {...viewMotion} className="space-y-6">
                <OutcomePanel c={result} onOpenCase={() => openCase(setActiveTab, result.id)} onReset={reset} />
                <ResultMetrics c={result} />

                <div className="grid items-start gap-6 lg:grid-cols-5">
                  <Card title="Why this outcome" subtitle="Decision reasons and the checks that did not pass" icon={Lightbulb} className="lg:col-span-2">
                    <KeyReasons c={result} />
                  </Card>
                  <Card
                    title="Agent execution timeline"
                    subtitle="Real trace from this run. Select a stage for the individual tool calls."
                    icon={Workflow}
                    className="lg:col-span-3"
                    action={<TimingChips cost={result.cost} roundTrip={roundTrip} />}
                  >
                    <PipelineTimeline trace={result.trace || []} />
                  </Card>
                </div>

                <Card title="Validation summary" subtitle={`${(result.checks || []).filter((k) => k.status === 'PASS').length} of ${(result.checks || []).length} checks passed`} icon={ListChecks} bodyClassName="p-0">
                  <ValidationSummary checks={result.checks || []} />
                </Card>

                <Card title="Document intelligence" subtitle="Fields read from the documents, with confidence and evidence" icon={FileSearch} bodyClassName="p-0">
                  <DocumentIntelligence c={result} />
                </Card>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------
function SampleCard({ sample, selected, onSelect }) {
  const scan = (sample.kind || '').includes('scan');
  return (
    <motion.button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98 }}
      className={`relative rounded-lg border p-3 text-left transition-[border-color,box-shadow,background-color] duration-150 focus-ring ${
        selected ? 'border-accent bg-accent-soft/60 shadow-raised' : 'border-line bg-surface shadow-xs hover:border-line-strong hover:shadow-raised'
      }`}
    >
      {selected && (
        <motion.span layoutId="sample-selected" className="absolute inset-0 rounded-lg ring-2 ring-accent/50" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
      )}
      <div className="relative flex items-start justify-between gap-2">
        <span className="font-mono text-[13px] font-semibold text-ink">{sample.wo}</span>
        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${selected ? 'bg-accent text-white' : 'border border-line-strong'}`}>
          {selected && <Check className="h-3 w-3" aria-hidden="true" />}
        </span>
      </div>
      <div className="relative mt-2 flex flex-wrap items-center gap-1.5">
        {scan ? (
          <Badge variant="warn" className="normal-case">
            <ScanLine className="h-3 w-3" aria-hidden="true" /> Scanned
          </Badge>
        ) : (
          <Badge variant="neutral" className="normal-case">
            <FileText className="h-3 w-3" aria-hidden="true" /> Text PDF
          </Badge>
        )}
        {sample.has_work_order && (
          <Tooltip content="Includes the matching work order">
            <span className="inline-flex rounded text-ink-3">
              <ClipboardList className="h-3.5 w-3.5" aria-label="Has work order" />
            </span>
          </Tooltip>
        )}
      </div>
    </motion.button>
  );
}

function SelectionSummary({ wo, invFile, woFile, samples, useAi, compact = false }) {
  const sample = samples.find((s) => s.wo === wo);
  const rows = invFile
    ? [
        { icon: FileText, label: 'Invoice', value: invFile.name, sub: formatBytes(invFile.size) },
        { icon: ClipboardList, label: 'Work order', value: woFile ? woFile.name : 'Looked up by the agent', sub: woFile ? formatBytes(woFile.size) : '', muted: !woFile },
      ]
    : wo
    ? [
        { icon: FileText, label: 'Invoice', value: `${wo}_invoice.pdf`, sub: (sample?.kind || '').includes('scan') ? 'Scanned document' : 'Text PDF' },
        { icon: ClipboardList, label: 'Work order', value: sample?.has_work_order ? `${wo}.pdf` : 'Looked up by the agent', muted: !sample?.has_work_order },
      ]
    : [];

  return (
    <motion.div layout className={`rounded-lg border bg-surface shadow-card ${rows.length ? 'border-accent/25' : 'border-line'}`}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <h3 className="text-sm font-semibold tracking-tight text-ink">{compact ? 'Processing' : 'Selected documents'}</h3>
        {rows.length > 0 && (
          <Badge variant={invFile ? 'accent' : 'secondary'} className="normal-case">
            {invFile ? 'Upload' : 'Sample pair'}
          </Badge>
        )}
      </div>
      <div className="p-5">
        <AnimatePresence mode="wait" initial={false}>
          {rows.length ? (
            <motion.ul key={invFile ? invFile.name : wo} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3">
              {rows.map((r) => (
                <li key={r.label} className="flex items-start gap-3">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${r.muted ? 'bg-subtle text-ink-3' : 'bg-accent-soft text-accent'}`}>
                    <r.icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-2xs text-ink-3">{r.label}</div>
                    <div className={`truncate text-[13px] ${r.muted ? 'text-ink-3' : 'font-medium text-ink'}`} title={r.value}>
                      {r.value}
                    </div>
                    {r.sub && <div className="text-2xs text-ink-3">{r.sub}</div>}
                  </div>
                </li>
              ))}
              {typeof useAi === 'boolean' && (
                <li className="flex items-center gap-2 pt-1 text-xs text-ink-2">
                  <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" /> AI assistance {useAi ? 'on' : 'off'}
                </li>
              )}
            </motion.ul>
          ) : (
            <motion.p key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-xs text-ink-3">
              Nothing selected yet. Pick a sample pair or upload an invoice.
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

function InfoRow({ icon: Icon, title, tip, children }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-subtle text-ink-2">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
          {title}
          <Tooltip content={tip}>
            <button type="button" aria-label={`About ${title}`} className="rounded text-ink-3 hover:text-ink focus-ring">
              <Info className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
        <div className="mt-0.5 text-xs text-ink-3">{children}</div>
      </div>
    </div>
  );
}

function DuplicateStatus({ checking, hasSelection, existing }) {
  if (!hasSelection) return 'Checked automatically when you choose a document.';
  if (checking)
    return (
      <span className="inline-flex items-center gap-1.5">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Checking previous submissions…
      </span>
    );
  if (existing.length) return <span className="font-medium text-warn">Already processed on {existing[0].id}.</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-ok">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> No previous case holds this file.
    </span>
  );
}

function AlreadyProcessed({ existing, onOpen, onRunAgain }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="rounded-lg border border-warn/30 bg-warn-soft/60 px-4 py-3 text-sm">
      <div className="flex items-center gap-2 font-medium text-ink">
        <Copy className="h-4 w-4 text-warn" aria-hidden="true" /> Already processed
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-2">
        This invoice file is already on <span className="font-medium text-ink">{existing[0].id}</span>
        <ClassBadge value={existing[0].classification} /> <StatusBadge value={existing[0].status} />
        <span className="text-ink-3">{fmtTime(existing[0].created_at)}</span>
      </div>
      {existing.length > 1 && <div className="mt-1 text-xs text-ink-3">Also re-submitted on {existing.slice(1).map((e) => e.id).join(', ')}.</div>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={onOpen}>
          <ExternalLink /> Open {existing[0].id}
        </Button>
        <button type="button" onClick={onRunAgain} className="rounded text-xs text-ink-2 underline hover:text-ink focus-ring">
          Submit again as a duplicate
        </button>
      </div>
      <p className="mt-2 text-xs text-ink-3">Submitting again creates a new case that the rules hold for review as a duplicate. It is never paid twice.</p>
    </motion.div>
  );
}

function TimingChips({ cost, roundTrip }) {
  const server = typeof cost?.total_ms === 'number' ? cost.total_ms : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {server !== null && (
        <Tooltip content="Time the server spent running the pipeline">
          <span tabIndex={0} className="inline-flex items-center gap-1 rounded-full border border-line bg-subtle px-2 py-0.5 text-2xs tabular text-ink-2 focus-ring">
            <Timer className="h-3 w-3" aria-hidden="true" /> {server < 1000 ? `${Math.round(server)} ms` : `${(server / 1000).toFixed(1)} s`}
          </span>
        </Tooltip>
      )}
      {typeof cost?.llm_calls === 'number' && (
        <Tooltip content="Model calls made during this run">
          <span tabIndex={0} className="inline-flex items-center gap-1 rounded-full border border-line bg-subtle px-2 py-0.5 text-2xs tabular text-ink-2 focus-ring">
            <Sparkles className="h-3 w-3" aria-hidden="true" /> {cost.llm_calls} AI call{cost.llm_calls === 1 ? '' : 's'}
          </span>
        </Tooltip>
      )}
      {typeof roundTrip === 'number' && (
        <Tooltip content="Round trip measured in your browser">
          <span tabIndex={0} className="hidden items-center gap-1 rounded-full border border-line bg-subtle px-2 py-0.5 text-2xs tabular text-ink-2 focus-ring sm:inline-flex">
            {(roundTrip / 1000).toFixed(1)} s total
          </span>
        </Tooltip>
      )}
    </div>
  );
}
