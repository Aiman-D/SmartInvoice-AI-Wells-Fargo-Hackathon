import React, { useRef, useState } from 'react';
import { UploadCloud, FileText } from 'lucide-react';

export function FileDropzone({ onFileSelected, accept = '.csv,.json,.txt,.log', label }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [selectedName, setSelectedName] = useState('');

  const handleFile = (file) => {
    if (!file) return;
    setSelectedName(file.name);
    onFileSelected?.(file);
  };

  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFile(e.dataTransfer.files?.[0]);
      }}
      className={`cursor-pointer rounded-lg border border-dashed p-5 text-center transition-colors ${
        dragging
          ? 'border-accent bg-accent-soft'
          : 'border-line-strong bg-surface hover:border-ink-3 hover:bg-subtle'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <div className="mx-auto flex h-8 w-8 items-center justify-center text-ink-3">
        {selectedName ? <FileText className="h-5 w-5" /> : <UploadCloud className="h-5 w-5" />}
      </div>
      <p className="mt-1.5 text-sm font-medium text-ink">
        {selectedName ? `Loaded: ${selectedName}` : label || 'Drop a .csv, .json, .log, or .txt file here'}
      </p>
      <p className="mt-1 text-xs text-ink-3">
        or click to browse
      </p>
    </div>
  );
}
