import { useEffect, useRef, useState, useCallback } from 'react';
import { invoiceApi } from '../../lib/invoiceApi';

// Start a background job and poll it every second until it is done or failed.
export function useJob() {
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const timer = useRef(null);

  const stop = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  useEffect(() => stop, []);

  const poll = useCallback((id) => {
    stop();
    timer.current = setInterval(async () => {
      try {
        const j = await invoiceApi.getJob(id);
        setJob(j);
        if (j.status === 'done' || j.status === 'failed') stop();
      } catch (e) {
        setError(e.message);
        stop();
      }
    }, 1000);
  }, []);

  const start = useCallback(async (payload) => {
    setError('');
    setJob(null);
    try {
      const j = await invoiceApi.startJob(payload);
      setJob(j);
      poll(j.id);
      return j;
    } catch (e) {
      setError(e.status === 404 ? 'Jobs API is not available on this backend yet.' : e.message);
      return null;
    }
  }, [poll]);

  // Pick up a job that is already on the server (e.g. still running after a page reload).
  const resume = useCallback((j) => {
    if (!j) return;
    setJob(j);
    if (j.status === 'queued' || j.status === 'running') poll(j.id);
  }, [poll]);

  const running = job && (job.status === 'queued' || job.status === 'running');
  return { job, error, start, resume, running };
}

export function JobProgress({ job }) {
  if (!job) return null;
  const total = job.total || 0;
  const done = job.done || 0;
  const p = total ? Math.min(100, Math.round((done / total) * 100)) : job.status === 'done' ? 100 : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs text-ink-3">
        <span>{job.kind} job {job.id} ({job.status})</span>
        <span className="tabular">{done}/{total || '?'}{job.failed ? `, ${job.failed} failed` : ''}</span>
      </div>
      <div className="h-2 overflow-hidden rounded bg-subtle">
        <div className={`h-full ${job.status === 'failed' ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}
