import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { FileCheck2, Scale, UserCheck, ShieldAlert, KeyRound, EyeOff, FileSpreadsheet } from 'lucide-react';
import { api } from '../../lib/api';
import { invoiceApi } from '../../lib/invoiceApi';
import type { NavSection } from './Navbar';

interface FlipState {
  section: NavSection;
  dir: 1 | -1;
  count: number;
}

interface TrustIndicatorsProps {
  flipState: FlipState | null;
}

const PRINCIPLES = [
  {
    eyebrow: '01 · Extraction',
    title: 'Evidence-Backed AI',
    description:
      'A multi-step LangGraph pipeline reads PDF invoices, work orders, and technician shorthand notes—quoting exact evidence spans instead of guessing.',
    icon: FileCheck2,
    tag: 'LangGraph + Vision',
  },
  {
    eyebrow: '02 · Verification',
    title: 'Deterministic Rules',
    description:
      'Every quantity, unit rate, duplicate check, and policy threshold is verified by deterministic Python rules so identical inputs always produce identical holds.',
    icon: Scale,
    tag: 'Zero Silent Passes',
  },
  {
    eyebrow: '03 · Authorization',
    title: 'Human-Controlled Payouts',
    description:
      'AI explains mismatches and drafts vendor clarification questions, while Approvers and Finance Auditors retain strict authority over every payment.',
    icon: UserCheck,
    tag: 'Explainable Audit Trail',
  },
];

const SECURITY_CONTROLS = [
  {
    title: 'Prompt-Injection Guardrails',
    detail: 'Detects and neutralizes adversarial instructions hidden in vendor notes or PDFs.',
    icon: ShieldAlert,
  },
  {
    title: 'PII Redaction Shield',
    detail: 'Masks sensitive account, email, and tax identifiers before external model calls.',
    icon: EyeOff,
  },
  {
    title: 'Role-Based Access Control',
    detail: 'Separates AP Processors, Approvers, and Auditors with backend-enforced JWT roles.',
    icon: KeyRound,
  },
  {
    title: 'Single-Use Vendor Links',
    detail: 'Clarification replies are information-only and never auto-release held payments.',
    icon: FileSpreadsheet,
  },
];

export const TrustIndicators: React.FC<TrustIndicatorsProps> = ({ flipState }) => {
  const prefersReducedMotion = useReducedMotion();
  const [liveBadge, setLiveBadge] = useState<string>('Checking live API status...');
  const [connected, setConnected] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      try {
        const [health, dashboard] = await Promise.all([
          api.health(),
          invoiceApi.dashboard().catch(() => null),
        ]);
        if (!active) return;
        setConnected(true);
        const total = typeof dashboard?.total === 'number' ? dashboard.total : 0;
        const guardrailsOn = health?.features?.guardrails !== false;
        const rbacOn = health?.features?.rbac !== false;
        const controls = [guardrailsOn && 'Guardrails', rbacOn && 'RBAC'].filter(Boolean).join(' + ');
        if (total > 0 && typeof dashboard?.stp_rate === 'number') {
          setLiveBadge(`${controls} active · ${total} live cases (${Math.round(dashboard.stp_rate * 100)}% STP)`);
        } else {
          setLiveBadge(`${controls} active · ${health?.ai_provider || 'API'} (${health?.latencyMs ?? 0}ms)`);
        }
      } catch {
        if (!active) return;
        setConnected(false);
        setLiveBadge('Backend offline · Start API on :8000');
      }
    };
    loadStatus();
    return () => {
      active = false;
    };
  }, []);

  const capKey = flipState?.section === 'capabilities' ? `cap-${flipState.count}` : 'cap-static';
  const secKey = flipState?.section === 'security' ? `sec-${flipState.count}` : 'sec-static';
  const dir = flipState?.dir ?? 1;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-16 px-5 pb-20 pt-4 sm:px-8">
      {/* Capabilities / Three Product Principles */}
      <section id="capabilities" style={{ perspective: 1400 }} className="scroll-mt-24">
        <motion.div
          key={capKey}
          initial={
            !prefersReducedMotion && flipState?.section === 'capabilities'
              ? {
                  opacity: 0.78,
                  rotateY: dir * 5,
                  x: dir * 12,
                  transformPerspective: 1400,
                }
              : false
          }
          animate={{ opacity: 1, rotateY: 0, x: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                Core Architecture
              </p>
              <h2 className="font-editorial mt-2 text-3xl font-normal tracking-tight text-slate-950 sm:text-4xl">
                Built for defensible accounts payable.
              </h2>
            </div>
            <p className="max-w-md text-xs leading-relaxed text-slate-600">
              AI assists with reading messy work-order notes; deterministic policy logic governs every hold, dispute, and payout.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {PRINCIPLES.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="glass-light flex flex-col justify-between rounded-3xl border border-white/90 p-6 ring-1 ring-slate-900/[0.06]"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                        {item.eyebrow}
                      </span>
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900/[0.05] text-slate-800">
                        <Icon className="h-4 w-4" />
                      </span>
                    </div>
                    <h3 className="mt-4 text-base font-semibold tracking-tight text-slate-950">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
                      {item.description}
                    </p>
                  </div>

                  <div className="mt-5 border-t border-slate-900/[0.06] pt-3">
                    <span className="inline-block rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-800 ring-1 ring-sky-700/15">
                      {item.tag}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>
      </section>

      {/* Security & Compliance Assurance */}
      <section id="security" style={{ perspective: 1400 }} className="scroll-mt-24">
        <motion.div
          key={secKey}
          initial={
            !prefersReducedMotion && flipState?.section === 'security'
              ? {
                  opacity: 0.78,
                  rotateY: dir * 5,
                  x: dir * 12,
                  transformPerspective: 1400,
                }
              : false
          }
          animate={{ opacity: 1, rotateY: 0, x: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="glass-light rounded-3xl border border-white/90 p-6 ring-1 ring-slate-900/[0.06] sm:p-8"
        >
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                Security &amp; Governance
              </p>
              <h2 className="font-editorial mt-2 text-2xl font-normal tracking-tight text-slate-950 sm:text-3xl">
                Controls engineered against fraud and prompt attacks.
              </h2>
            </div>
            <span
              className={`inline-flex w-fit items-center rounded-full px-3 py-1 text-[11px] font-medium ring-1 ${
                connected
                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-700/15'
                  : 'bg-slate-100 text-slate-600 ring-slate-900/10'
              }`}
            >
              {liveBadge}
            </span>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SECURITY_CONTROLS.map((ctrl) => {
              const Icon = ctrl.icon;
              return (
                <div
                  key={ctrl.title}
                  className="rounded-2xl border border-slate-900/[0.07] bg-white/75 p-4"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 text-xs font-semibold text-slate-950">{ctrl.title}</h3>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-slate-600">{ctrl.detail}</p>
                </div>
              );
            })}
          </div>
        </motion.div>
      </section>
    </div>
  );
};
