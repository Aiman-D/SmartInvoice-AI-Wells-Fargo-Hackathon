import React, { useCallback, useEffect, useState } from 'react';
import { invoiceApi } from '../../lib/invoiceApi';
import { Card } from '../ui/Card';
import { ErrorBanner } from '../ui/States';

export const money = (v, currency = 'USD') =>
  typeof v === 'number'
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(v)
    : '—';

// What each role needs to see. Processors track intake volume; approvers track money waiting on them;
// auditors / admins see every state the money can be in.
const VIEWS = {
  processor: {
    subtitle: 'Billed totals of the invoices analysed so far, overall and per vendor.',
    summary: ['billed', 'invoices', 'vendors'],
    columns: ['invoices', 'billed', 'share'],
  },
  approver: {
    subtitle: 'Billed totals per vendor, split by paid, waiting for approval and held.',
    summary: ['billed', 'paid', 'awaiting_approval', 'held'],
    columns: ['invoices', 'billed', 'paid', 'awaiting_approval', 'held'],
  },
  admin: {
    subtitle: 'Billed totals per vendor across every payment state.',
    summary: ['billed', 'paid', 'awaiting_approval', 'held', 'rejected'],
    columns: ['invoices', 'billed', 'paid', 'awaiting_approval', 'held', 'rejected', 'share'],
  },
};

const LABELS = {
  billed: 'Total vendor spending',
  invoices: 'Invoices analysed',
  vendors: 'Vendors',
  paid: 'Paid',
  awaiting_approval: 'Awaiting approval',
  held: 'Held',
  rejected: 'Rejected',
  share: 'Share of spend',
};

// Full class names so Tailwind keeps them.
const SUMMARY_COLS = { 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5' };

const COLUMN_LABELS = { ...LABELS, billed: 'Billed' };

const TONES = { paid: 'text-ok', awaiting_approval: 'text-info', held: 'text-warn', rejected: 'text-danger' };

function ShareBar({ value }) {
  const width = Math.max(0, Math.min(100, (value || 0) * 100));
  return (
    <div className="flex items-center justify-end gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded bg-subtle">
        <div className="h-full bg-accent" style={{ width: `${width}%` }} />
      </div>
      <span className="w-9 text-right tabular text-ink-2">{Math.round(width)}%</span>
    </div>
  );
}

/** Total vendor spending and the per-vendor split, from the analysed invoices. `view`: processor | approver | admin. */
export function VendorSpendCard({ view = 'admin', refreshKey = 0 }) {
  const cfg = VIEWS[view] || VIEWS.admin;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await invoiceApi.vendorSpend());
    } catch (e) {
      setError(e.message || 'Failed to load vendor spending.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const total = data?.total;
  const vendors = data?.vendors || [];
  const currency = data?.currency || 'USD';
  const fmt = (key, v) =>
    key === 'invoices' || key === 'vendors' ? (v ?? 0).toLocaleString() : money(v, currency);

  return (
    <Card title="Vendor spending" subtitle={cfg.subtitle} bodyClassName="p-0">
      {error ? (
        <div className="p-5"><ErrorBanner message={error} onRetry={load} /></div>
      ) : loading && !data ? (
        <p className="px-5 py-6 text-xs text-ink-3">Loading vendor spending...</p>
      ) : !total?.invoices ? (
        <p className="px-5 py-6 text-center text-xs text-ink-3">No invoices analysed yet.</p>
      ) : (
        <>
          <dl className={`grid grid-cols-1 gap-px border-b border-line bg-line ${SUMMARY_COLS[cfg.summary.length]}`}>
            {cfg.summary.map((key, i) => (
              <div key={key} className="bg-surface px-5 py-3.5">
                <dt className="text-xs text-ink-3">{LABELS[key]}</dt>
                <dd className={`mt-1 tabular font-semibold ${i === 0 ? 'text-xl text-ink' : `text-base ${TONES[key] || 'text-ink'}`}`}>
                  {fmt(key, total[key])}
                </dd>
              </div>
            ))}
          </dl>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-subtle text-2xs font-semibold uppercase tracking-wider text-ink-3">
                <tr>
                  <th className="px-5 py-2">Vendor</th>
                  {cfg.columns.map((key) => (
                    <th key={key} className="px-3 py-2 text-right">{COLUMN_LABELS[key]}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {vendors.map((v) => (
                  <tr key={v.vendor_id || v.name} className="hover:bg-subtle/60">
                    <td className="px-5 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{v.name}</span>
                        {v.vendor_id && (
                          <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-2xs text-ink-3">{v.vendor_id}</code>
                        )}
                      </div>
                    </td>
                    {cfg.columns.map((key) => (
                      <td key={key} className={`px-3 py-2.5 text-right tabular ${key === 'billed' ? 'font-medium text-ink' : 'text-ink-2'}`}>
                        {key === 'share' ? <ShareBar value={v.share} /> : fmt(key, v[key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="border-t border-line px-5 py-2.5 text-2xs text-ink-3">
            {data.note}
            {total.missing_amount > 0 &&
              ` ${total.missing_amount} ${total.missing_amount === 1 ? 'invoice has' : 'invoices have'} no readable total and ${total.missing_amount === 1 ? 'is' : 'are'} counted without an amount.`}
          </p>
        </>
      )}
    </Card>
  );
}
