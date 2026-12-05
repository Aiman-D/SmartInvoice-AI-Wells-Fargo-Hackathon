declare module '../../context/AppContext' {
  export interface UserInfo {
    email: string;
    name: string;
    role: 'user' | 'company' | 'admin' | string;
    org?: string;
    status?: string;
  }

  export interface HealthState {
    connected: boolean;
    checking: boolean;
    latencyMs: number | null;
    aiProvider: string;
    uptime: number;
    allowDemoRoleSwitch: boolean;
    features?: Record<string, boolean>;
  }

  export interface RoleConfig {
    key: 'user' | 'company' | 'admin';
    label: string;
    portalTitle: string;
    subtitle: string;
    demoEmail: string;
    demoName: string;
    demoOrg: string;
    accent: string;
    homeTab: string;
    allowedTabs: string[];
  }

  export interface AppContextValue {
    mockMode: boolean;
    setMockMode: (v: boolean) => void;
    toggleMockMode: () => void;
    health: HealthState;
    checkHealth: () => Promise<void>;
    domainConfig: Record<string, any>;
    toasts: Array<{ id: string; message: string; type: string }>;
    addToast: (message: string, type?: string) => void;
    dismissToast: (id: string) => void;
    activeTab: string;
    setActiveTab: (tab: string) => void;
    user: UserInfo | null;
    setUser: (u: UserInfo | null) => void;
    logout: () => void;
    authModalOpen: boolean;
    setAuthModalOpen: (open: boolean) => void;
    authPrefillEmail: string;
    openLoginForRole: (roleKey?: string) => void;
    activeRole: 'user' | 'company' | 'admin';
    roleConfig: RoleConfig;
    switchDemoRole: (roleKey: 'user' | 'company' | 'admin') => Promise<boolean>;
    showLanding: boolean;
    setShowLanding: (show: boolean) => void;
    enterWorkspace: () => void;
    exitToLanding: () => void;
  }

  export function useApp(): AppContextValue;
}

declare module '../context/AppContext' {
  export * from '../../context/AppContext';
}

declare module '../../config/roleConfig' {
  import type { RoleConfig } from '../../context/AppContext';
  export const ROLES: Record<'user' | 'company' | 'admin', RoleConfig>;
  export const ROLE_ORDER: Array<'user' | 'company' | 'admin'>;
  export const DEFAULT_ROLE: 'user' | 'company' | 'admin';
}

declare module '../../lib/api' {
  import type { UserInfo } from '../../context/AppContext';
  export function getAuthToken(): string;
  export function setAuthToken(token: string): void;
  export const api: {
    health: () => Promise<Record<string, any>>;
    login: (payload: { email: string; password: string; mockMode?: boolean }) => Promise<{ access_token: string; user: UserInfo }>;
    register: (payload: { name: string; email: string; password: string; org?: string; mockMode?: boolean }) => Promise<{ access_token: string; user: UserInfo }>;
    me: (opts?: { mockMode?: boolean }) => Promise<UserInfo | null>;
    demoSwitchRole: (role: string, opts?: { mockMode?: boolean }) => Promise<{ access_token: string | null; user: UserInfo; offline?: boolean }>;
    getUsers: (opts?: { mockMode?: boolean }) => Promise<UserInfo[]>;
    updateUserRole: (email: string, role: string, opts?: { mockMode?: boolean }) => Promise<UserInfo>;
  };
}

declare module '../../lib/invoiceApi' {
  export const invoiceApi: {
    samples: () => Promise<any[]>;
    cases: (status?: string) => Promise<any[]>;
    dashboard: () => Promise<{ total?: number; stp_rate?: number; exception_queue?: number; avg_confidence?: number }>;
    opsArchitecture: () => Promise<{ settings?: { confidence_threshold?: number } }>;
  };
}

declare module '../lib/invoiceApi' {
  export * from '../../lib/invoiceApi';
}
