import React, { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Archive } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { invoiceApi } from '../../lib/invoiceApi';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { SimpleTable, fmtTime } from './shared';

const DIRECTION = {
  stricter: { variant: 'warn', text: 'Stricter: holds matching invoices' },
  looser: { variant: 'default', text: 'Looser: shown only' },
  relabel: { variant: 'default', text: 'Relabel: shown only' },
};

// Approver learning: an admin turns it on or off and picks the vendor scope; approvers can see the lessons.
export function LearningCard() {
  const { activeRole, addToast } = useApp();
  const isAdmin = activeRole === 'admin';
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await invoiceApi.learning()); } catch { setData(null); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (settings) => {
    setBusy(true);
    try {
      await invoiceApi.setLearning(settings);
      await load();
    } catch (e) {
      addToast(`Could not save: ${e.message}`, 'error');
    } finally { setBusy(false); }
  };
  const retire = async (id) => {
    try { await invoiceApi.retireLesson(id); await load(); } catch (e) { addToast(`Could not retire: ${e.message}`, 'error'); }
  };

  if (!data) return null;
  const active = data.lessons.filter((l) => l.active);
  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><GraduationCap className="h-4 w-4" /> Approver learning</span>}
      subtitle="Past approver decisions become precedent. They can only hold an invoice for a person, never pay one."
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={data.enabled}
              disabled={!isAdmin || busy}
              onChange={(e) => save({ enabled: e.target.checked })}
              aria-label="Learning on"
            />
            <span className="font-medium text-ink">Learn from approvers</span>
            <Badge variant={data.enabled ? 'ok' : 'default'} dot>{data.enabled ? 'On' : 'Off'}</Badge>
          </label>
          <div className="inline-flex items-center gap-3" role="radiogroup" aria-label="Learning scope">
            <span className="text-ink-3">Applies to</span>
            {Object.entries(data.scopes).map(([key, help]) => (
              <label key={key} className="inline-flex items-center gap-1.5" title={help}>
                <input
                  type="radio"
                  name="learning-scope"
                  checked={data.scope === key}
                  disabled={!isAdmin || busy || !data.enabled}
                  onChange={() => save({ scope: key })}
                />
                {key === 'same_vendor' ? 'Same vendor only' : 'All vendors'}
              </label>
            ))}
          </div>
        </div>
        <p className="text-2xs text-ink-3">
          {data.scopes[data.scope]} {isAdmin ? '' : 'Only an admin can change these settings.'}
        </p>
        <div className="flex flex-wrap gap-2 text-2xs">
          <Badge>{data.counts.active} active</Badge>
          <Badge variant="warn">{data.counts.stricter} stricter</Badge>
          <Badge>{data.counts.looser} looser</Badge>
          <Badge>{data.counts.relabel} relabel</Badge>
          {data.counts.retired > 0 && <Badge>{data.counts.retired} retired</Badge>}
        </div>
        <SimpleTable
          rows={active}
          empty="No lessons yet. They are recorded when an approver overrides a case, rejects an Authorised one or pays a held one."
          columns={[
            { key: 'created_at', label: 'When', render: (l) => fmtTime(l.created_at) },
            { key: 'case_id', label: 'Case' },
            { key: 'vendor_id', label: 'Vendor' },
            { key: 'change', label: 'Decision', render: (l) => `${l.from_cls} → ${l.to_cls}` },
            { key: 'direction', label: 'Effect', render: (l) => <Badge variant={DIRECTION[l.direction]?.variant}>{DIRECTION[l.direction]?.text || l.direction}</Badge> },
            { key: 'note', label: 'Approver note', render: (l) => <span className="line-clamp-2 max-w-xs">{l.note || '-'}</span> },
            ...(isAdmin ? [{ key: 'retire', label: '', render: (l) => <Button size="xs" variant="secondary" onClick={() => retire(l.id)}><Archive /> Retire</Button> }] : []),
          ]}
        />
      </div>
    </Card>
  );
}

// On a case: similar past approver decisions, within the admin's scope.
export function PrecedentsCard({ precedents }) {
  if (!precedents?.length) return null;
  return (
    <Card title="Similar past decisions" subtitle="How approvers decided invoices with the same issues. Stricter ones hold the case; the rest are for information.">
      <ul className="space-y-1.5 text-xs text-ink">
        {precedents.map((p, idx) => (
          <li key={p.id ?? `${p.case_id}-${idx}`} className="flex flex-wrap items-center gap-2">
            <Badge variant={DIRECTION[p.direction]?.variant}>{p.direction}</Badge>
            <span className="font-medium">{p.case_id}</span>
            <span>{p.from_cls} → {p.to_cls}</span>
            {p.vendor_id && <span className="text-ink-3">vendor {p.vendor_id}</span>}
            {p.note && <span className="text-ink-2">“{p.note}”</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
