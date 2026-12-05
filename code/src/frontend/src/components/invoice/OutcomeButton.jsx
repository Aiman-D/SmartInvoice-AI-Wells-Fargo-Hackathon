import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '../ui/Button';
import { downloadOutcome } from '../../lib/invoiceApi';

// One-click download of the organisers' outcome.xlsx, filled with the cases processed so far.
export function OutcomeButton({ disabled, label = 'outcome.xlsx', onError, onDone }) {
  const [busy, setBusy] = useState(false);
  const click = async () => {
    setBusy(true);
    try { await downloadOutcome(); onDone?.(); } catch (e) { onError?.(e.message); } finally { setBusy(false); }
  };
  return (
    <Button variant="secondary" size="sm" onClick={click} loading={busy} disabled={disabled}
      title="The organisers' outcome sheet, one row per processed work order">
      <Download /> {label}
    </Button>
  );
}
