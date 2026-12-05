import React from 'react';
import { useApp } from '../../context/AppContext';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/States';

export const CLASSES = ['Authorised', 'Work not done', 'Dispute', 'Need Review'];
const CLASS_TONE = { Authorised: 'ok', 'Work not done': 'neutral', Dispute: 'danger', 'Need Review': 'warn' };
const STATUS_TONE = {
  submitted_to_sap: 'ok',
  approved: 'ok',
  pending_approval: 'warn',
  exception: 'danger',
  rejected: 'neutral',
};

export const ClassBadge = ({ value }) => <Badge variant={CLASS_TONE[value] || 'neutral'} dot>{value || 'n/a'}</Badge>;
export const StatusBadge = ({ value }) => <Badge variant={STATUS_TONE[value] || 'neutral'}>{value || 'n/a'}</Badge>;
export const pct = (v) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : 'n/a');
export const fmtTime = (t) => (t ? new Date(t).toLocaleString() : '');

export function ConfBar({ value }) {
  const v = typeof value === 'number' ? value : 0;
  const color = v >= 0.85 ? 'bg-ok' : v >= 0.6 ? 'bg-warn' : 'bg-danger';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded bg-subtle">
        <div className={`h-full ${color}`} style={{ width: `${Math.round(v * 100)}%` }} />
      </div>
      <span className="tabular text-2xs text-ink-3">{pct(v)}</span>
    </div>
  );
}

// Case detail has no router: the open case id lives in the URL hash (#case=CASE-0001).
export function openCase(setActiveTab, id) {
  window.location.hash = `case=${id}`;
  setActiveTab('invoice-case');
}
// Earlier live cases holding the identical invoice file (older cases only have it in the file-hash check).
export function duplicateOf(c) {
  if (c?.duplicate_of?.length) return c.duplicate_of;
  const chk = (c?.checks || []).find((x) => x.id === 'duplicate.file_hash' && x.status !== 'PASS');
  return chk ? (chk.reason || '').match(/CASE-\d+/g) || [] : [];
}
export const currentCaseId = () => (window.location.hash.match(/case=([^&]+)/) || [])[1] || '';

// Invoice pages need the FastAPI backend (no offline mock for documents).
export function useBackendReady() {
  const { mockMode, health } = useApp();
  return { ready: !mockMode && (health.connected || health.checking), mockMode };
}

export function BackendRequired() {
  return (
    <EmptyState
      title="Backend required"
      description="SmartInvoice AI processes real PDFs on the server. Turn off Mock Mode and start the FastAPI backend to use this page."
    />
  );
}

export function KV({ data }) {
  const rows = Object.entries(data || {}).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object');
  if (!rows.length) return <div className="text-xs text-ink-3">No data</div>;
  return (
    <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs">
      {rows.map(([k, v]) => (
        <React.Fragment key={k}>
          <dt className="text-ink-3">{k.replace(/_/g, ' ')}</dt>
          <dd className="break-words text-ink">{String(v)}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

export function SimpleTable({ columns, rows, onRowClick, empty = 'No rows' }) {
  if (!rows?.length) return <div className="px-5 py-6 text-center text-xs text-ink-3">{empty}</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-line text-ink-3">
            {columns.map((c) => (
              <th key={c.key} className="px-3 py-2 font-medium">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.id || r.wo || i}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={`border-b border-line last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-subtle' : ''}`}
            >
              {columns.map((c) => (
                <td key={c.key} className="px-3 py-2 text-ink">{c.render ? c.render(r) : r[c.key] ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
