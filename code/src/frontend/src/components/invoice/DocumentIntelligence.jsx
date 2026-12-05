import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Building2, FileText, Coins, ClipboardList, NotebookPen, FileSearch, AlertTriangle } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Tooltip } from '../ui/Tooltip';
import { SegmentedControl } from '../ui/SegmentedControl';
import { DataTable } from '../ui/DataTable';
import { EASE_OUT } from '../ui/motion';
import { fmtMoney, pct } from './shared';

const MONEY_FIELDS = new Set(['subtotal', 'tax', 'total', 'authorized_total', 'unit_rate', 'amount']);

const INVOICE_GROUPS = [
  { title: 'Vendor', icon: Building2, keys: [['supplier_name', 'Supplier'], ['vendor_id', 'Vendor ID'], ['location', 'Service location'], ['bank_change_indicator', 'Bank details change']] },
  {
    title: 'Invoice',
    icon: FileText,
    keys: [['invoice_number', 'Invoice number'], ['invoice_date', 'Invoice date'], ['service_date', 'Service date'], ['wo_reference', 'Work order reference'], ['payment_terms', 'Payment terms'], ['field_ticket', 'Field ticket'], ['technician', 'Technician']],
  },
  { title: 'Amounts', icon: Coins, keys: [['subtotal', 'Subtotal'], ['tax', 'Tax'], ['total', 'Total'], ['currency', 'Currency']] },
];

const WO_GROUPS = [
  {
    title: 'Work order',
    icon: ClipboardList,
    keys: [['wo_number', 'Work order'], ['wo_date', 'Date'], ['vendor_name', 'Vendor'], ['vendor_id', 'Vendor ID'], ['requester', 'Requester'], ['priority', 'Priority'], ['location', 'Location'], ['field_ticket', 'Field ticket']],
  },
  { title: 'Scope & budget', icon: Coins, keys: [['authorized_total', 'Authorised total'], ['currency', 'Currency'], ['description', 'Description']] },
];

function display(key, v, currency) {
  if (v === null || v === undefined || v === '') return null;
  if (MONEY_FIELDS.has(key) && Number.isFinite(Number(v))) return fmtMoney(Number(v), currency || 'USD');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function ConfidenceDot({ value }) {
  if (typeof value !== 'number') return null;
  const tone = value >= 0.85 ? 'bg-ok' : value >= 0.6 ? 'bg-warn' : 'bg-danger';
  return (
    <span className="inline-flex items-center gap-1.5 text-2xs tabular text-ink-3">
      <span className="h-1 w-8 overflow-hidden rounded-full bg-subtle">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
      {pct(value)}
    </span>
  );
}

// Where a value came from: page, method and the exact text read.
function Evidence({ source }) {
  if (!source?.method && !source?.text) return null;
  const tip = [source.page !== undefined ? `Page ${Number(source.page) + 1}` : null, source.text ? `“${String(source.text).slice(0, 120)}”` : null].filter(Boolean).join(' · ');
  return (
    <Tooltip content={tip || source.method} placement="top">
      <span tabIndex={0} className="cursor-help rounded focus-ring">
        <Badge>{source.method || 'source'}</Badge>
      </span>
    </Tooltip>
  );
}

function FieldGroup({ title, icon: Icon, keys, fields, currency, delay = 0 }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay, ease: EASE_OUT }}
      className="rounded-lg border border-line bg-surface"
    >
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <Icon className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
        <span className="text-xs font-semibold text-ink">{title}</span>
      </div>
      <dl className="divide-y divide-line">
        {keys
          .filter(([k]) => fields?.[k] !== undefined)
          .map(([k, label]) => {
            const f = fields[k] || {};
            const shown = display(k, f.value, currency);
            return (
              <div key={k} className="grid grid-cols-[minmax(7rem,40%)_1fr] items-start gap-3 px-4 py-2">
                <dt className="pt-0.5 text-xs text-ink-3">{label}</dt>
                <dd className="min-w-0">
                  <div className={`break-words text-[13px] ${shown ? 'font-medium text-ink' : 'italic text-ink-3'}`}>{shown || 'Not found'}</div>
                  {shown && (
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <ConfidenceDot value={f.confidence} />
                      <Evidence source={f.source} />
                    </div>
                  )}
                </dd>
              </div>
            );
          })}
        {!keys.some(([k]) => fields?.[k] !== undefined) && <div className="px-4 py-3 text-xs text-ink-3">No fields extracted.</div>}
      </dl>
    </motion.div>
  );
}

function DocumentQuality({ doc }) {
  if (!doc) return null;
  const q = doc.quality || {};
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-subtle/50 px-4 py-2.5 text-xs text-ink-2">
      <span className="inline-flex items-center gap-1.5">
        <FileSearch className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
        <span className="max-w-[16rem] truncate font-medium text-ink" title={doc.filename}>
          {doc.filename}
        </span>
      </span>
      {doc.kind && <span>{doc.kind}</span>}
      {typeof doc.page_count === 'number' && (
        <span>
          {doc.page_count} page{doc.page_count === 1 ? '' : 's'}
        </span>
      )}
      <span>OCR {q.ocr_used ? 'used' : q.ocr_available === false ? 'unavailable' : 'not needed'}</span>
      {typeof q.mean_confidence === 'number' && <span>Read quality {pct(q.mean_confidence)}</span>}
      {(q.warnings || []).map((w, i) => (
        <span key={i} className="inline-flex items-center gap-1 text-warn">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" /> {w}
        </span>
      ))}
    </div>
  );
}

const cell = (f, key, currency) => {
  const v = f && typeof f === 'object' && 'value' in f ? f.value : f;
  return display(key, v, currency) ?? '—';
};

// Extracted data for one case: invoice fields, work order, line items, with confidence and evidence.
export function DocumentIntelligence({ c }) {
  const [tab, setTab] = useState('invoice');
  const inv = c.invoice || {};
  const wo = c.work_order || {};
  const currency = inv.fields?.currency?.value || wo.fields?.currency?.value || 'USD';
  const lines = inv.line_items || [];
  const notes = inv.fields?.completion_notes;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <SegmentedControl
          ariaLabel="Extracted document"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'invoice', label: 'Invoice' },
            { value: 'work_order', label: 'Work order' },
            { value: 'lines', label: 'Line items', count: lines.length },
          ]}
        />
        <span className="text-2xs text-ink-3">Hover a source badge to see the exact text read from the document.</span>
      </div>

      <div className="space-y-4 p-5">
        {tab === 'invoice' && (
          <>
            <DocumentQuality doc={inv.document} />
            <div className="grid gap-4 lg:grid-cols-3">
              {INVOICE_GROUPS.map((g, i) => (
                <FieldGroup key={g.title} {...g} fields={inv.fields} currency={currency} delay={i * 0.05} />
              ))}
            </div>
            {notes?.value && (
              <div className="rounded-lg border border-line bg-surface px-4 py-3">
                <div className="mb-1.5 flex items-center gap-2">
                  <NotebookPen className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
                  <span className="text-xs font-semibold text-ink">Completion notes</span>
                  <ConfidenceDot value={notes.confidence} />
                  <Evidence source={notes.source} />
                </div>
                <p className="text-[13px] leading-relaxed text-ink-2">{notes.value}</p>
              </div>
            )}
          </>
        )}

        {tab === 'work_order' &&
          (wo.fields && Object.keys(wo.fields).length ? (
            <>
              <DocumentQuality doc={wo.document} />
              <div className="grid gap-4 lg:grid-cols-2">
                {WO_GROUPS.map((g, i) => (
                  <FieldGroup key={g.title} {...g} fields={wo.fields} currency={currency} delay={i * 0.05} />
                ))}
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-xs text-ink-3">No work order was supplied or found for this invoice.</p>
          ))}

        {tab === 'lines' && (
          <div className="overflow-hidden rounded-lg border border-line">
            <DataTable
              rows={lines.map((l, i) => ({ ...l, id: `${l.service_code || l.item || 'line'}-${i}` }))}
              empty="No line items were extracted."
              columns={[
                {
                  key: 'item',
                  label: 'Item',
                  render: (l) => (
                    <div>
                      <div className="font-medium text-ink">{cell(l.item, 'item')}</div>
                      {l.service_code && <div className="font-mono text-2xs text-ink-3">{cell(l.service_code, 'service_code')}</div>}
                    </div>
                  ),
                },
                { key: 'qty', label: 'Qty', align: 'right', render: (l) => <LineCell f={l.qty} k="qty" currency={currency} /> },
                { key: 'unit_rate', label: 'Unit rate', align: 'right', render: (l) => <LineCell f={l.unit_rate} k="unit_rate" currency={currency} /> },
                { key: 'amount', label: 'Amount', align: 'right', render: (l) => <LineCell f={l.amount} k="amount" currency={currency} strong /> },
              ]}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function LineCell({ f, k, currency, strong = false }) {
  const conf = f && typeof f === 'object' ? f.confidence : undefined;
  return (
    <div className="inline-flex flex-col items-end gap-1">
      <span className={`tabular ${strong ? 'font-semibold text-ink' : 'text-ink'}`}>{cell(f, k, currency)}</span>
      <ConfidenceDot value={conf} />
    </div>
  );
}
