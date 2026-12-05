# UI Style Guide — "Midnight ledger"

SmartInvoice AI is **light-first**: a warm ivory canvas, white work surfaces, deep navy type, one confident
sapphire blue for actions, teal for supporting data, and colour reserved for meaning (status and outcomes).
The midnight navy sidebar is the frame. Inside pages, dark surfaces are used only where they earn their place —
one compact intelligence panel or a small selected element — never for whole dashboards or heroes.
Create hierarchy with editorial type, asymmetric layouts, fine dividers and real data visualisation rather than
stacks of identical white cards. Gradients and motion signal quality, never decoration.

Tokens live in `tailwind.config.js`. **Use semantic token classes, never raw palette colours**
(`slate-*`, `indigo-*`, `sky-*`, hex values) in workspace pages.

## 1. Colour

| Purpose | Class |
|---|---|
| Page background (warm ivory `#FAF8F4`) | `bg-canvas` |
| Document viewer canvas | `bg-paper` |
| Card / panel / table / popover | `bg-surface` |
| Table header, hover row, inset area | `bg-subtle` |
| Borders and dividers (warm grey `#E7E2D9`) | `border-line`, `divide-line`; inputs / stronger: `border-line-strong` |
| Headings, primary text | `text-ink` |
| Body / secondary text | `text-ink-2` |
| Labels, meta, timestamps, placeholders | `text-ink-3` |
| **Primary** (actions, links, active, focus) | `bg-accent` `text-accent` `hover:bg-accent-hover`; selected bg `bg-accent-soft text-accent-ink` |
| **Secondary** (supporting highlights, data accents) | `bg-secondary`, `bg-secondary-soft text-secondary-ink` |
| App frame (sidebar, tooltips, one compact intelligence panel per page at most) | `bg-navy-900`/`950`, `bg-navy-gradient`; text `text-navy-100…400` |
| Generic status | `text-danger bg-danger-soft`, `text-warn bg-warn-soft`, `text-ok bg-ok-soft`, `text-info bg-info-soft` |

### Invoice classification outcomes
Always render outcomes with `<ClassBadge value=… />` (or `<Badge variant="Authorised" dot>`). The tokens are:

| Outcome | Text / soft background / dot | Meaning |
|---|---|---|
| Authorised | `text-cls-authorised` / `bg-cls-authorised-soft` / `bg-cls-authorised-dot` | Cleared for payment |
| Work not done | `text-cls-wnd` / `bg-cls-wnd-soft` / `bg-cls-wnd-dot` | Neutral slate — nothing to pay |
| Dispute | `text-cls-dispute` / `bg-cls-dispute-soft` / `bg-cls-dispute-dot` | Billing conflicts with evidence |
| Need Review | `text-cls-review` / `bg-cls-review-soft` / `bg-cls-review-dot` | A person must decide |

`text-white` is allowed only on `bg-accent`, a solid status colour, `bg-brand-gradient`, or navy surfaces.

## 2. Typography
Inter for UI, JetBrains Mono for ids, hashes, amounts in code blocks. Numbers in tables and stats use `tabular`.

| Role | Class |
|---|---|
| Page title | `text-title sm:text-display` (rendered by `PageHeader`) |
| Card title | `text-sm font-semibold tracking-tight` (rendered by `Card`) |
| Body | `text-sm text-ink-2` |
| Table cells / dense UI | `text-xs` |
| Meta / eyebrow | `text-2xs` / `.eyebrow` |
| Metric value | `text-2xl font-semibold tracking-tight tabular` (rendered by `StatCard`) |

Weights: 400 body, 500 labels/buttons, 600 titles and values. Sentence case everywhere.

## 3. Spacing, layout, radius, elevation
- Page wrapper `space-y-6`. Grids: `gap-4` for stat rows, `gap-6` for panels. Card padding `p-5` (header `px-5 py-3.5`).
- Content width is capped by the shell (`max-w-7xl`); do not add extra page-level max widths.
- Radius: `rounded` (6px) badges · `rounded-md` (8px) controls · `rounded-lg` (12px) cards, tables · `rounded-2xl` modals, drawers. `rounded-full` only for avatars, dots, pills and toggles.
- Shadows: `shadow-xs` controls · `shadow-card` resting cards · `shadow-raised` hover / lifted · `shadow-pop` menus, modals, toasts.
- Gradients: only `bg-brand-gradient` (brand mark, AI accents), `bg-navy-gradient` (frame), `bg-avatar-gradient`. No gradient text, no glow on content cards.

## 4. Components (`src/components/ui/`)
| Component | Use |
|---|---|
| `PageHeader` | Every page starts with one: `title`, one-sentence `description`, optional `meta` (eyebrow), `icon`, `actions`. |
| `Card` | Panel with optional `title`, `subtitle`, `icon`, `action`. `bodyClassName="p-0"` for edge-to-edge tables. `interactive` adds hover lift. |
| `StatCard` | `label`, `value`, `delta`; optional `icon`, `tone` (`accent`/`ok`/`warn`/`danger`/`info`), `onClick`, `loading`. Only real data — never placeholder numbers. |
| `Button` | `primary` (one per area), `secondary` (default), `ghost`, `danger`, `danger-solid`. Sizes `xs`–`lg`; `iconOnly`; `loading`. |
| `Badge` | Status, priority or a small category only. Tones: `ok`/`warn`/`danger`/`info`/`accent`/`secondary`/`neutral` + classification names. `dot` for status. |
| `SegmentedControl` | Switching filters/views inside a card: `options=[{ value, label, count? }]`. |
| `DataTable` | Every list of records. `columns=[{ key, label, render?, align?, sortable?, sortValue? }]`, `onRowClick` (keyboard accessible), `empty`, `maxHeight` for sticky header. `SimpleTable` wraps it. |
| `Tooltip` | Short hover/focus explanations. |
| `Modal` / `ConfirmDialog` / `useConfirm` | Dialogs. Use `ConfirmDialog` instead of `window.confirm` for destructive actions. |
| `Skeleton`, `SkeletonText`, `StatCardSkeleton`, `CardSkeleton`, `TableSkeleton`, `LoadingState` | Loading states. Prefer skeletons shaped like the content. |
| `EmptyState`, `ErrorBanner` | Empty and error states (with a retry action when possible). |
| Forms | `.field` on inputs/selects/textareas, `.label` on labels, `.eyebrow` for small section labels, `.code-block` for JSON/logs. |

## 5. Motion (`src/components/ui/motion.js`)
- Use the shared presets (`pageTransition`, `fadeUp`, `popover`, `dialog`, `backdrop`, `drawerLeft`); durations 150–320 ms, ease-out.
- Animate opacity and transform only. No bouncing, no infinite decorative loops (the health pulse and skeleton shimmer are the only loops).
- Reduced motion is honoured globally via `<MotionConfig reducedMotion="user">` and CSS; don't bypass it.

## 6. Navigation and shell
- Sidebar groups and labels live in `src/config/navigation.js`; visibility is still decided by each role's `allowedTabs` in `roleConfig.js`.
- The top bar shows breadcrumbs (portal › section › page), backend health and the user menu. Don't repeat the page title in a hero banner.

## 7. Copy
- Sentence case for titles, labels and buttons. Plain verbs: Analyse, Approve, Reject, Upload, Search.
- Explain technical features in user terms: "Human approval required" not "HITL"; "Knowledge base" not "RAG".
- No emojis, exclamation marks or hype words ("elite", "supercharge", "magic").

## 8. Never
- Raw palette colours or hex values in workspace pages; `animate-bounce`/`animate-ping`.
- Decorative badges or icons in coloured circles without meaning.
- Fabricated metrics, sample numbers or fake trends — every figure must come from the API.
- Third-party brand names, logos or brand colours (including the hackathon host's) as our branding.

## Checklist before handing off
`npm run build` and `npm test` pass in `code/src/frontend`, and:
`grep -nE "slate-|indigo-|violet-|purple-|fuchsia-|sky-|rose-|amber-|emerald-|#[0-9A-Fa-f]{6}" <changed workspace files>` returns nothing unexpected.
