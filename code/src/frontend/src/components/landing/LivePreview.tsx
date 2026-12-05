import React from 'react';
import { Loader2 } from 'lucide-react';

export interface LandingTelemetry {
  loading: boolean;
  connected: boolean;
  aiProvider: string;
  latencyMs: number | null;
  totalCases: number;
  stpRate: number | null;
  samplesCount: number;
  confidenceThreshold: number | null;
  liveCase: any | null;
  features?: Record<string, boolean>;
}

type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

const TONE: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  neutral: 'bg-subtle text-ink-2',
};

const CLASS_TONE: Record<string, Tone> = {
  Authorised: 'ok',
  'Work not done': 'neutral',
  Dispute: 'danger',
  'Need Review': 'warn',
};

const ROUTE_LABEL: Record<string, string> = {
  straight_through: 'Paid automatically',
  human_review: 'Waiting for approval',
  exception: 'Exception queue',
};

export function Chip({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-2xs font-medium ${TONE[tone]}`}>
      {children}
    </span>
  );
}

function money(val: unknown): string {
  const n = typeof val === 'number' ? val : Number(val);
  if (val === null || val === undefined || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
}

const pct = (n: number | null | undefined) => (typeof n === 'number' ? `${Math.round(n * 100)}%` : '—');

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-2.5">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="min-w-0 truncate text-right text-sm font-medium text-ink tabular">{children}</dd>
    </div>
  );
}

export const LivePreview: React.FC<{ telemetry: LandingTelemetry }> = ({ telemetry: t }) => {
  const c = t.liveCase;
  const checks: any[] = Array.isArray(c?.checks) ? c.checks : [];
  const passed = checks.filter((x) => x?.status === 'PASS').length;
  const firstIssue = checks.find((x) => x?.status && x.status !== 'PASS');
  const f = c?.invoice?.fields || {};

  const status = t.loading ? (
    <Chip>
      <Loader2 className="h-3 w-3 animate-spin" /> Connecting
    </Chip>
  ) : t.connected ? (
    <Chip tone="ok">API connected{t.latencyMs !== null ? ` · ${t.latencyMs} ms` : ''}</Chip>
  ) : (
    <Chip tone="danger">API offline</Chip>
  );

  return (
    <section className="rounded-lg border border-line bg-surface shadow-card">
      <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-ink">{c ? 'Latest case needing attention' : 'Live system'}</h2>
          <p className="mt-0.5 text-xs text-ink-3">{c ? 'Read from this deployment' : 'Status of this deployment'}</p>
        </div>
        {status}
      </header>

      {c ? (
        <>
          <dl className="divide-y divide-line">
            <Row label="Case">{c.id}</Row>
            <Row label="Vendor">{f.vendor_name?.value || '—'}</Row>
            <Row label="Invoice">{f.invoice_number?.value || '—'}</Row>
            <Row label="Billed">{money(f.total?.value)}</Row>
            <Row label="Outcome">
              <Chip tone={CLASS_TONE[c.classification] || 'neutral'}>{c.classification || c.status}</Chip>
            </Row>
            <Row label="Route">{ROUTE_LABEL[c.decision?.route] || c.status || '—'}</Row>
            <Row label="Checks passed">
              {passed} / {checks.length}
            </Row>
            <Row label="Confidence">{pct(c.confidence)}</Row>
          </dl>
          {firstIssue && (
            <div className="border-t border-line px-5 py-3">
              <div className="eyebrow mb-1">Why it was held</div>
              <p className="line-clamp-3 text-xs leading-relaxed text-ink-2">
                {firstIssue.reason || firstIssue.detail || firstIssue.name}
              </p>
            </div>
          )}
        </>
      ) : (
        <dl className="divide-y divide-line">
          <Row label="AI provider">
            <span className="font-mono text-xs">{t.connected ? t.aiProvider : '—'}</span>
          </Row>
          <Row label="Cases processed">{t.connected ? t.totalCases : '—'}</Row>
          <Row label="Paid automatically">{t.connected ? pct(t.stpRate) : '—'}</Row>
          <Row label="Sample invoice pairs">{t.connected ? t.samplesCount : '—'}</Row>
          <Row label="Auto-pay confidence gate">{pct(t.confidenceThreshold ?? 0.85)}</Row>
          <Row label="Auto-pay amount limit">$1,000</Row>
        </dl>
      )}

      <footer className="border-t border-line bg-subtle/60 px-5 py-2.5 text-2xs text-ink-3">
        {t.connected
          ? 'Sign in to see the full evidence, check list and audit trail.'
          : t.loading
          ? 'Checking the API…'
          : 'Start the API on port 8000 to see live cases.'}
      </footer>
    </section>
  );
};
