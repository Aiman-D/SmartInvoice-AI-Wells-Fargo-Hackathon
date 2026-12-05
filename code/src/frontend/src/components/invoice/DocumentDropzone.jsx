import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { UploadCloud, FileText, FileImage, RefreshCw, Trash2, AlertTriangle } from 'lucide-react';
import { EASE_OUT } from '../ui/motion';

// Same limits the backend enforces in api/invoices.py (_read_upload): PDF, PNG or JPEG, max 10 MB.
// The backend also checks the file signature, so this is only an early, friendlier check.
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPT = '.pdf,.png,.jpg,.jpeg';
const OK_TYPES = { 'application/pdf': 'PDF', 'image/png': 'PNG', 'image/jpeg': 'JPEG' };
const OK_EXT = { pdf: 'PDF', png: 'PNG', jpg: 'JPEG', jpeg: 'JPEG' };

export function fileKind(file) {
  if (!file) return '';
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  return OK_TYPES[file.type] || OK_EXT[ext] || '';
}

export function formatBytes(n) {
  if (typeof n !== 'number') return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateFile(file, label = 'File') {
  if (!fileKind(file)) return `${label} must be a PDF, PNG or JPEG file.`;
  if (file.size > MAX_UPLOAD_BYTES) return `${label} is larger than 10 MB (${formatBytes(file.size)}).`;
  if (file.size === 0) return `${label} is empty.`;
  return '';
}

// Large drop zone that turns into a file card once a file is chosen.
export function DocumentDropzone({ label, optional = false, description, file, onSelect, onRemove, disabled = false, compact = false }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');

  const pick = (f) => {
    if (!f) return;
    const problem = validateFile(f, label);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    onSelect?.(f);
  };
  const browse = () => !disabled && inputRef.current?.click();

  const kind = fileKind(file);
  const Icon = kind === 'PDF' ? FileText : FileImage;

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-ink">
          {label}
          {optional ? <span className="ml-1.5 font-normal text-ink-3">Optional</span> : <span className="ml-1.5 font-normal text-ink-3">Required</span>}
        </span>
        {description && <span className="truncate text-2xs text-ink-3">{description}</span>}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = ''; // allow picking the same file again
        }}
      />

      <AnimatePresence mode="wait" initial={false}>
        {file ? (
          <motion.div
            key="file"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.25, ease: EASE_OUT } }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            className="flex items-center gap-3 rounded-xl border border-accent/25 bg-accent-soft/50 p-3.5 shadow-xs"
          >
            <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface text-accent shadow-xs ring-1 ring-accent/15">
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="absolute -bottom-1 -right-1 rounded bg-accent px-1 text-[9px] font-bold leading-4 text-white">{kind}</span>
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-ink" title={file.name}>
                {file.name}
              </div>
              <div className="mt-0.5 text-2xs text-ink-3">
                {formatBytes(file.size)} · {kind} document
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={browse}
                disabled={disabled}
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-ink-2 transition-colors hover:bg-surface hover:text-ink focus-ring disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> <span className="hidden sm:inline">Replace</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  onRemove?.();
                }}
                disabled={disabled}
                aria-label={`Remove ${label}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger focus-ring disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="zone"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.2 } }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
          >
            {/* gradient frame */}
            <motion.div
              animate={{ scale: dragging ? 1.01 : 1 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className={`rounded-xl p-px transition-shadow duration-200 ${
                dragging
                  ? 'bg-brand-gradient shadow-glow-accent'
                  : 'bg-gradient-to-br from-line-strong via-line to-line-strong hover:from-accent/50 hover:via-line hover:to-secondary/40'
              }`}
            >
              <div
                role="button"
                tabIndex={disabled ? -1 : 0}
                aria-disabled={disabled}
                aria-label={`Upload ${label}. PDF, PNG or JPEG up to 10 MB.`}
                onClick={browse}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    browse();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!disabled) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (!disabled) pick(e.dataTransfer.files?.[0]);
                }}
                className={`group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[11px] text-center transition-colors focus-ring ${
                  compact ? 'px-4 py-6' : 'px-6 py-10'
                } ${dragging ? 'bg-accent-soft/70' : 'bg-surface hover:bg-subtle/40'} ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                {/* subtle dot texture */}
                <div
                  className="pointer-events-none absolute inset-0 opacity-[0.35]"
                  style={{ backgroundImage: 'radial-gradient(rgba(34,81,209,0.18) 1px, transparent 1px)', backgroundSize: '16px 16px', maskImage: 'radial-gradient(70% 70% at 50% 40%, black, transparent)', WebkitMaskImage: 'radial-gradient(70% 70% at 50% 40%, black, transparent)' }}
                  aria-hidden="true"
                />
                <motion.span
                  animate={dragging ? { y: -4, scale: 1.06 } : { y: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                  className={`relative flex items-center justify-center rounded-2xl bg-surface shadow-raised ring-1 ring-line ${compact ? 'h-11 w-11' : 'h-14 w-14'}`}
                >
                  <span className="absolute inset-0 rounded-2xl bg-brand-gradient opacity-[0.08]" aria-hidden="true" />
                  <UploadCloud className={`text-accent transition-transform duration-200 group-hover:-translate-y-0.5 ${compact ? 'h-5 w-5' : 'h-6 w-6'}`} aria-hidden="true" />
                </motion.span>
                <p className={`relative font-medium text-ink ${compact ? 'mt-3 text-[13px]' : 'mt-4 text-sm'}`}>
                  {dragging ? 'Drop to upload' : (
                    <>
                      Drag and drop, or <span className="text-accent underline decoration-accent/30 underline-offset-2">browse</span>
                    </>
                  )}
                </p>
                <p className="relative mt-1 text-2xs text-ink-3">PDF, PNG or JPEG · up to 10 MB</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {error && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            role="alert"
            className="mt-2 flex items-center gap-1.5 overflow-hidden text-xs text-danger"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
