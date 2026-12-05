import { Chip, type LandingTelemetry } from './LivePreview';

// Facts below come from README.md and EVALUATION.md. All data is synthetic.

const RESULTS = [
  { value: '20 / 20', label: 'Organiser samples', note: 'Classified as expected, 0 wrongly authorised' },
  { value: '0', label: 'Unsafe auto-payments', note: 'On the samples and 400 hard synthetic invoices' },
  { value: '97.5%', label: 'Hard-case accuracy', note: '400 synthetic invoices, 80 noisy scans, AI on' },
  { value: '48 / 50', label: 'Unseen attacks caught', note: '0 of 50 harmless sentences flagged' },
  { value: '1,405', label: 'Invoices per minute', note: '1,000-invoice run, p95 200 ms' },
  { value: '$0.0005', label: 'Model cost per invoice', note: 'Against about $3.33 by hand' },
];

const STEPS = [
  {
    step: 'Read',
    detail:
      'Text PDFs are read directly; scans are straightened, cleaned and run through OCR. Every field keeps its value, a confidence score and its box on the page. An AI vision reader re-reads unclear scans, and its values are used only if they pass the cross-checks.',
  },
  {
    step: 'Understand the notes',
    detail:
      'Counts the boxes and locks serviced, replaced or only inspected, from technician shorthand ("SDB", "sd x4", box ranges), number words, hedges and contradictions.',
  },
  {
    step: 'Look up',
    detail: 'Work order, supplier, contract rate card, approval tier, GL codes and payment history.',
  },
  {
    step: 'Check',
    detail:
      '28 deterministic checks: quantities, contract rates, totals against the estimate, tax, supplier, dates, duplicates, file hash, bank-detail changes and instructions hidden in vendor text.',
  },
  {
    step: 'Classify',
    detail: 'One of four outcomes, with the reason written in real numbers.',
  },
  {
    step: 'Decide',
    detail:
      'Pays automatically only when the invoice is Authorised, every check passes, confidence is at least 85% and the amount is $1,000 or less. The SAP payment request carries a pay-once key.',
  },
  {
    step: 'Escalate',
    detail:
      'Anything else gets an exception email and joins the queue. A review agent recommends an action, the supported amount and a vendor message; the vendor can reply through a single-use link. An approver makes the call.',
  },
  {
    step: 'Record',
    detail: 'Every step is written to a hash-chained audit log that can be verified in one click.',
  },
];

const OUTCOMES: { name: string; tone: 'ok' | 'neutral' | 'danger' | 'warn'; when: string; then: string }[] = [
  {
    name: 'Authorised',
    tone: 'ok',
    when: 'Requested, completed and billed work match, and supplier, rates, line maths and the estimate agree.',
    then: 'SAP payment request. Over $1,000, or below the confidence gate, it waits for the approver of that tier.',
  },
  {
    name: 'Work not done',
    tone: 'neutral',
    when: 'No completed count, a quantity of zero, or notes saying no work was performed.',
    then: 'No payment. Exception email to the responsible contact and the case is queued.',
  },
  {
    name: 'Dispute',
    tone: 'danger',
    when: 'Requested and completed work do not align: fewer units, different services, overbilling or off-contract rates.',
    then: 'No payment. The mismatch is explained with numbers and the review agent works out the supported amount.',
  },
  {
    name: 'Need Review',
    tone: 'warn',
    when: 'Evidence is insufficient or untrustworthy: ambiguous or contradictory notes, low-confidence scans, duplicates, pressure text.',
    then: 'Routed to a person with the open checks listed.',
  },
];

const AI_JOBS = [
  ['Vision reader', 'Re-reads unclear scans; values must pass format, master-data and line-maths checks.'],
  ['Notes reader', 'A second reading of the completion notes; a disagreement sends the case to a person.'],
  ['Line matcher', 'Maps reworded lines to contract service codes, applied only at 85% confidence or above.'],
  ['Social-engineering screen', 'Reads vendor text the rules let through; it can only send a case to review.'],
  ['Review agent', 'Investigates exceptions with read-only tools and drafts the vendor message.'],
];

const CONTROLS: { title: string; detail: string; featureKey?: string }[] = [
  { title: 'Maker-checker', detail: 'The person who prepared a case cannot approve it.' },
  {
    title: 'Role-based access',
    detail: 'AP processor, approver and auditor / admin roles, enforced on the server for the UI, Ask AI and the MCP server.',
    featureKey: 'rbac',
  },
  {
    title: 'Social-engineering screen',
    detail: 'Rules look for the tactic, such as claimed approval or pay-now pressure, so reworded tricks still match.',
    featureKey: 'guardrails',
  },
  { title: 'PII redaction', detail: 'Account numbers, emails and tax IDs are masked before any model call.', featureKey: 'guardrails' },
  { title: 'Bank-detail changes', detail: 'A changed remittance account blocks automatic payment.' },
  { title: 'Pay once', detail: 'An idempotency key per invoice; a repeated SAP request returns DUPLICATE_IGNORED.' },
  { title: 'Tamper-evident audit', detail: "Each audit row includes the previous row's hash, so any edit breaks the chain." },
  { title: 'Single-use vendor links', detail: 'Stored only as a hash, valid 7 days. A vendor reply never releases payment.' },
  { title: 'Limits', detail: 'Per-client rate limits, 10 MB uploads, and file types checked by their signature.' },
];

function SectionHeader({ id, meta, title, description }: { id: string; meta: string; title: string; description: string }) {
  return (
    <div className="mb-5 max-w-3xl">
      <div className="eyebrow mb-1">{meta}</div>
      <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight text-ink">
        {title}
      </h2>
      <p className="mt-1 text-sm text-ink-2">{description}</p>
    </div>
  );
}

const CARD = 'rounded-lg border border-line bg-surface shadow-card';

export function ResultsRow() {
  return (
    <section aria-label="Measured results">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        {RESULTS.map((r) => (
          <div key={r.label} className={`${CARD} px-5 py-4`}>
            <div className="text-xs font-medium text-ink-3">{r.label}</div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight text-ink tabular">{r.value}</div>
            <div className="mt-1 text-xs text-ink-3">{r.note}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-2xs text-ink-3">
        Measured on synthetic data: the 20 organiser invoice and work-order pairs, and a generated bench of hard cases.
      </p>
    </section>
  );
}

export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-20">
      <SectionHeader
        id="how"
        meta="How it works"
        title="From upload to payment or exception"
        description="Each invoice goes through the same eight steps, and every one of them appears in the case trace."
      />
      <div className={`${CARD} overflow-hidden`}>
        <table className="w-full text-left text-sm">
          <thead className="bg-subtle text-2xs font-semibold uppercase tracking-wider text-ink-3">
            <tr>
              <th className="w-12 px-5 py-2.5">#</th>
              <th className="w-48 px-5 py-2.5">Step</th>
              <th className="px-5 py-2.5">What happens</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {STEPS.map((s, i) => (
              <tr key={s.step} className="align-top hover:bg-subtle/60">
                <td className="px-5 py-3 text-ink-3 tabular">{i + 1}</td>
                <td className="px-5 py-3 font-medium text-ink">{s.step}</td>
                <td className="px-5 py-3 text-ink-2">{s.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Outcomes() {
  return (
    <section id="outcomes" aria-labelledby="outcomes-title" className="scroll-mt-20">
      <SectionHeader
        id="outcomes"
        meta="Outcomes"
        title="Exactly one of four outcomes per invoice"
        description="Checked in the order Need Review, Work not done, Dispute, Authorised; the first match wins, so doubt always goes to a person."
      />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {OUTCOMES.map((o) => (
          <div key={o.name} className={`${CARD} p-5`}>
            <Chip tone={o.tone}>{o.name}</Chip>
            <div className="eyebrow mt-4">When</div>
            <p className="mt-1 text-sm text-ink-2">{o.when}</p>
            <div className="eyebrow mt-3">Then</div>
            <p className="mt-1 text-sm text-ink-2">{o.then}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className={CARD}>
          <header className="border-b border-line px-5 py-3.5">
            <h3 className="text-sm font-semibold text-ink">What AI does</h3>
            <p className="mt-0.5 text-xs text-ink-3">Five optional jobs. Without an API key the rules run on their own.</p>
          </header>
          <dl className="divide-y divide-line">
            {AI_JOBS.map(([name, detail]) => (
              <div key={name} className="grid gap-1 px-5 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
                <dt className="text-sm font-medium text-ink">{name}</dt>
                <dd className="text-sm text-ink-2">{detail}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className={CARD}>
          <header className="border-b border-line px-5 py-3.5">
            <h3 className="text-sm font-semibold text-ink">What only rules and people decide</h3>
            <p className="mt-0.5 text-xs text-ink-3">A guard rejects any AI recommendation the rules do not allow.</p>
          </header>
          <div className="p-5">
            <ul className="grid grid-cols-2 gap-2 text-sm text-ink">
              {['Quantity', 'Rate', 'Scope of work', 'Classification', 'Approval', 'Payment'].map((x) => (
                <li key={x} className="rounded-md border border-line bg-subtle px-3 py-2">
                  {x}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-ink-2">
              The AI can name a service or point out a problem, but it cannot clear a case, change an amount or release
              a payment. Values read only by AI stay below the auto-pay threshold, so a person confirms them.
            </p>
          </div>
        </section>
      </div>
    </section>
  );
}

export function Controls({ telemetry }: { telemetry: LandingTelemetry }) {
  const live = telemetry.connected && !telemetry.loading;
  return (
    <section id="controls" aria-labelledby="controls-title" className="scroll-mt-20">
      <SectionHeader
        id="controls"
        meta="Controls"
        title="Built for audit and against fraud"
        description="Separation of duties, server-side permissions and tamper-evident records, so every payment can be explained after the fact."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CONTROLS.map((c) => {
          const on = c.featureKey ? telemetry.features?.[c.featureKey] !== false : true;
          return (
            <div key={c.title} className={`${CARD} p-5`}>
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-ink">{c.title}</h3>
                {live && c.featureKey && <Chip tone={on ? 'ok' : 'neutral'}>{on ? 'On' : 'Off'}</Chip>}
              </div>
              <p className="mt-1.5 text-sm text-ink-2">{c.detail}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
