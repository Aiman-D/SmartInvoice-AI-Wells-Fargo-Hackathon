import React from 'react';
import { pageUrl } from '../../lib/invoiceApi';

// Page image with normalised (0..1) highlight boxes from Field.source.bbox.
export function DocumentViewer({ caseId, doc, highlight }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [caseId, doc]);
  const box = highlight && highlight.doc === doc ? highlight.bbox : null;
  return (
    <div className="relative overflow-hidden rounded border border-line bg-subtle">
      {failed ? (
        <div className="p-8 text-center text-xs text-ink-3">Document image unavailable.</div>
      ) : (
        <img
          src={pageUrl(caseId, doc, 0)}
          alt={`${doc} page 1`}
          className="block w-full"
          onError={() => setFailed(true)}
        />
      )}
      {box && !failed && (
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-accent bg-accent/20"
          style={{
            left: `${box[0] * 100}%`,
            top: `${box[1] * 100}%`,
            width: `${(box[2] - box[0]) * 100}%`,
            height: `${(box[3] - box[1]) * 100}%`,
          }}
        />
      )}
    </div>
  );
}
