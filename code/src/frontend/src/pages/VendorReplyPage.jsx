import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { invoiceApi } from '../lib/invoiceApi';

// Public page for an external vendor. Standalone: no app context, no login, no navigation.
const MAX_BYTES = 10 * 1024 * 1024;

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-2xl items-center gap-2.5 px-4 py-4">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-xs font-bold text-white">S</div>
          <span className="text-sm font-semibold">SmartInvoice AI - Vendor response</span>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-5 px-4 py-8">{children}</main>
      <footer className="mx-auto max-w-2xl px-4 pb-8 text-xs text-ink-3">
        This is a synthetic demonstration. No real invoice is processed and no real payment is made. Do not upload confidential documents.
      </footer>
    </div>
  );
}

const Box = ({ children }) => <div className="rounded-lg border border-line bg-surface p-5 shadow-card">{children}</div>;

export function VendorReplyPage() {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const [state, setState] = useState(token ? 'loading' : 'invalid');
  const [info, setInfo] = useState(null);
  const [file, setFile] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!token) return;
    invoiceApi
      .vendorReply(token)
      .then((d) => {
        setInfo(d);
        setState(d.status && d.status !== 'awaiting' && d.status !== 'open' ? 'submitted' : 'form');
      })
      .catch((e) => setState(e.status === 404 || e.status === 410 ? 'invalid' : 'error'));
  }, [token]);

  const onFile = (f) => {
    setError('');
    if (f && f.size > MAX_BYTES) {
      setError('File is larger than 10 MB.');
      setFile(null);
      return;
    }
    setFile(f || null);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!file && !message.trim()) {
      setError('Attach a corrected invoice or write a message.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setResult(await invoiceApi.submitVendorReply(token, file, message.trim()));
      setState('submitted');
    } catch (err) {
      if (err.status === 404 || err.status === 410) setState('invalid');
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      {state === 'loading' && (
        <Box><div className="flex items-center gap-2 text-sm text-ink-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading your request...</div></Box>
      )}
      {state === 'invalid' && (
        <Box>
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-5 w-5 text-danger" />
            <div>
              <h1 className="text-base font-semibold">This link is invalid or has expired</h1>
              <p className="mt-1 text-sm text-ink-2">Reply links work once and expire after 7 days. Please contact the Accounts Payable team to receive a new link.</p>
            </div>
          </div>
        </Box>
      )}
      {state === 'error' && (
        <Box><p className="text-sm text-danger">We could not load this request. Please try again in a moment.</p></Box>
      )}
      {state === 'form' && info && (
        <>
          <Box>
            <h1 className="text-lg font-semibold tracking-tight">Action needed on your invoice</h1>
            <dl className="mt-3 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-ink-3">Invoice</dt><dd>{info.invoice_number || 'n/a'}</dd>
              <dt className="text-ink-3">Work order</dt><dd>{info.wo_number || 'n/a'}</dd>
              <dt className="text-ink-3">Reference</dt><dd>{info.case_id}</dd>
            </dl>
            <h2 className="mt-4 text-sm font-semibold">What we could not validate</h2>
            {(info.issues || []).length ? (
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink-2">{info.issues.map((r, i) => <li key={i}>{r}</li>)}</ul>
            ) : (
              <p className="mt-1 text-sm text-ink-2">No details were provided.</p>
            )}
          </Box>
          <form onSubmit={submit}>
            <Box>
              <h2 className="text-sm font-semibold">Your reply</h2>
              <label className="mt-3 block text-xs font-medium text-ink-3" htmlFor="inv">Corrected invoice (PDF, PNG or JPEG, max 10 MB, optional)</label>
              <input id="inv" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={(e) => onFile(e.target.files?.[0])} className="mt-1 block w-full text-sm" />
              <label className="mt-4 block text-xs font-medium text-ink-3" htmlFor="msg">Message (optional, up to 2,000 characters)</label>
              <textarea id="msg" rows={4} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1 w-full rounded-md border border-line-strong bg-surface p-2 text-sm" />
              <div className="text-right text-2xs text-ink-3">{message.length}/2000</div>
              {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
              <button type="submit" disabled={busy} className="mt-3 inline-flex h-9 items-center rounded-md bg-accent px-4 text-sm font-medium text-white disabled:opacity-50">
                {busy ? 'Sending...' : 'Send reply'}
              </button>
              <p className="mt-3 text-xs text-ink-3">Your message is treated as information only. It cannot approve or release a payment. A person reviews every corrected invoice.</p>
            </Box>
          </form>
        </>
      )}
      {state === 'submitted' && (
        <Box>
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 text-ok" />
            <div>
              <h1 className="text-base font-semibold">Thank you, your reply was received</h1>
              <p className="mt-1 text-sm text-ink-2">
                The invoice has been re-checked against the work order. A member of the Accounts Payable team will review it before any payment is made.
              </p>
              {(result?.status || info?.status) && (
                <p className="mt-2 text-xs text-ink-3">Status: {result?.status || info?.status}{result?.classification ? ` | Result: ${result.classification}` : ''}</p>
              )}
            </div>
          </div>
        </Box>
      )}
    </Shell>
  );
}
