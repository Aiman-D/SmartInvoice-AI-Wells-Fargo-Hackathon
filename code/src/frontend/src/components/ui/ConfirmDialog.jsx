import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';

// Confirmation dialog for destructive or irreversible actions (replaces window.confirm).
//
//   <ConfirmDialog open={open} title="Clear all cases?" description="…" tone="danger"
//     confirmLabel="Clear cases" loading={busy} onConfirm={run} onCancel={() => setOpen(false)} />
export function ConfirmDialog({
  open,
  title = 'Are you sure?',
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  loading = false,
  onConfirm,
  onCancel,
  children,
}) {
  const danger = tone === 'danger';
  const Icon = danger ? AlertTriangle : HelpCircle;
  return (
    <Modal
      open={open}
      onClose={loading ? undefined : onCancel}
      title={title}
      maxWidth="max-w-md"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger-solid' : 'primary'} size="sm" onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3.5">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
            danger ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent'
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 pt-1 text-sm leading-relaxed text-ink-2">
          {description}
          {children}
        </div>
      </div>
    </Modal>
  );
}

// Promise-based helper: `const [confirmDialog, confirm] = useConfirm();`
// then `if (await confirm({ title, description, confirmLabel })) { … }` and render {confirmDialog}.
export function useConfirm() {
  const [state, setState] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback(
    (options = {}) =>
      new Promise((resolve) => {
        resolver.current = resolve;
        setState(options);
      }),
    []
  );

  const settle = (value) => {
    resolver.current?.(value);
    resolver.current = null;
    setState(null);
  };

  const element = (
    <ConfirmDialog {...(state || {})} open={!!state} onConfirm={() => settle(true)} onCancel={() => settle(false)} />
  );

  return [element, confirm];
}
