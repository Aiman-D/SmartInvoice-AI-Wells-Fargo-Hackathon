import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { ROLES, ROLE_ORDER } from '../../config/roleConfig';
import { rememberRoleRequest } from '../../lib/roleRequest';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

export function AuthModal({ forceOpen = false }) {
  const {
    authModalOpen,
    setAuthModalOpen,
    setUser,
    mockMode,
    addToast,
    domainConfig,
  } = useApp();
  const [mode, setMode] = useState('login');
  const [selectedRole, setSelectedRole] = useState('user');
  const [inviteCode, setInviteCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authModalOpen) {
      setPassword('');
      setInviteCode('');
      setError('');
    }
  }, [authModalOpen]);

  const isOpen = forceOpen || authModalOpen;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res =
        mode === 'login'
          ? await api.login({ email: email.trim(), password, mockMode })
          : await api.register({
              name: name.trim(),
              email: email.trim(),
              password,
              role: selectedRole,
              invite_code: inviteCode.trim(),
              mockMode,
            });
      setUser(res.user);
      setAuthModalOpen(false);
      setPassword('');
      setInviteCode('');
      if (mode === 'register' && res.user?.requested_role) {
        rememberRoleRequest(res.user.email, res.user.requested_role);
        addToast(
          `Account created as ${ROLES[res.user.role]?.label || res.user.role}. ${ROLES[res.user.requested_role]?.label || res.user.requested_role} access requested.`,
          'info'
        );
      } else {
        addToast(`Signed in as ${res.user.name} (${ROLES[res.user.role]?.label || res.user.role})`, 'success');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const inputClass = 'field';

  return (
    <Modal
      open={isOpen}
      onClose={forceOpen ? undefined : () => setAuthModalOpen(false)}
      title={mode === 'login' ? `Sign in to ${domainConfig.appName}` : 'Create an account'}
      subtitle={mode === 'login' ? 'Your role comes from your account. To pick a role, create an account.' : 'Select your RBAC role and register'}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <>
              <div>
                <label className="label">Role (RBAC)</label>
                <select
                  className={inputClass}
                  value={selectedRole}
                  onChange={(e) => {
                    setSelectedRole(e.target.value);
                    if (e.target.value === 'user') setInviteCode('');
                  }}
                >
                  {ROLE_ORDER.map((rk) => (
                    <option key={rk} value={rk}>
                      {ROLES[rk].label} ({ROLES[rk].portalTitle})
                    </option>
                  ))}
                </select>
              </div>
              {selectedRole !== 'user' && (
                <div>
                  <label className="label">Invite code (optional)</label>
                  <input
                    type="password"
                    className={inputClass}
                    placeholder="Leave blank to request Admin approval"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                  />
                </div>
              )}
              <div>
                <label className="label">Full name</label>
                <input
                  required
                  className={inputClass}
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              {selectedRole !== 'user' && (
                <p className="rounded-lg border border-line bg-subtle px-3 py-2 text-2xs text-ink-3">
                  With a valid invite code you get {ROLES[selectedRole].label} right away. Without one, you start as AP Processor until an Auditor / Admin
                  approves the request.
                </p>
              )}
            </>
          )}
          <div>
            <label className="label">Email</label>
            <input
              type="email"
              required
              placeholder="name@company.com"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Password</label>
            <input
              type="password"
              required
              placeholder="Enter password"
              className={inputClass}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" loading={loading}>
            <ShieldCheck className="h-4 w-4" />
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        {mode === 'login' && (
          <div className="rounded-lg border border-line bg-subtle px-3 py-2 text-2xs text-ink-2">
            <p className="font-medium text-ink">Demo accounts</p>
            <ul className="mt-1 space-y-0.5">
              {ROLE_ORDER.map((rk) => (
                <li key={rk} className="flex justify-between gap-3">
                  <span className="font-mono">{rk}@demo.dev</span>
                  <span>{ROLES[rk].label}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-center text-xs text-ink-3">
          {mode === 'login' ? "Don't have an account? " : 'Already registered? '}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError('');
            }}
            className="font-medium text-accent hover:text-accent-hover"
          >
            {mode === 'login' ? 'Create one' : 'Sign in'}
          </button>
        </p>
      </div>
    </Modal>
  );
}
