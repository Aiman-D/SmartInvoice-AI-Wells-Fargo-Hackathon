import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '../ui/Button';
import { useApp } from '../../context/AppContext';
import { invoiceApi } from '../../lib/invoiceApi';

// Any signed-in role can reset the demo (the server allows user, company and admin). The audit log is kept.
export function ResetDemoButton({ disabled, onDone, onError, size = 'sm' }) {
  const { addToast } = useApp();
  const [busy, setBusy] = useState(false);
  const reset = async () => {
    if (!window.confirm('Reset the demo? All cases are deleted; the audit log is kept. This cannot be undone.')) return;
    setBusy(true);
    try {
      const r = await invoiceApi.resetCases();
      addToast(`Cleared ${r.cleared} cases`, 'success');
      onDone?.();
    } catch (e) {
      onError?.(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" size={size} onClick={reset} loading={busy} disabled={disabled}
      title="Delete all cases for a fresh demo. The audit log is kept.">
      <RotateCcw /> Reset demo
    </Button>
  );
}
