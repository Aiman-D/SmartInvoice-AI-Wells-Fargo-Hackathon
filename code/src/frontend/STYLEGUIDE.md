# UI Style Guide — "Enterprise light"

The UI should look like a calm, trustworthy internal banking operations tool — not an AI template.
**Reference implementation:** `src/pages/CompanyPortalPage.jsx`. Match it.

## Tokens (defined in `tailwind.config.js` — use these, not raw palette colours)

| Purpose | Class |
|---|---|
| Page background | `bg-canvas` |
| Card / panel / table background | `bg-surface` |
| Table header, hover row, inset area, code block | `bg-subtle` |
| Borders and dividers | `border-line` (inputs / stronger: `border-line-strong`), `divide-line` |
| Headings, primary text | `text-ink` |
| Body / secondary text | `text-ink-2` |
| Labels, meta, timestamps, placeholders | `text-ink-3` |
| Primary action / active / link | `bg-accent` `text-accent` `hover:bg-accent-hover` |
| Selected / active background | `bg-accent-soft text-accent-ink` |
| Status colours | `text-danger bg-danger-soft`, `text-warn bg-warn-soft`, `text-ok bg-ok-soft`, `text-info bg-info-soft` |
| 11px text | `text-2xs` |
| Card shadow / popover shadow | `shadow-card` / `shadow-pop` |

Old → new mapping: `bg-slate-950/900/800*` → `bg-canvas` / `bg-surface` / `bg-subtle`; `border-slate-*` → `border-line`;
`text-white` (on dark) → `text-ink`; `text-slate-100/200/300` → `text-ink` or `text-ink-2`; `text-slate-400/500` → `text-ink-3`;
`indigo-*`/`violet-*`/`sky-*` accents → `accent` tokens; `rose-*` → `danger`; `amber-*` → `warn`; `emerald-*` → `ok`.
`text-white` is allowed **only** on `bg-accent` (or another solid status colour).

## Building blocks (`src/components/ui/`)
- `PageHeader` (from `Card.jsx`): **every page starts with one** — `title`, one-sentence `description`, optional `meta` (eyebrow) and `actions` (buttons).
- `Card`: white panel with optional `title`, `subtitle`, `action`. Use `bodyClassName="p-0"` when the body is a table or list that should run edge to edge.
- `StatCard`: `label`, `value`, `delta` (one plain line of context). Optional `tone="danger"`. No icons.
- `Button`: variants `primary` (one per area, the main action), `secondary` (default for everything else), `ghost`, `danger`. Sizes `xs`/`sm`/`md`/`lg`. Icons inside buttons need no size classes.
- `Badge`: **only** for status, priority, or a small categorical label. Variants map to tones automatically (`critical`, `high`, `medium`, `open`, `resolved`, …, or `danger`/`warn`/`ok`/`info`/`accent`/`neutral`). Add `dot` for priority.
- `DataTable`, `Modal`, `EmptyState`, `ErrorBanner`, `TableSkeleton`, `FileDropzone` are already styled.
- Forms: use the CSS classes `field` on `<input>/<textarea>/<select>` and `label` on `<label>`. Small uppercase section labels: `eyebrow`.

## Layout
- Page wrapper: `space-y-6`. Grids: `gap-4` (stat rows) or `gap-6` (panels).
- Lists of records → a table (`thead` with `bg-subtle text-2xs font-semibold uppercase tracking-wider text-ink-3`, rows `divide-y divide-line hover:bg-subtle/60`), not stacked cards.
- Radius: `rounded-lg` for cards/panels, `rounded-md` for controls, `rounded` for badges. No `rounded-2xl`/`rounded-3xl`, no `rounded-full` except avatars, dots and toggle switches.
- Code / JSON / logs: `rounded-md border border-line bg-subtle font-mono text-xs text-ink-2 p-3`.

## Never
- Gradients (`bg-gradient-*`, `from-*`, `via-*`, `to-*`), glow shadows (`shadow-*-500/..`), `backdrop-blur`, radial background images.
- `animate-bounce`, `animate-ping`, `animate-pulse` (except skeleton loaders), decorative `animate-spin` (spinners on loading buttons are fine).
- Icon inside a coloured tile/circle as decoration. Use plain `text-ink-3` icons, 16px (`h-4 w-4`), only where they help scanning.
- Badges as decoration or for tech jargon (`SSE`, `HITL`, `RBAC`, `WS`, `Mock: OFF`, `Live`, "AI-powered").
- Emojis, exclamation marks, buzzwords ("elite", "supercharge", "blazing", "magic", "Inbox zero!").
- Repeating the page title in a hero banner. No hero banners at all.

## Copy
- Sentence case for titles, labels and buttons ("Run agent workflow", not "Launch Agent Studio").
- Plain, specific verbs: Analyse, Claim, Resolve, Approve, Upload, Search.
- Explain technical features in user terms: "Human approval required" not "HITL"; "Knowledge base" not "RAG"; "Streaming" not "SSE".

## Constraints for agents doing the conversion
- Change **only** `className` strings, markup structure for layout, and visible copy. Do **not** change state, hooks, handlers,
  API calls, props, exports, imports of logic, or role/RBAC behaviour. Remove unused icon imports you stop using.
- Do not edit `src/components/ui/*`, `src/components/layout/*`, `src/lib/*`, `src/context/*`, `src/config/*`, or `tailwind.config.js`.
- Finish with `npm run build --prefix code/src/frontend` passing, and grep your files for leftovers:
  `grep -nE "slate-|indigo-|violet-|purple-|fuchsia-|sky-|rose-|amber-|emerald-|gradient|backdrop-blur|text-white|rounded-2xl" <files>`
  (only `text-white` on `bg-accent` may remain).
