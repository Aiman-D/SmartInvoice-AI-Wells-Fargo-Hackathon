import React, { useEffect, useState } from 'react';
import { Clock, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ROLES } from '../../config/roleConfig';
import { roleRequestFor, forgetRoleRequest } from '../../lib/roleRequest';

// Persistent notice for an account that asked for Approver or Admin access at sign-up.
// Shown while the server still reports the base role; cleared once the role changes.
export function RoleRequestNotice() {
  const { user } = useApp();
  const [hidden, setHidden] = useState(false);
  const requested = roleRequestFor(user?.email);

  useEffect(() => {
    if (requested && user?.role && user.role !== 'user') forgetRoleRequest(user.email);
  }, [requested, user?.role, user?.email]);

  if (hidden || !requested || user?.role !== 'user') return null;
  const label = ROLES[requested]?.label || requested;
  const current = ROLES.user?.label || 'AP Processor';

  return (
    <div role="status" className="mb-6 flex items-start gap-3 rounded-lg border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-ink">
      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{label} access is pending Admin approval</p>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
          You signed up as {current}. An Auditor / Admin can approve the request in the Controls dashboard; sign out and back in once it is approved.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setHidden(true)}
        aria-label="Hide notice"
        className="-mr-1 rounded-md p-1 text-ink-3 hover:bg-surface hover:text-ink focus-ring"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
