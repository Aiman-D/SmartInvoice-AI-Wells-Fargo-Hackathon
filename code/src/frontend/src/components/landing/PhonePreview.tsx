import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, AlertTriangle, FileSearch, Lock, ShieldCheck, Loader2 } from 'lucide-react';
import { api } from '../../lib/api';
import { invoiceApi } from '../../lib/invoiceApi';

interface PhonePreviewProps {
  activeStageIndex?: number;
}

interface LiveTelemetry {
  loading: boolean;
  connected: boolean;
  aiProvider: string;
  latencyMs: number | null;
  totalCases: number;
  samplesCount: number;
  confidenceThreshold: number | null;
  liveCase: any | null;
}

function formatMoney(val: unknown): string {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
}

export const PhonePreview: React.FC<PhonePreviewProps> = ({ activeStageIndex }) => {
  const prefersReducedMotion = useReducedMotion();
  const [selectedStage, setSelectedStage] = useState<number>(activeStageIndex ?? 0);
  const [telemetry, setTelemetry] = useState<LiveTelemetry>({
    loading: true,
    connected: false,
    aiProvider: 'unknown',
    latencyMs: null,
    totalCases: 0,
    samplesCount: 0,
    confidenceThreshold: null,
    liveCase: null,
  });

  useEffect(() => {
    if (typeof activeStageIndex === 'number') {
      setSelectedStage(activeStageIndex);
    }
  }, [activeStageIndex]);

  useEffect(() => {
    let active = true;
    const loadTelemetry = async () => {
      try {
        const [health, dashboard, cases, samples, arch] = await Promise.all([
          api.health(),
          invoiceApi.dashboard().catch(() => null),
          invoiceApi.cases().catch(() => []),
          invoiceApi.samples().catch(() => []),
          invoiceApi.opsArchitecture().catch(() => null),
        ]);
        if (!active) return;

        const caseList = Array.isArray(cases) ? cases : [];
        const featured =
          caseList.find((c) => c.status === 'exception' || c.status === 'pending_approval') ||
          caseList[0] ||
          null;

        setTelemetry({
          loading: false,
          connected: true,
          aiProvider: health?.ai_provider || 'unknown',
          latencyMs: typeof health?.latencyMs === 'number' ? health.latencyMs : null,
          totalCases: typeof dashboard?.total === 'number' ? dashboard.total : caseList.length,
          samplesCount: Array.isArray(samples) ? samples.length : 0,
          confidenceThreshold:
            typeof arch?.settings?.confidence_threshold === 'number'
              ? arch.settings.confidence_threshold
              : null,
          liveCase: featured,
        });
      } catch {
        if (!active) return;
        setTelemetry((prev) => ({
          ...prev,
          loading: false,
          connected: false,
        }));
      }
    };

    loadTelemetry();
    return () => {
      active = false;
    };
  }, []);

  const c = telemetry.liveCase;
  const checks = Array.isArray(c?.checks) ? c.checks : [];
  const passedChecks = checks.filter((x: any) => x?.status === 'PASS').length;
  const failedChecks = checks.filter((x: any) => x?.status !== 'PASS');
  const traceSteps = Array.isArray(c?.trace) ? c.trace : [];

  const caseLabel = c
    ? c.work_order?.fields?.wo_number?.value ||
      c.invoice?.fields?.wo_reference?.value ||
      c.id
    : telemetry.loading
    ? 'Connecting...'
    : telemetry.connected
    ? 'Live Pipeline'
    : 'API Offline';

  const caseTitle = c
    ? c.invoice?.fields?.vendor_name?.value ||
      c.work_order?.fields?.vendor_name?.value ||
      c.invoice?.fields?.invoice_number?.value ||
      c.id
    : telemetry.loading
    ? 'Loading backend telemetry'
    : telemetry.connected
    ? `${telemetry.totalCases} cases in queue`
    : 'Backend unreachable';

  const statusPill = c
    ? c.classification || c.status
    : telemetry.loading
    ? 'Syncing'
    : telemetry.connected
    ? 'Ready'
    : 'Offline';

  const isHeld =
    c && (c.status === 'exception' || c.status === 'pending_approval' || c.classification !== 'Authorised');

  const shaPrefix = c?.file_sha256?.invoice
    ? `sha256:${String(c.file_sha256.invoice).slice(0, 8)}…`
    : telemetry.latencyMs !== null
    ? `${telemetry.latencyMs}ms API`
    : 'live';

  const stages = c
    ? [
        {
          id: 0,
          label: 'Extract & Cite',
          badge: `${traceSteps.length} trace steps`,
          summary:
            c.rationale ||
            c.notes_analysis?.summary ||
            `Extracted invoice ${c.invoice?.fields?.invoice_number?.value || c.id} with source citations.`,
          status: `${Math.round((c.confidence || 0) * 100)}% confidence`,
          icon: FileSearch,
        },
        {
          id: 1,
          label: 'Deterministic Rules',
          badge: `${passedChecks}/${checks.length} passed`,
          summary:
            failedChecks.length > 0
              ? failedChecks[0].detail || failedChecks[0].name || `${failedChecks.length} check(s) flagged.`
              : `All ${checks.length} deterministic validation checks passed.`,
          status: c.classification || c.status,
          icon: AlertTriangle,
        },
        {
          id: 2,
          label: 'Human Control',
          badge: c.decision?.route || 'Gated',
          summary:
            (c.decision?.reasons && c.decision.reasons[0]) ||
            (c.vendor_reply?.status
              ? `Vendor reply status: ${c.vendor_reply.status}.`
              : `Routed as ${c.decision?.route || c.status} with audit logging.`),
          status: `Status: ${c.status}`,
          icon: ShieldCheck,
        },
      ]
    : [
        {
          id: 0,
          label: 'Extract & Cite',
          badge: telemetry.connected ? `${telemetry.samplesCount} samples ready` : 'Offline',
          summary: telemetry.connected
            ? `LangGraph extraction pipeline ready with ${telemetry.samplesCount} sample invoice/work-order pairs on the backend.`
            : 'Start the FastAPI backend on port 8000 to stream live invoice extraction telemetry.',
          status: telemetry.connected ? `Provider: ${telemetry.aiProvider}` : 'Waiting for API',
          icon: FileSearch,
        },
        {
          id: 1,
          label: 'Deterministic Rules',
          badge:
            telemetry.confidenceThreshold !== null
              ? `Gate ${Math.round(telemetry.confidenceThreshold * 100)}%`
              : 'Policy Rules',
          summary: telemetry.connected
            ? 'Every uploaded or sample invoice runs through deterministic quantity, rate, duplicate, and guardrail checks.'
            : 'Deterministic rule checks run on the FastAPI backend.',
          status: telemetry.connected ? `${telemetry.totalCases} cases processed` : 'Disconnected',
          icon: AlertTriangle,
        },
        {
          id: 2,
          label: 'Human Control',
          badge: 'RBAC Gate',
          summary:
            'Sign in to upload invoices, run batch validation, or review held exceptions in the workspace.',
          status: telemetry.connected ? 'Audit log active' : 'Offline',
          icon: ShieldCheck,
        },
      ];

  const currentStage = stages[selectedStage] ?? stages[0];

  return (
    <motion.div
      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
      className="glass-light relative mx-auto w-full max-w-[380px] rounded-[34px] border border-white/90 p-5 ring-1 ring-slate-900/[0.08]"
    >
      {/* Subtle device speaker notch */}
      <div className="mx-auto mb-4 h-1.5 w-14 rounded-full bg-slate-900/10" />

      {/* Live Case / Telemetry Header */}
      <div className="rounded-2xl border border-slate-900/[0.08] bg-white/85 p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              {caseLabel}
            </p>
            <h2 className="mt-0.5 truncate text-sm font-semibold text-slate-950">{caseTitle}</h2>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ${
              !telemetry.connected && !telemetry.loading
                ? 'bg-rose-50 text-rose-700 ring-rose-600/20'
                : isHeld
                ? 'bg-amber-50 text-amber-800 ring-amber-600/20'
                : 'bg-emerald-50 text-emerald-800 ring-emerald-600/20'
            }`}
          >
            {telemetry.loading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : isHeld ? (
              <AlertTriangle className="h-3 w-3" />
            ) : (
              <CheckCircle2 className="h-3 w-3" />
            )}
            {statusPill}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-900/[0.06] pt-3 text-left">
          {c ? (
            <>
              <div>
                <span className="block text-[10px] text-slate-400">Billed</span>
                <span className="font-mono text-xs font-semibold text-slate-900">
                  {formatMoney(c.invoice?.fields?.total?.value)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-400">Confidence</span>
                <span className="font-mono text-xs font-semibold text-slate-900">
                  {Math.round((c.confidence || 0) * 100)}%
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-400">Checks</span>
                <span className="font-mono text-xs font-semibold text-sky-700">
                  {passedChecks}/{checks.length}
                </span>
              </div>
            </>
          ) : (
            <>
              <div>
                <span className="block text-[10px] text-slate-400">Cases</span>
                <span className="font-mono text-xs font-semibold text-slate-900">
                  {telemetry.connected ? telemetry.totalCases : '—'}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-400">Samples</span>
                <span className="font-mono text-xs font-semibold text-slate-900">
                  {telemetry.connected ? telemetry.samplesCount : '—'}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-400">AI</span>
                <span className="font-mono text-xs font-semibold text-sky-700 truncate block">
                  {telemetry.connected ? telemetry.aiProvider : 'offline'}
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Interactive 3-Stage Pipeline */}
      <div className="mt-3.5 space-y-2">
        {stages.map((stage) => {
          const Icon = stage.icon;
          const isActive = stage.id === selectedStage;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => setSelectedStage(stage.id)}
              className={`w-full rounded-2xl border p-3 text-left transition-all ${
                isActive
                  ? 'border-sky-600/30 bg-white shadow-[0_8px_20px_-12px_rgba(14,116,144,0.35)]'
                  : 'border-slate-900/[0.06] bg-white/55 hover:bg-white/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-lg ${
                      isActive ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold text-slate-900">
                    {stage.id + 1}. {stage.label}
                  </span>
                </div>
                <span className="text-[10px] font-medium text-slate-500">{stage.badge}</span>
              </div>

              {isActive && (
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="mt-2.5 border-t border-slate-900/[0.06] pt-2"
                >
                  <p className="line-clamp-3 text-[11px] leading-relaxed text-slate-600">
                    {stage.summary}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[10px] font-medium">
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />
                      {stage.status}
                    </span>
                    <span className="font-mono text-slate-400">{shaPrefix}</span>
                  </div>
                </motion.div>
              )}
            </button>
          );
        })}
      </div>

      {/* Bottom Live Status Bar */}
      <div className="mt-3.5 flex items-center justify-between rounded-2xl border border-slate-900/[0.07] bg-slate-900 px-3.5 py-2.5 text-[11px] text-white">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Lock className="h-3 w-3 text-sky-300" />
          {currentStage.label}
        </span>
        <span className="font-mono text-[10px] text-slate-300">
          {telemetry.connected ? `${telemetry.aiProvider} · live` : 'offline'}
        </span>
      </div>
    </motion.div>
  );
};
