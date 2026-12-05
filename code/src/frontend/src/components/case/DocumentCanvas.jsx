import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, ScanSearch, FileWarning, X, Crosshair } from 'lucide-react';
import { pageUrl } from '../../lib/invoiceApi';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Skeleton } from '../ui/States';
import { Tooltip } from '../ui/Tooltip';
import { DOC_LABEL, hasBox } from './caseEvidence';

const ZOOMS = [100, 125, 150, 200];

const BOX_TONE = {
  FAIL: 'border-danger/60 bg-danger/10 hover:bg-danger/20',
  REVIEW: 'border-warn/70 bg-warn/10 hover:bg-warn/20',
  field: 'border-accent/25 bg-accent/[0.04] hover:border-accent/60 hover:bg-accent/10',
};

const pos = (b) => ({
  left: `${b[0] * 100}%`,
  top: `${b[1] * 100}%`,
  width: `${(b[2] - b[0]) * 100}%`,
  height: `${(b[3] - b[1]) * 100}%`,
});

// Light "paper on a desk" document viewer.
// - doc / page tabs, zoom, an optional evidence map (every located value as a faint box, failing evidence tinted)
// - `focus` is the selected value: a strong box with a label tag, scrolled into view
// - `preview` is the hovered value: a dashed box
export function DocumentCanvas({ c, doc, onDoc, page, onPage, focus, preview, marks = [], onMark, onClearFocus, className = '' }) {
  const reduce = useReducedMotion();
  const [zoom, setZoom] = useState(100);
  const [showMap, setShowMap] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const scroller = useRef(null);
  const sheet = useRef(null);
  const tag = useRef(null);
  const [tagShift, setTagShift] = useState(0);

  const meta = c?.[doc]?.document || {};
  const pages = Math.max(1, Number(meta.page_count) || 1);
  const docs = ['invoice', 'work_order'].filter((d) => c?.[d]);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [c?.id, doc, page]);

  const focusHere = focus && focus.doc === doc && focus.page === page && focus.bbox ? focus : null;
  const previewHere = preview && preview.doc === doc && preview.page === page && preview.bbox && preview.key !== focus?.key ? preview : null;

  // Bring the selected evidence into the middle of the viewport.
  useEffect(() => {
    if (!focusHere || !loaded || !scroller.current || !sheet.current) return;
    const s = scroller.current;
    const h = sheet.current.offsetHeight;
    const w = sheet.current.offsetWidth;
    const [x0, y0, x1, y1] = focusHere.bbox;
    const top = sheet.current.offsetTop + ((y0 + y1) / 2) * h - s.clientHeight / 2;
    const left = sheet.current.offsetLeft + ((x0 + x1) / 2) * w - s.clientWidth / 2;
    s.scrollTo({
      top: Math.max(0, top),
      left: Math.max(0, left),
      behavior: reduce ? 'auto' : 'smooth',
    });
  }, [focusHere?.key, loaded, zoom, reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the label tag inside the sheet (small boxes near an edge, narrow screens).
  useLayoutEffect(() => {
    setTagShift(0);
    if (!tag.current || !sheet.current) return;
    const t = tag.current.getBoundingClientRect();
    const sh = sheet.current.getBoundingClientRect();
    if (t.right > sh.right - 4) setTagShift(sh.right - 4 - t.right);
    else if (t.left < sh.left + 4) setTagShift(sh.left + 4 - t.left);
  }, [focusHere?.key, zoom, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const pageMarks = showMap ? marks.filter((m) => m.doc === doc && (Number(m.source?.page) || 0) === page && hasBox(m.source)) : [];

  return (
    <section aria-label="Document" className={`flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-paper ${className}`}>
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface/70 px-3 py-2">
        <SegmentedControl ariaLabel="Document" value={doc} onChange={onDoc} options={docs.map((d) => ({ value: d, label: DOC_LABEL[d] }))} />
        {pages > 1 && (
          <div className="flex items-center gap-1 text-2xs tabular text-ink-3">
            <button
              type="button"
              onClick={() => onPage(Math.max(0, page - 1))}
              disabled={page === 0}
              aria-label="Previous page"
              className="rounded p-1 hover:bg-subtle disabled:opacity-40 focus-ring"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            Page {page + 1} / {pages}
            <button
              type="button"
              onClick={() => onPage(Math.min(pages - 1, page + 1))}
              disabled={page >= pages - 1}
              aria-label="Next page"
              className="rounded p-1 hover:bg-subtle disabled:opacity-40 focus-ring"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Tooltip content={showMap ? 'Hide the evidence map' : 'Show every value the agent read'}>
            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              aria-pressed={showMap}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-2xs font-medium transition-colors focus-ring ${
                showMap ? 'bg-accent-soft text-accent-ink' : 'text-ink-3 hover:bg-subtle hover:text-ink'
              }`}
            >
              <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" /> Evidence map
            </button>
          </Tooltip>
          <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])}
            disabled={zoom === ZOOMS[0]}
            className="rounded p-1 text-ink-3 hover:bg-subtle hover:text-ink disabled:opacity-40 focus-ring"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-9 text-center text-2xs tabular text-ink-3">{zoom}%</span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])}
            disabled={zoom === ZOOMS.at(-1)}
            className="rounded p-1 text-ink-3 hover:bg-subtle hover:text-ink disabled:opacity-40 focus-ring"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* paper */}
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto p-4 sm:p-6">
        <div
          ref={sheet}
          className="relative mx-auto bg-surface shadow-raised ring-1 ring-black/[0.04]"
          style={{
            width: `${zoom}%`,
            maxWidth: zoom === 100 ? '46rem' : undefined,
          }}
        >
          {failed ? (
            <div className="flex flex-col items-center gap-2 px-6 py-24 text-center">
              <FileWarning className="h-6 w-6 text-ink-3" aria-hidden="true" />
              <p className="text-sm font-medium text-ink">Document image unavailable</p>
              <p className="max-w-xs text-xs text-ink-3">The extracted values are still listed in the evidence inspector.</p>
            </div>
          ) : (
            <>
              {!loaded && (
                <div className="space-y-3 p-8" aria-hidden="true">
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="mt-8 h-3 w-full" />
                  <Skeleton className="h-3 w-5/6" />
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="mt-8 h-24 w-full" />
                </div>
              )}
              <img
                key={`${c.id}-${doc}-${page}`}
                src={pageUrl(c.id, doc, page)}
                alt={`${DOC_LABEL[doc]} page ${page + 1}`}
                className={`block w-full select-none ${loaded ? '' : 'absolute inset-0 opacity-0'}`}
                onLoad={() => setLoaded(true)}
                onError={() => setFailed(true)}
                draggable={false}
              />
            </>
          )}

          {loaded && !failed && (
            <div className="absolute inset-0">
              {pageMarks.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={() => onMark?.(m)}
                  title={`${m.label}${m.value ? `: ${m.value}` : ''}`}
                  className={`absolute rounded-[3px] border transition-colors ${BOX_TONE[m.status] || BOX_TONE.field} ${focusHere?.key === m.key ? 'opacity-0' : ''}`}
                  style={pos(m.source.bbox)}
                />
              ))}

              {previewHere && (
                <span
                  className="pointer-events-none absolute rounded-[3px] border-2 border-dashed border-accent/80 bg-accent/10"
                  style={pos(previewHere.bbox)}
                />
              )}

              <AnimatePresence>
                {focusHere && (
                  <motion.span
                    key={focusHere.key}
                    initial={reduce ? false : { opacity: 0, scale: 1.25 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                    className={`pointer-events-none absolute rounded-[3px] border-2 ${
                      focusHere.tone === 'FAIL'
                        ? 'border-danger bg-danger/15'
                        : focusHere.tone === 'REVIEW'
                          ? 'border-warn bg-warn/15'
                          : 'border-accent bg-accent/15'
                    } shadow-[0_0_0_4px_rgba(34,81,209,0.12)]`}
                    style={pos(focusHere.bbox)}
                  >
                    <span
                      ref={tag}
                      style={{ transform: `translateX(${tagShift}px)` }}
                      className={`absolute bottom-full left-0 mb-1.5 flex max-w-[min(18rem,80vw)] items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-2xs font-medium text-white shadow-raised ${
                        focusHere.tone === 'FAIL' ? 'bg-danger' : focusHere.tone === 'REVIEW' ? 'bg-warn' : 'bg-navy-900'
                      }`}
                    >
                      <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{focusHere.label}</span>
                      {focusHere.value && <span className="truncate font-mono opacity-80">{focusHere.value}</span>}
                    </span>
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      {/* caption */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-surface/70 px-4 py-2 text-2xs text-ink-3">
        <span className="max-w-[14rem] truncate font-medium text-ink-2" title={meta.filename}>
          {meta.filename || DOC_LABEL[doc]}
        </span>
        {meta.kind && <span>{meta.kind}</span>}
        {meta.quality && <span>OCR {meta.quality.ocr_used ? 'used' : meta.quality.ocr_available === false ? 'unavailable' : 'not needed'}</span>}
        {typeof meta.quality?.mean_confidence === 'number' && <span>read quality {Math.round(meta.quality.mean_confidence * 100)}%</span>}
        {!focus && <span className="ml-auto hidden text-ink-3 sm:inline">Select a value or discrepancy to see where it was read</span>}
        {focus && (
          <span className="ml-auto inline-flex items-center gap-2" aria-live="polite">
            {focus.bbox ? (
              <span className="text-ink-2">
                Showing <span className="font-medium text-ink">{focus.label}</span>
                {focus.doc !== doc ? ` on the ${DOC_LABEL[focus.doc] || focus.doc}` : ''}
              </span>
            ) : (
              <span className="text-warn">“{focus.label}” has no location on the document</span>
            )}
            <button type="button" onClick={onClearFocus} aria-label="Clear selection" className="rounded p-0.5 hover:bg-subtle hover:text-ink focus-ring">
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
      </div>
    </section>
  );
}
