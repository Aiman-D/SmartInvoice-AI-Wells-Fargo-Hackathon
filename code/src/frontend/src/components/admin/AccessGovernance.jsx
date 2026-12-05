import React from 'react';
import { motion } from 'framer-motion';
import { UserPlus, Check, AlertOctagon, HelpCircle, Lock } from 'lucide-react';
import { ROLES, ROLE_ORDER } from '../../config/roleConfig';
import { Button } from '../ui/Button';
import { EASE_OUT } from '../ui/motion';
import { relativeTime } from '../invoice/shared';
import { fourEyes, pendingRequests } from './adminModel';

const ROLE_FILL = { user: 'bg-secondary', company: 'bg-accent', admin: 'bg-navy-800' };

function Eyebrow({ children, id }) {
  return (
    <h3 id={id} className="text-2xs font-semibold uppercase tracking-[0.12em] text-ink-3">
      {children}
    </h3>
  );
}

const POLICY = [
  'Whoever prepared a case cannot approve or override it.',
  'Whoever last overrode a case to Authorised cannot approve it.',
  'Overrides need a written note, and so does approving a case held as an exception.',
  'Only Approvers and Auditor / Admins can decide; the server checks the role on every request.',
];

const EYES = {
  separated: { label: 'Separated', Icon: Check, cls: 'text-ok' },
  conflict: { label: 'Same person', Icon: AlertOctagon, cls: 'text-danger' },
  unverified: { label: 'Unverified', Icon: HelpCircle, cls: 'text-warn' },
};

const Who = ({ v }) => (v ? <span className="truncate font-mono text-ink">{v}</span> : <span className="italic text-ink-3">Not recorded</span>);

// Users and roles (with the existing role controls), pending requests, maker-checker policy and the four-eyes record.
export function AccessGovernance({ users, me, updatingEmail, onRoleChange, cases, onOpenCase }) {
  const requests = pendingRequests(users);
  const byRole = ROLE_ORDER.map((r) => ({ r, n: users.filter((u) => u.role === r).length }));
  const eyes = fourEyes(cases);
  const conflicts = eyes.filter((e) => e.state === 'conflict').length;
  const unverified = eyes.filter((e) => e.state === 'unverified').length;

  return (
    <section aria-labelledby="governance-title" id="governance" className="scroll-mt-24">
      <h2 id="governance-title" className="font-editorial text-[26px] leading-tight text-ink">
        Governance &amp; access
      </h2>
      <p className="mt-1 text-xs text-ink-3">Who can do what, who asked for more, and whether approvals kept two people involved.</p>

      {/* role composition */}
      <div className="mt-6">
        <div className="flex items-baseline justify-between gap-3">
          <Eyebrow>Accounts by role</Eyebrow>
          <span className="font-editorial text-lg text-ink">
            {users.length} account{users.length === 1 ? '' : 's'}
          </span>
        </div>
        <div
          className="mt-2 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-subtle"
          role="img"
          aria-label={byRole.map((x) => `${ROLES[x.r].label} ${x.n}`).join(', ')}
        >
          {byRole
            .filter((x) => x.n)
            .map((x, i) => (
              <motion.span
                key={x.r}
                className={`h-full ${ROLE_FILL[x.r]}`}
                style={{ flexBasis: 0 }}
                initial={{ flexGrow: 0 }}
                animate={{ flexGrow: x.n }}
                transition={{ duration: 0.6, delay: i * 0.05, ease: EASE_OUT }}
                title={`${ROLES[x.r].label}: ${x.n}`}
              />
            ))}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs text-ink-2">
          {byRole.map((x) => (
            <li key={x.r} className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${ROLE_FILL[x.r]}`} aria-hidden="true" />
              {ROLES[x.r].label} <span className="font-mono font-medium text-ink">{x.n}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* pending requests */}
      <div className="mt-6" aria-labelledby="requests-title">
        <Eyebrow id="requests-title">Role requests awaiting approval · {requests.length}</Eyebrow>
        {requests.length ? (
          <ul className="mt-2 space-y-2">
            {requests.map((u) => (
              <li key={u.email} className="flex flex-wrap items-center gap-3 rounded-lg border border-warn/35 bg-warn-soft/60 px-3.5 py-2.5">
                <UserPlus className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-ink">{u.name}</div>
                  <div className="truncate text-2xs text-ink-3">
                    <span className="font-mono">{u.email}</span> · {ROLES[u.role]?.label || u.role} →{' '}
                    <span className="font-semibold text-ink-2">{ROLES[u.requested_role]?.label || u.requested_role}</span>
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={updatingEmail === u.email}
                  loading={updatingEmail === u.email}
                  onClick={() => onRoleChange(u.email, u.requested_role)}
                  title={`Approve pending request for ${ROLES[u.requested_role]?.label || u.requested_role}`}
                >
                  Approve {ROLES[u.requested_role]?.label || u.requested_role}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-ink-3">No pending role requests.</p>
        )}
      </div>

      {/* register */}
      <div className="mt-6">
        <Eyebrow>Access register</Eyebrow>
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {users.map((u) => {
            const self = u.email === me;
            return (
              <li key={u.email} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_8rem_11rem]">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                    <span className="truncate">{u.name}</span>
                    {self && <span className="rounded bg-subtle px-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-3">you</span>}
                  </div>
                  <div className="truncate font-mono text-2xs text-ink-3">{u.email}</div>
                </div>
                <div className="hidden truncate text-xs text-ink-2 sm:block">{u.org || '—'}</div>
                <div className="flex items-center justify-end gap-1.5">
                  {self && <Lock className="h-3 w-3 text-ink-3" aria-label="You cannot change your own role" />}
                  <select
                    aria-label={`Change role for ${u.email}`}
                    value={u.role}
                    disabled={updatingEmail === u.email || self}
                    title={self ? 'You cannot change your own role' : undefined}
                    onChange={(e) => onRoleChange(u.email, e.target.value)}
                    className="h-8 w-full max-w-[10rem] rounded-md border border-line-strong bg-surface px-2 text-xs text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60"
                  >
                    {ROLE_ORDER.map((rk) => (
                      <option key={rk} value={rk}>
                        {ROLES[rk].label}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            );
          })}
        </ul>
        {!users.length && <p className="mt-2 text-xs text-ink-3">No users were returned.</p>}
      </div>

      {/* maker-checker */}
      <div className="mt-7 grid gap-6 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div>
          <Eyebrow>Maker-checker policy</Eyebrow>
          <ol className="mt-2 space-y-1.5 text-xs leading-relaxed text-ink-2">
            {POLICY.map((p, i) => (
              <li key={i} className="flex gap-2">
                <span className="font-editorial text-sm italic text-ink-3">{i + 1}.</span>
                {p}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-2xs text-ink-3">Enforced by the server on every decision; the interface only explains it.</p>
        </div>
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Eyebrow>Four-eyes record · human approvals</Eyebrow>
            <span className={`text-2xs ${conflicts ? 'font-semibold text-danger' : 'text-ink-3'}`}>
              {eyes.length
                ? conflicts
                  ? `${conflicts} with the same person`
                  : unverified
                    ? `${eyes.length - unverified} separated · ${unverified} unverified`
                    : `all ${eyes.length} separated`
                : ''}
            </span>
          </div>
          {eyes.length ? (
            <ul className="mt-2 divide-y divide-dotted divide-line-strong border-t border-ink/70">
              {eyes.map((e) => {
                const st = EYES[e.state];
                return (
                  <li
                    key={e.id}
                    className="grid grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2 text-xs [&_.truncate]:whitespace-normal [&_.truncate]:break-all"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenCase(e.id)}
                      className="justify-self-start rounded font-mono font-medium text-accent hover:underline focus-ring"
                    >
                      {e.id}
                    </button>
                    <span className="min-w-0 text-2xs leading-relaxed text-ink-3">
                      <span className="flex gap-1">
                        prepared <Who v={e.preparer} />
                      </span>
                      <span className="flex gap-1">
                        approved <Who v={e.approver} />
                      </span>
                    </span>
                    <span className={`inline-flex items-center gap-1 text-2xs font-semibold ${st.cls}`} title={e.ts ? `Approved ${relativeTime(e.ts)}` : ''}>
                      <st.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {st.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-ink-3">No case has been approved by a person yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
