import React from 'react';
import { motion } from 'framer-motion';
import { Bot, ArrowUpRight, ShieldAlert, Lock } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';
import { fmtMoney, fmtTime } from '../invoice/shared';

// Compact navy intelligence panel — the page's one dark accent. It summarises the review agent's
// last real investigation (case.investigation); the full run, tools and vendor draft live in the inspector.
export function ReviewAgentBrief({ c, canRun, currency = 'USD', onOpen }) {
  const r = c.investigation;
  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE_OUT }}
      aria-label="Review agent"
      className="relative overflow-hidden rounded-xl bg-navy-gradient p-4 text-navy-100 shadow-raised ring-1 ring-navy-800"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: 'radial-gradient(70% 120% at 100% 0%, rgba(14,124,123,0.28) 0%, transparent 60%)',
        }}
        aria-hidden="true"
      />
      <div className="relative">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.08] ring-1 ring-white/10">
            <Bot className="h-4 w-4 text-[#5FD4CF]" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Review agent</div>
            <div className="flex items-center gap-1 text-2xs text-navy-300">
              <Lock className="h-3 w-3" aria-hidden="true" /> Read-only tools · cannot approve or pay
            </div>
          </div>
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-white/[0.08] px-2.5 text-2xs font-medium text-white ring-1 ring-white/10 transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            {r ? 'Open findings' : canRun ? 'Open review agent' : 'Details'} <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        {r ? (
          <div className="mt-3.5 border-t border-white/10 pt-3">
            <div className="text-2xs font-semibold uppercase tracking-[0.12em] text-navy-300">Recommendation</div>
            <div className="mt-0.5 text-base font-semibold leading-snug text-white">{r.recommendation_label}</div>
            {r.supported_amount !== null && r.supported_amount !== undefined && (
              <div className="mt-1 text-xs text-navy-200">
                Evidence supports <span className="font-semibold text-white">{fmtMoney(Number(r.supported_amount), currency)}</span>
                {r.billed !== null && r.billed !== undefined && <> of {fmtMoney(Number(r.billed), currency)} billed</>}
              </div>
            )}
            {r.summary && <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-navy-200">{r.summary}</p>}
            {r.guardrail && (
              <p className="mt-2 flex gap-1.5 text-2xs text-[#FFC266]">
                <ShieldAlert className="mt-px h-3 w-3 shrink-0" aria-hidden="true" /> {r.guardrail}
              </p>
            )}
            <div className="mt-2.5 text-2xs text-navy-300">
              {r.steps?.length ?? 0} tool steps
              {r.planner ? ` · ${r.planner}` : ''}
              {r.ts ? ` · ${fmtTime(r.ts)}` : ''}
            </div>
          </div>
        ) : (
          <p className="mt-3 border-t border-white/10 pt-3 text-xs leading-relaxed text-navy-200">
            Not run on this case yet.{' '}
            {canRun ? 'It investigates with read-only tools, cites policy and recommends an action. You still decide.' : 'An approver or admin can run it.'}
          </p>
        )}
      </div>
    </motion.section>
  );
}
