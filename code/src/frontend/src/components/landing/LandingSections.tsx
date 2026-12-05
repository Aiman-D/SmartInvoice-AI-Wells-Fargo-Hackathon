import React from 'react';
import { motion, type Variants } from 'framer-motion';
import { Brain, FileSearch, GitCompareArrows, ShieldCheck } from 'lucide-react';

// Facts below come from README.md and EVALUATION.md. All data is synthetic.

const EASE = [0.22, 1, 0.36, 1] as const;

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE } },
};

export const stagger = (gap = 0.08, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: gap, delayChildren: delay } },
});

const FEATURES: { icon: React.ElementType; title: string; detail: string }[] = [
  {
    icon: FileSearch,
    title: 'Smart PDF & OCR extraction',
    detail: 'Text PDFs read directly, scans cleaned and OCR’d; every field keeps its confidence.',
  },
  {
    icon: GitCompareArrows,
    title: 'Work order matching',
    detail: 'Checked against the work order, supplier, contract rate card and approval tier.',
  },
  {
    icon: Brain,
    title: 'Intelligent exception detection',
    detail: '28 deterministic checks, with AI screening notes and vendor text for review.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure approval & audit trail',
    detail: 'Maker-checker approvals and a hash-chained, tamper-evident audit log.',
  },
];

export function FeatureStrip() {
  return (
    <motion.ul
      initial="hidden"
      animate="show"
      variants={stagger(0.08, 0.7)}
      className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-[#E7E2D9] ring-1 ring-[#E7E2D9] lg:grid-cols-4"
    >
      {FEATURES.map((ft) => {
        const Icon = ft.icon;
        return (
          <motion.li
            key={ft.title}
            variants={fadeUp}
            className="group relative flex gap-3 bg-white p-3.5 transition-colors duration-300 hover:bg-[#FAF8F4] sm:p-4 xl:p-5"
          >
            <span className="absolute inset-x-4 top-0 h-0.5 origin-left scale-x-0 bg-[#B3261E] transition-transform duration-500 group-hover:scale-x-100" />
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-white transition-colors duration-300 group-hover:bg-[#B3261E]">
              <Icon className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h3 className="text-[13px] font-semibold leading-snug text-[#0B1F3A]">{ft.title}</h3>
              <p className="mt-0.5 hidden text-xs leading-snug text-[#5C6680] sm:block">{ft.detail}</p>
            </div>
          </motion.li>
        );
      })}
    </motion.ul>
  );
}
