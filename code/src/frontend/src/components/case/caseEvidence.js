// Evidence helpers for the Case Detail workbench. They only read data the API already returns:
// field values with source {page, bbox, text, method}, line items, and check evidence.

export const DOCS = ['invoice', 'work_order'];
export const DOC_LABEL = {
  invoice: 'Invoice',
  work_order: 'Work order',
  master: 'Master data',
};

const LABELS = {
  invoice_number: 'Invoice number',
  invoice_date: 'Invoice date',
  supplier_name: 'Supplier',
  vendor_id: 'Vendor ID',
  vendor_name: 'Vendor',
  wo_reference: 'Work order reference',
  wo_number: 'Work order',
  wo_date: 'Work order date',
  location: 'Service location',
  payment_terms: 'Payment terms',
  completion_notes: 'Completion notes',
  subtotal: 'Subtotal',
  tax: 'Tax',
  total: 'Total',
  currency: 'Currency',
  field_ticket: 'Field ticket',
  technician: 'Technician',
  bank_change_indicator: 'Bank details change',
  service_date: 'Service date',
  requester: 'Requester',
  priority: 'Priority',
  description: 'Description',
  authorized_total: 'Authorised total',
  line_items: 'Line items',
  supplier_status: 'Supplier status',
  contract: 'Contract',
};

export const humanize = (k) =>
  LABELS[k] ||
  String(k || '')
    .replace(/_/g, ' ')
    .replace(/^\w/, (m) => m.toUpperCase());

const MONEY = new Set(['subtotal', 'tax', 'total', 'authorized_total', 'unit_rate', 'amount']);

export function showValue(v, key, currency = 'USD') {
  if (v === null || v === undefined || v === '') return '';
  if (MONEY.has(key) && Number.isFinite(Number(v))) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
      }).format(Number(v));
    } catch {
      return `$${Number(v).toFixed(2)}`;
    }
  }
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export const hasBox = (src) => Array.isArray(src?.bbox) && src.bbox.length === 4;

// Every extracted value on one document, header fields first, then line-item cells.
export function documentEvidence(c, doc, currency) {
  const d = c?.[doc] || {};
  const out = Object.entries(d.fields || {}).map(([k, f]) => ({
    key: `${doc}.${k}`,
    doc,
    field: k,
    label: humanize(k),
    value: showValue(f?.value, k, currency),
    confidence: f?.confidence,
    source: f?.source || null,
    kind: 'field',
  }));
  (d.line_items || []).forEach((line, i) => {
    const name = line?.item?.value ?? line?.item ?? `Line ${i + 1}`;
    ['qty', 'unit_rate', 'amount'].forEach((part) => {
      const f = line?.[part];
      if (!f || typeof f !== 'object') return;
      out.push({
        key: `${doc}.line.${i}.${part}`,
        doc,
        field: 'line_items',
        line: i,
        part,
        label: `${name} · ${part === 'qty' ? 'qty' : part === 'unit_rate' ? 'rate' : 'amount'}`,
        value: showValue(f.value, part, currency),
        confidence: f.confidence,
        source: f.source || null,
        kind: 'line',
      });
    });
  });
  return out;
}

const WORSE = { FAIL: 2, REVIEW: 1 };

// "invoice.total" -> 'FAIL' | 'REVIEW' for every document field cited by a check that did not pass.
export function flaggedFields(checks = []) {
  const map = {};
  checks
    .filter((k) => k.status !== 'PASS')
    .forEach((k) =>
      (k.evidence || []).forEach((e) => {
        const id = `${e.doc}.${e.field}`;
        if ((WORSE[k.status] || 0) > (WORSE[map[id]] || 0)) map[id] = k.status;
      }),
    );
  return map;
}

// Boxes cited by failing checks, by document — used to tint the evidence map.
export function flaggedBoxes(checks = []) {
  const out = [];
  checks
    .filter((k) => k.status !== 'PASS')
    .forEach((k) =>
      (k.evidence || []).forEach((e, i) => {
        if (hasBox(e.source) && DOCS.includes(e.doc))
          out.push({
            key: `chk.${k.id}.${i}`,
            doc: e.doc,
            source: e.source,
            status: k.status,
            label: k.name,
          });
      }),
    );
  return out;
}

// A focus target the document canvas can show.
export function focusFrom({ key, doc, source, label, value, tone = 'accent' }) {
  return {
    key,
    doc,
    page: Number(source?.page) || 0,
    bbox: hasBox(source) ? source.bbox : null,
    label,
    value,
    tone,
    text: source?.text,
  };
}

export const SERVICE_LABEL = {
  sd_box: 'Safe deposit box',
  lock: 'Dual-custody lock',
};
