import React, { useId } from 'react';

// SmartInvoice AI product mark: a validated document on a blue→teal tile.
export function BrandMark({ size = 32, className = '' }) {
  const gid = useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`bm-${gid}`} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4A7BF7" />
          <stop offset="0.5" stopColor="#2251D1" />
          <stop offset="1" stopColor="#0E7C7B" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#bm-${gid})`} />
      <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" stroke="white" strokeOpacity="0.18" />
      {/* document */}
      <path
        d="M10 7.5h8.2L22.5 11.8V23a1.5 1.5 0 0 1-1.5 1.5H10A1.5 1.5 0 0 1 8.5 23V9A1.5 1.5 0 0 1 10 7.5Z"
        fill="white"
        fillOpacity="0.96"
      />
      <path d="M18.2 7.5v3.3c0 .55.45 1 1 1h3.3" fill="#C9D7FB" />
      {/* lines */}
      <rect x="11" y="12" width="5" height="1.4" rx="0.7" fill="#2251D1" fillOpacity="0.35" />
      {/* check */}
      <path d="m11.6 18.4 2.4 2.4 4.6-4.9" stroke="#0E7C7B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandLockup({ appName = 'SmartInvoice AI', tagline, dark = true }) {
  const [name, suffix] = appName.endsWith(' AI') ? [appName.slice(0, -3), 'AI'] : [appName, ''];
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <BrandMark size={32} className="shrink-0 drop-shadow-[0_4px_12px_rgba(34,81,209,0.45)]" />
      <span className="min-w-0 leading-tight">
        <span className={`flex items-center gap-1.5 text-[15px] font-semibold tracking-tight ${dark ? 'text-white' : 'text-ink'}`}>
          <span className="truncate">{name}</span>
          {suffix && (
            <span
              className={`rounded px-1 py-px text-[10px] font-bold tracking-wide ${
                dark ? 'bg-white/10 text-navy-100 ring-1 ring-inset ring-white/15' : 'bg-accent-soft text-accent-ink'
              }`}
            >
              {suffix}
            </span>
          )}
        </span>
        {tagline && <span className={`block truncate text-2xs ${dark ? 'text-navy-300' : 'text-ink-3'}`}>{tagline}</span>}
      </span>
    </span>
  );
}
