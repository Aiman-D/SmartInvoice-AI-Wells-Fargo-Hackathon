import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { pathFor, tabFor } from '../config/routes';
import { api, getAuthToken, setAuthToken } from '../lib/api';
import { DOMAIN_PRESETS, DEFAULT_PRESET_KEY } from '../config/domainConfig';
import { FEATURES } from '../config/features';
import { ROLES, DEFAULT_ROLE } from '../config/roleConfig';

const AppContext = createContext(/** @type {any} */ (null));

export function AppProvider({ children }) {
  const [mockMode, setMockMode] = useState(
    () => FEATURES.OFFLINE_DEMO && import.meta.env.VITE_DEFAULT_MOCK === 'true'
  );
  const [health, setHealth] = useState({
    connected: false,
    checking: true,
    latencyMs: null,
    aiProvider: 'unknown',
    uptime: 0,
    allowDemoRoleSwitch: true,
  });
  const [toasts, setToasts] = useState([]);

  // RBAC Portal State
  const [activeRole, setActiveRole] = useState(DEFAULT_ROLE);
  const roleConfig = ROLES[activeRole] || ROLES.company;

  // The URL is the source of truth for which page is open
  const location = useLocation();
  const navigate = useNavigate();
  const activeTab = tabFor(location.pathname);
  const setActiveTab = useCallback((tab, id) => navigate(pathFor(tab, id)), [navigate]);

  // Protected pages wait for the stored session to be checked before redirecting to /login
  const [authReady, setAuthReady] = useState(!FEATURES.AUTH);
  const returnTo = useRef('');
  useEffect(() => {
    if (location.state?.from) returnTo.current = location.state.from;
  }, [location.state]);

  // Auth User State (null until verified via /auth/me, /auth/login, or /auth/register)
  const [user, setUser] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPrefillEmail, setAuthPrefillEmail] = useState('');

  const domainConfig = DOMAIN_PRESETS[DEFAULT_PRESET_KEY];

  const addToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const checkHealth = useCallback(async () => {
    try {
      const res = await api.health();
      setHealth({
        connected: true,
        checking: false,
        latencyMs: res.latencyMs,
        aiProvider: res.ai_provider,
        uptime: res.uptime_seconds,
        allowDemoRoleSwitch: res.allow_demo_role_switch !== false,
      });
    } catch {
      setHealth((prev) => ({
        ...prev,
        connected: false,
        checking: false,
        latencyMs: null,
        aiProvider: 'offline',
      }));
    }
  }, []);

  useEffect(() => {
    checkHealth();
    const timer = setInterval(checkHealth, 15000);
    return () => clearInterval(timer);
  }, [checkHealth]);

  // On startup: restore real JWT session via /auth/me; never auto-login without credentials
  useEffect(() => {
    if (!FEATURES.AUTH) return;
    let active = true;

    const initSession = async () => {
      if (!getAuthToken()) {
        if (active) setUser(null);
        return;
      }
      try {
        const existing = await api.me({ mockMode });
        if (active && existing) {
          setUser(existing);
          if (ROLES[existing.role]) setActiveRole(existing.role);
        }
      } catch {
        setAuthToken('');
        if (active) setUser(null);
      }
    };

    initSession().finally(() => {
      if (active) setAuthReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const openLoginForRole = useCallback((roleKey = '') => {
    if (roleKey && ROLES[roleKey]) {
      setAuthPrefillEmail(ROLES[roleKey].demoEmail);
    }
    setAuthModalOpen(true);
  }, []);

  const switchDemoRole = useCallback(
    async (nextRole) => {
      if (!ROLES[nextRole]) return;
      try {
        const res = await api.demoSwitchRole(nextRole, { mockMode });
        const nextUser = res?.user;
        if (!nextUser) return false;
        setUser(nextUser);
        setActiveRole(nextRole);
        addToast(
          res.offline
            ? `Switched to ${ROLES[nextRole].portalTitle} (Offline Mock)`
            : `Switched to ${ROLES[nextRole].portalTitle} (${nextUser.email})`,
          'info'
        );
        return true;
      } catch (e) {
        if (e?.status === 403 || e?.status === 401) {
          addToast(
            `Demo role switching is disabled on this server — sign in as ${ROLES[nextRole].label} to switch portals.`,
            'warning'
          );
          openLoginForRole(nextRole);
        } else {
          addToast(`Role switch failed: ${e?.message || 'Unknown error'}`, 'error');
        }
        return false;
      }
    },
    [mockMode, addToast, openLoginForRole]
  );

  const handleSetUser = useCallback((u) => {
    setUser(u);
    if (u?.role && ROLES[u.role]) setActiveRole(u.role);
  }, []);

  const logout = useCallback(() => {
    setAuthToken('');
    setUser(null);
    returnTo.current = '';
    navigate('/');
    addToast('Signed out', 'info');
  }, [addToast, navigate]);

  const enterWorkspace = useCallback(() => {
    const target = returnTo.current || pathFor('invoice-dashboard');
    returnTo.current = '';
    navigate(target);
  }, [navigate]);

  const exitToLanding = useCallback(() => {
    navigate('/');
  }, [navigate]);

  const toggleMockMode = useCallback(() => {
    setMockMode((prev) => {
      const next = !prev;
      addToast(
        next
          ? 'Mock Mode ON — 100% fail-safe demo data active'
          : 'Live API Mode ON — connecting to FastAPI backend',
        next ? 'warning' : 'success'
      );
      return next;
    });
  }, [addToast]);

  return (
    <AppContext.Provider
      value={{
        mockMode,
        setMockMode,
        toggleMockMode,
        health,
        checkHealth,
        domainConfig,
        toasts,
        addToast,
        dismissToast,
        activeTab,
        setActiveTab,
        user,
        setUser: handleSetUser,
        logout,
        authModalOpen,
        setAuthModalOpen,
        authPrefillEmail,
        openLoginForRole,
        activeRole,
        roleConfig,
        switchDemoRole,
        authReady,
        enterWorkspace,
        exitToLanding,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
