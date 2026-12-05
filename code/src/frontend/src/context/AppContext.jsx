import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, getAuthToken, setAuthToken } from '../lib/api';
import { DOMAIN_PRESETS, DEFAULT_PRESET_KEY } from '../config/domainConfig';
import { FEATURES } from '../config/features';
import { ROLES, DEFAULT_ROLE } from '../config/roleConfig';

const AppContext = createContext(null);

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
    features: {},
  });
  const [toasts, setToasts] = useState([]);

  // RBAC Portal State
  const [activeRole, setActiveRole] = useState(DEFAULT_ROLE);
  const roleConfig = ROLES[activeRole] || ROLES.user;

  const [activeTab, setActiveTabState] = useState(
    FEATURES.RBAC_VIEWS ? ROLES[DEFAULT_ROLE].homeTab : 'processor-dashboard'
  );
  const [showLanding, setShowLanding] = useState(
    () => !(getAuthToken() && sessionStorage.getItem('smartinvoice_in_workspace') === '1')
  );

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

  const setActiveTab = useCallback(
    (nextTab) => {
      if (FEATURES.RBAC_VIEWS && !roleConfig.allowedTabs.includes(nextTab)) {
        addToast(`Access restricted: ${roleConfig.label} cannot open that view.`, 'warning');
        return;
      }
      setActiveTabState(nextTab);
    },
    [roleConfig, addToast]
  );

  useEffect(() => {
    if (FEATURES.RBAC_VIEWS && !roleConfig.allowedTabs.includes(activeTab)) {
      setActiveTabState(roleConfig.homeTab);
    }
  }, [activeRole, roleConfig, activeTab]);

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
        features: res.features || {},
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
          if (ROLES[existing.role]) {
            setActiveRole(existing.role);
            if (FEATURES.RBAC_VIEWS) setActiveTabState(ROLES[existing.role].homeTab);
          }
        }
      } catch {
        setAuthToken('');
        sessionStorage.removeItem('smartinvoice_in_workspace');
        if (active) {
          setUser(null);
          setShowLanding(true);
        }
      }
    };

    initSession();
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
      if (!ROLES[nextRole]) return false;
      try {
        const res = await api.demoSwitchRole(nextRole, { mockMode });
        if (res?.offline && !FEATURES.OFFLINE_DEMO) {
          addToast('Backend API is offline — start the server to sign in.', 'error');
          return false;
        }
        const nextUser = res?.user;
        if (!nextUser) return false;
        setUser(nextUser);
        setActiveRole(nextRole);
        if (FEATURES.RBAC_VIEWS) {
          setActiveTab(ROLES[nextRole].homeTab);
        }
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
    if (u?.role && ROLES[u.role]) {
      setActiveRole(u.role);
      if (FEATURES.RBAC_VIEWS) {
        setActiveTabState(ROLES[u.role].homeTab);
      }
    }
  }, []);

  const logout = useCallback(() => {
    setAuthToken('');
    sessionStorage.removeItem('smartinvoice_in_workspace');
    setUser(null);
    setShowLanding(true);
    addToast('Signed out', 'info');
  }, [addToast]);

  const enterWorkspace = useCallback(() => {
    sessionStorage.setItem('smartinvoice_in_workspace', '1');
    setShowLanding(false);
  }, []);

  const exitToLanding = useCallback(() => {
    sessionStorage.removeItem('smartinvoice_in_workspace');
    setShowLanding(true);
  }, []);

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
        showLanding,
        setShowLanding,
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
