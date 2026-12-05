import React from 'react';
import { motion } from 'framer-motion';
import { Check, FileText, Loader2 } from 'lucide-react';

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
  ok: 'bg-ok-soft text-ok ring-ok/15',
  warn: 'bg-warn-soft text-warn ring-warn/15',
  danger: 'bg-danger-soft text-danger ring-danger/15',
  info: 'bg-info-soft text-info ring-info/15',
  neutral: 'bg-subtle text-ink-2 ring-ink/10',
};

const DOT: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-ink-3',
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
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-semibold ring-1 ring-inset ${TONE[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} />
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

function Meter({ value, label, color }: { value: number | null; label: string; color: string }) {
  const width = typeof value === 'number' ? Math.max(0, Math.min(1, value)) * 100 : 0;
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 text-2xs">
        <span className="truncate font-medium text-ink-3">{label}</span>
        <span className="font-semibold text-ink tabular">{typeof value === 'number' ? `${Math.round(width)}%` : '—'}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#0B1F3A]/[0.07]">
        <motion.div
          className="h-full rounded-full"
          style={{ background: color }}
          initial={{ width: 0 }}
          animate={{ width: `${width}%` }}
          transition={{ duration: 1.1, delay: 0.6, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
    </div>
  );
}

/** The four stages every processed case has been through; the last one is coloured by its outcome. */
function Pipeline({ routeTone }: { routeTone: Tone | null }) {
  const steps = ['Extract', 'Validate', 'Classify', 'Route'];
  const done = routeTone !== null;
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Processing stages">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const tone = last && routeTone ? routeTone : 'ok';
        return (
          <motion.li
            key={s}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45 + i * 0.12, duration: 0.4 }}
            className="min-w-0"
          >
            <div
              className={`h-1 rounded-full ${done ? (last ? DOT[tone] : 'bg-[#0B1F3A]') : 'bg-[#0B1F3A]/10'}`}
              aria-hidden="true"
            />
            <div className="mt-1.5 flex items-center gap-1 text-2xs font-medium text-ink-2">
              {done && <Check className="h-3 w-3 shrink-0 text-ok" />}
              <span className="truncate">{s}</span>
            </div>
          </motion.li>
        );
      })}
    </ol>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[13px] font-medium text-ink tabular">{children}</dd>
    </div>
  );
}

export const LivePreview: React.FC<{ telemetry: LandingTelemetry }> = ({ telemetry: t }) => {
  const c = t.liveCase;
  const checks: any[] = Array.isArray(c?.checks) ? c.checks : [];
  const passed = checks.filter((x) => x?.status === 'PASS').length;
  const firstIssue = checks.find((x) => x?.status && x.status !== 'PASS');
  const f = c?.invoice?.fields || {};
  const vendor = f.supplier_name?.value || f.vendor_name?.value || '—';
  const route = c?.decision?.route as string | undefined;
  const routeTone: Tone | null = c ? (route === 'straight_through' ? 'ok' : route === 'human_review' ? 'info' : 'warn') : null;

  const status = t.loading ? (
    <Chip>
      <Loader2 className="-ml-0.5 h-3 w-3 animate-spin" /> Connecting
    </Chip>
  ) : t.connected ? (
    <Chip tone="ok">Live{t.latencyMs !== null ? ` · ${t.latencyMs} ms` : ''}</Chip>
  ) : (
    <Chip tone="danger">API offline</Chip>
  );

  return (
    <section className="relative overflow-hidden rounded-2xl bg-white shadow-[0_40px_80px_-30px_rgba(3,10,25,0.7),0_0_0_1px_rgba(11,31,58,0.08)]">
      <header className="flex items-center justify-between gap-3 border-b border-[#EFEAE1] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-white">
            <FileText className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[13px] font-semibold text-ink">
              {c ? 'Latest case needing attention' : 'Live system'}
            </h2>
            <p className="truncate text-2xs text-ink-3">{c ? `${c.id} · read from this deployment` : 'Status of this deployment'}</p>
          </div>
        </div>
        {status}
      </header>

      {c ? (
        <div className="space-y-4 px-5 py-4">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="text-2xs font-medium uppercase tracking-wider text-ink-3">Vendor</div>
              <div className="mt-0.5 truncate text-sm font-semibold text-ink">{vendor}</div>
              <div className="truncate text-2xs text-ink-3">Invoice {f.invoice_number?.value || '—'}</div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-2xs font-medium uppercase tracking-wider text-ink-3">Billed</div>
              <div className="font-['Newsreader'] text-[26px] font-medium leading-tight text-[#0B1F3A] tabular">
                {money(f.total?.value)}
              </div>
            </div>
          </div>

          <Pipeline routeTone={routeTone} />

          <div className="hidden grid-cols-2 gap-4 sm:grid">
            <Meter
              label={`Checks passed · ${passed}/${checks.length}`}
              value={checks.length ? passed / checks.length : null}
              color="#0B1F3A"
            />
            <Meter label="Confidence" value={typeof c.confidence === 'number' ? c.confidence : null} color="#B3261E" />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FAF8F4] px-3.5 py-2.5 ring-1 ring-[#E7E2D9]">
            <Chip tone={CLASS_TONE[c.classification] || 'neutral'}>{c.classification || c.status}</Chip>
            <span className="truncate text-xs font-semibold text-[#0B1F3A]">{ROUTE_LABEL[route || ''] || c.status || '—'}</span>
          </div>

          {firstIssue && (
            <div className="hidden border-l-2 border-[#B3261E] pl-3 sm:block">
              <div className="text-2xs font-semibold uppercase tracking-wider text-[#9E2019]">Why it was held</div>
              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-ink-2">
                {firstIssue.reason || firstIssue.detail || firstIssue.name}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="px-5 py-3">
          <Pipeline routeTone={null} />
          <dl className="mt-2 divide-y divide-[#EFEAE1]">
            <Row label="Cases processed">{t.connected ? t.totalCases : '—'}</Row>
            <Row label="Paid automatically">{t.connected ? pct(t.stpRate) : '—'}</Row>
            <Row label="Auto-pay confidence gate">{pct(t.confidenceThreshold ?? 0.85)}</Row>
            <Row label="AI provider">
              <span className="font-mono text-xs">{t.connected ? t.aiProvider : '—'}</span>
            </Row>
          </dl>
        </div>
      )}

      <footer className="border-t border-[#EFEAE1] bg-[#FAF8F4] px-5 py-2 text-2xs text-ink-3">
        {t.connected
          ? 'Sign in to see the full evidence, check list and audit trail.'
          : t.loading
          ? 'Checking the API…'
          : 'Start the API on port 8000 to see live cases.'}
      </footer>
    </section>
  );
};
