import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X, ShieldCheck, User, Building2, Shield, Eye, EyeOff, ArrowRight, LogOut } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { ROLES, ROLE_ORDER } from '../../config/roleConfig';
import { DEMO_ACCOUNTS } from '../../config/demoAccounts';
import type { AuthMode } from './Navbar';

interface AuthModalProps {
  onModeChange: (mode: 'login' | 'register') => void;
  open: boolean;
  initialMode: AuthMode;
  onClose: () => void;
}

type RoleKey = 'user' | 'company' | 'admin';

const ROLE_ICONS: Record<RoleKey, React.ComponentType<{ className?: string }>> = {
  user: User,
  company: Building2,
  admin: Shield,
};

const ROLE_ICON_TONE: Record<RoleKey, string> = {
  user: 'text-sky-700',
  company: 'text-emerald-700',
  admin: 'text-rose-700',
};

export const AuthModal: React.FC<AuthModalProps> = ({ open, initialMode, onClose, onModeChange }) => {
  const prefersReducedMotion = useReducedMotion();
  const { user, roleConfig, setUser, enterWorkspace, logout, mockMode, addToast } = useApp();

  const normalizeMode = (m: AuthMode): 'login' | 'register' =>
    m === 'register' ? 'register' : 'login';

  const [mode, setMode] = useState<'login' | 'register'>(() => normalizeMode(initialMode));
  const [selectedRole, setSelectedRole] = useState<RoleKey>('user');
  const [inviteCode, setInviteCode] = useState('');
  const [name, setName] = useState('');
  const [org, setOrg] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setMode(normalizeMode(initialMode));
      setPassword('');
      setConfirmPassword('');
      setInviteCode('');
      setError('');
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    onModeChange(nextMode);
    setPassword('');
    setConfirmPassword('');
    setInviteCode('');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Please enter your email address.');
      return;
    }

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setError('Full name must be at least 2 characters.');
        return;
      }
      if (password.length < 4) {
        setError('Password must be at least 4 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email: cleanEmail, password, mockMode })
          : await api.register({
              name: name.trim(),
              email: cleanEmail,
              password,
              org: org.trim(),
              role: selectedRole,
              invite_code: inviteCode.trim(),
              mockMode,
            });
      setUser(res.user);
      setPassword('');
      setConfirmPassword('');
      setInviteCode('');

      const roleKey = res.user?.role as RoleKey;
      const roleLabel = ROLES[roleKey]?.label || res.user?.role;
      if (mode === 'register' && res.user?.requested_role) {
        const reqLabel = ROLES[res.user.requested_role as RoleKey]?.label || res.user.requested_role;
        addToast(`Account created as ${roleLabel}. ${reqLabel} access requested — pending Admin approval.`, 'info');
      } else {
        addToast(`Signed in as ${res.user.name} (${roleLabel})`, 'success');
      }

      onClose();
      enterWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const selectedMeta = ROLES[selectedRole];

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="landing-auth-title"
        >
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/30 backdrop-blur-sm"
          />

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={`glass-light relative z-10 my-auto w-full rounded-3xl border border-white/90 p-6 ring-1 ring-slate-900/[0.08] ${
              mode === 'register' ? 'max-w-lg' : 'max-w-md'
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                  SmartInvoice AI
                </p>
                <h2 id="landing-auth-title" className="font-editorial mt-1 text-2xl text-slate-950">
                  {mode === 'login' ? 'Sign in' : 'Create an account'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {mode === 'login'
                    ? 'Your workspace and dashboard are determined by your verified account.'
                    : 'Choose your RBAC role and register with your work email.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {user && (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-sky-700/20 bg-sky-50/80 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    Signed in as {user.name}
                  </p>
                  <p className="truncate text-[11px] text-slate-600">
                    {user.email} · {roleConfig.label}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => logout()}
                    title="Sign out"
                    aria-label="Sign out"
                    className="rounded-full p-1.5 text-slate-500 transition-colors hover:bg-white hover:text-slate-900"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      enterWorkspace();
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-slate-800"
                  >
                    <span>Continue</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Mode Switcher */}
            <div className="mt-5 grid grid-cols-2 gap-1 rounded-full border border-slate-900/10 bg-white/70 p-1">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`rounded-full py-1.5 text-xs font-medium transition-all ${
                  mode === 'login'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`rounded-full py-1.5 text-xs font-medium transition-all ${
                  mode === 'register'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              {mode === 'login' && (
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-slate-700">Autofill demo account</span>
                  <div className="grid grid-cols-3 gap-2">
                    {(ROLE_ORDER as RoleKey[]).map((rk) => {
                      const Icon = ROLE_ICONS[rk];
                      const demo = DEMO_ACCOUNTS[rk];
                      const active = email === demo.email && password === demo.password;
                      return (
                        <button
                          key={rk}
                          type="button"
                          disabled={loading}
                          onClick={() => {
                            setEmail(demo.email);
                            setPassword(demo.password);
                            setError('');
                          }}
                          title={`Fill in ${demo.email}`}
                          className={`flex items-center justify-center gap-1.5 rounded-full border px-2 py-1.5 text-[11px] font-medium text-slate-800 transition-all ${
                            active
                              ? 'border-sky-600/40 bg-white shadow-sm ring-1 ring-sky-600/20'
                              : 'border-slate-900/10 bg-white/65 hover:bg-white'
                          }`}
                        >
                          <Icon className={`h-3.5 w-3.5 ${ROLE_ICON_TONE[rk]}`} />
                          <span className="truncate">{ROLES[rk].label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {mode === 'register' && (
                <>
                  {/* RBAC Role Selector (Sign Up only) */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-700">Role (RBAC)</span>
                      <span className="text-[11px] text-slate-400">{selectedMeta.portalTitle}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(ROLE_ORDER as RoleKey[]).map((rk) => {
                        const cfg = ROLES[rk];
                        const Icon = ROLE_ICONS[rk];
                        const active = selectedRole === rk;
                        return (
                          <button
                            key={rk}
                            type="button"
                            disabled={loading}
                            onClick={() => {
                              setSelectedRole(rk);
                              if (rk === 'user') setInviteCode('');
                            }}
                            className={`flex flex-col items-start gap-1 rounded-2xl border p-2.5 text-left transition-all ${
                              active
                                ? 'border-sky-600/40 bg-white shadow-sm ring-1 ring-sky-600/20'
                                : 'border-slate-900/10 bg-white/65 hover:bg-white'
                            }`}
                          >
                            <Icon className={`h-3.5 w-3.5 ${ROLE_ICON_TONE[rk]}`} />
                            <span className="text-xs font-semibold text-slate-900">{cfg.label}</span>
                            <span className="line-clamp-2 text-[10px] leading-snug text-slate-500">
                              {cfg.portalTitle}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 rounded-xl border border-slate-900/[0.06] bg-white/60 px-3 py-1.5 text-[11px] text-slate-600">
                      {selectedRole === 'user'
                        ? selectedMeta.subtitle
                        : `Starts as AP Processor until an Auditor / Admin approves ${selectedMeta.label} access (or enter an invite code below).`}
                    </p>
                  </div>

                  {selectedRole !== 'user' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="auth-invite">
                        Role invite code <span className="font-normal text-slate-400">(optional — leave blank to request approval)</span>
                      </label>
                      <input
                        id="auth-invite"
                        type="password"
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value)}
                        placeholder={`Enter ${selectedMeta.label} invite code if provided`}
                        className="w-full rounded-xl border border-slate-900/15 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/15"
                      />
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="auth-name">
                        Full name
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Full name"
                        className="w-full rounded-xl border border-slate-900/15 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/15"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="auth-org">
                        Department <span className="font-normal text-slate-400">(optional)</span>
                      </label>
                      <input
                        id="auth-org"
                        type="text"
                        maxLength={80}
                        autoComplete="organization"
                        value={org}
                        onChange={(e) => setOrg(e.target.value)}
                        placeholder="Accounts Payable"
                        className="w-full rounded-xl border border-slate-900/15 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/15"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="auth-email">
                  Work email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-xl border border-slate-900/15 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/15"
                />
              </div>

              <div className={mode === 'register' ? 'grid gap-3 sm:grid-cols-2' : ''}>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="auth-password">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'register' ? 4 : 3}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'Min 4 characters' : 'Enter password'}
                      className="w-full rounded-xl border border-slate-900/15 bg-white/90 px-3 py-2 pr-10 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="auth-confirm">
                      Confirm password
                    </label>
                    <input
                      id="auth-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={4}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full rounded-xl border border-slate-900/15 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/15"
                    />
                  </div>
                )}
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-600/25 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {loading
                    ? mode === 'login'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : mode === 'login'
                    ? 'Sign in'
                    : selectedRole === 'user' || inviteCode.trim()
                    ? `Create ${selectedMeta.label} account`
                    : `Register & request ${selectedMeta.label}`}
                </span>
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
