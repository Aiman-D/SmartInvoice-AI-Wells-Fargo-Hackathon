import { MOCK_ITEMS, computeMockMetrics, buildLocalMockAnalysis } from './mockData';
import { scoreTransaction } from './fraudEngine';

// In Docker production build (VITE_API_URL=""), use same-origin relative /api & window.location WS.
// In local Vite dev (port 5173), default to http://localhost:8000.
const RAW_API_URL = import.meta.env.VITE_API_URL;
const API_BASE =
  RAW_API_URL !== undefined && RAW_API_URL !== ''
    ? RAW_API_URL.replace(/\/+$/, '')
    : import.meta.env.PROD
    ? ''
    : 'http://localhost:8000';

let localMockStore = [...MOCK_ITEMS];
let localMockUsers = [
  { email: 'user@demo.dev', name: 'Maya Lin', role: 'user', org: 'Facilities Operations', status: 'active' },
  { email: 'company@demo.dev', name: 'Jordan Vance', role: 'company', org: 'Accounts Payable', status: 'active' },
  { email: 'admin@demo.dev', name: 'Aiman Admin', role: 'admin', org: 'Finance Controls', status: 'active' },
];
// Offline demo session (the mock token is never stored, so this is the signed-in mock user).
let mockSession = null;
let localMockAudit = [
  { id: 'AUD-1001', category: 'rbac', severity: 'info', actor: 'admin@demo.dev', action: 'RBAC policy initialised (customer, fraud analyst, risk & compliance admin)', timestamp: '2026-11-27T08:00:00Z' },
  { id: 'AUD-1002', category: 'guardrail', severity: 'warning', actor: 'guardrail-shield', action: 'Redacted 2 PII items (card number, email) before sending an alert to the LLM', timestamp: '2026-11-27T08:42:00Z' },
  { id: 'AUD-1003', category: 'agent', severity: 'success', actor: 'company@demo.dev', action: 'Analyst approved agent action: hold wires on REC-1041 and open fraud case', timestamp: '2026-11-27T09:10:00Z' },
];

let localRagDocs = [
  {
    id: 'DOC-PLAYBOOK-01',
    title: 'Fraud Alert Triage & SLA Playbook',
    source: 'fraud_triage_playbook.md',
    chunk_count: 2,
    char_count: 640,
    preview: 'Alerts with a fraud risk score of 85 or above are critical and must be triaged within 15 minutes; scores 65 to 84 within 1 hour...',
    created_at: '2026-11-27T08:00:00Z',
  },
  {
    id: 'DOC-ATO-02',
    title: 'Account Takeover & Card Testing Response',
    source: 'ato_card_testing.md',
    chunk_count: 2,
    char_count: 560,
    preview: 'Account takeover pattern: repeated failed logins followed by a first-seen device, a new payee and an urgent high-value wire...',
    created_at: '2026-11-27T08:05:00Z',
  },
  {
    id: 'DOC-AML-03',
    title: 'Money Mule, Scam & SAR Filing Policy',
    source: 'aml_sar_policy.md',
    chunk_count: 2,
    char_count: 610,
    preview: 'Suspicious activity involving $5,000 or more requires a Suspicious Activity Report (SAR), filed within 30 days of initial detection...',
    created_at: '2026-11-27T08:10:00Z',
  },
  {
    id: 'DOC-FP-04',
    title: 'False Positive Handling & Customer Experience',
    source: 'false_positive_guide.md',
    chunk_count: 1,
    char_count: 400,
    preview: 'Target a false positive rate under 5% for holds. Before blocking, check travel notices, known devices and payee history...',
    created_at: '2026-11-27T08:15:00Z',
  },
];

export function getAuthToken() {
  const t = localStorage.getItem('hackathon_jwt') || '';
  if (t.startsWith('mock-jwt')) {
    localStorage.removeItem('hackathon_jwt');
    return '';
  }
  return t;
}

export function setAuthToken(token) {
  if (token) localStorage.setItem('hackathon_jwt', token);
  else localStorage.removeItem('hackathon_jwt');
}

export function getWsUrl(path = '/ws/live') {
  if (API_BASE) {
    return `${API_BASE.replace(/^http/, 'ws')}${path}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

function isNetworkError(err) {
  return !err || typeof err.status !== 'number';
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeout || 8000);
  const token = getAuthToken();
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const err = new Error(errBody.detail || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } catch (err) {
    if (typeof err?.status === 'number') throw err;
    const target = API_BASE || window.location.origin;
    throw new Error(`Cannot reach backend API (${target}). Start the backend server or enable Offline Demo mode.`);
  } finally {
    clearTimeout(timeout);
  }
}

export const api = {
  async health() {
    const t0 = performance.now();
    const data = await request('/api/health', { timeout: 3500 });
    return { ...data, latencyMs: Math.round(performance.now() - t0) };
  },

  // --- AUTH MODULE ---
  async login({ email, password, mockMode = false }) {
    if (mockMode) {
      // Offline demo: the role comes from the account, as it does on the server.
      const known = localMockUsers.find((u) => u.email === String(email).trim().toLowerCase());
      const user = known ? { ...known } : { email, name: String(email).split('@')[0], role: 'user', org: 'Workspace' };
      mockSession = user;
      const token = 'mock-jwt-token-demo';
      if (token && !token.startsWith('mock-jwt')) setAuthToken(token);
      return { access_token: token, user };
    }
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.access_token);
    return res;
  },

  async register({ name, email, password, org = '', role = 'user', invite_code = '', mockMode = false }) {
    if (mockMode) {
      const key = String(email).trim().toLowerCase();
      if (localMockUsers.some((u) => u.email === key)) throw new Error('Email already registered');
      // Same rule as the server: elevated roles start as 'user' with a pending request (no invite codes offline).
      const requested = ['company', 'admin'].includes(role) ? role : '';
      const user = { email: key, name, role: 'user', org: org || 'Workspace', status: 'active', requested_role: requested };
      localMockUsers = [...localMockUsers, user];
      mockSession = user;
      const token = 'mock-jwt-token-demo';
      if (token && !token.startsWith('mock-jwt')) setAuthToken(token);
      return { access_token: token, user };
    }
    const res = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name,
        email,
        password,
        role,
        ...(invite_code && invite_code.trim() ? { invite_code: invite_code.trim() } : {}),
        ...(org && org.trim() ? { org: org.trim() } : {}),
      }),
    });
    setAuthToken(res.access_token);
    return res;
  },

  async me({ mockMode = false } = {}) {
    if (mockMode) {
      return mockSession;
    }
    if (!getAuthToken()) return null;
    return request('/api/auth/me');
  },


  async demoSwitchRole(role, { mockMode = false } = {}) {
    const found = localMockUsers.find((u) => u.email === `${role}@demo.dev`) || {
      email: `${role}@demo.dev`,
      name: `Demo ${role}`,
      role,
      org: role === 'company' ? 'Accounts Payable' : role === 'admin' ? 'Finance Controls' : 'Facilities Operations',
    };
    if (mockMode) {
      return { access_token: null, user: found, offline: true };
    }
    try {
      const res = await request('/api/auth/demo-switch', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setAuthToken(res.access_token);
      return res;
    } catch (e) {
      // NEVER swallow HTTP 401/403/etc. or store a fake JWT that the backend will reject!
      if (!isNetworkError(e)) throw e;
      return { access_token: null, user: found, offline: true };
    }
  },

  async getUsers({ mockMode = false } = {}) {
    if (mockMode) return localMockUsers;
    return request('/api/auth/users');
  },

  async updateUserRole(email, role, { mockMode = false } = {}) {
    if (mockMode) {
      localMockUsers = localMockUsers.map((u) => (u.email === email ? { ...u, role, requested_role: '' } : u));
      localMockAudit = [
        { id: `AUD-${Math.floor(2000 + Math.random() * 7000)}`, category: 'rbac', severity: 'warning', actor: 'admin@demo.dev', action: `Changed ${email} role -> ${role}`, timestamp: new Date().toISOString() },
        ...localMockAudit,
      ];
      return localMockUsers.find((u) => u.email === email);
    }
    return request(`/api/auth/users/${encodeURIComponent(email)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  async getAdminOverview({ mockMode = false } = {}) {
    const localOverview = () => ({
      authorized_as: 'admin@demo.dev',
      role: 'admin',
      total_users: localMockUsers.length,
      users_by_role: {
        user: localMockUsers.filter((u) => u.role === 'user').length,
        company: localMockUsers.filter((u) => u.role === 'company').length,
        admin: localMockUsers.filter((u) => u.role === 'admin').length,
      },
      total_records: localMockStore.length,
      flagged_records: localMockStore.filter((i) => i.status === 'flagged' || i.priority === 'critical').length,
      ai_provider: 'offline-mock',
      audit_events: localMockAudit,
    });
    if (mockMode) return localOverview();
    try {
      return await request('/api/admin/overview');
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      return localOverview();
    }
  },

  async testRbacEndpoint(path = '/api/admin/overview') {
    const token = getAuthToken();
    const res = await fetch(`${API_BASE}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, body };
  },

  // --- FRAUD SCORING (explainable rules engine; offline mirror in fraudEngine.js) ---
  async scoreTransaction(features, { mockMode = false } = {}) {
    if (mockMode) return { ...scoreTransaction(features), offline: true };
    try {
      return await request('/api/fraud/score', { method: 'POST', body: JSON.stringify({ features }) });
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      return { ...scoreTransaction(features), offline: true };
    }
  },

  async explainItem(item, { mockMode = false } = {}) {
    const local = () => {
      const features = item?.metadata?.features;
      if (!features) return null;
      return { item_id: item.id, stored_score: item.score, ...scoreTransaction(features), offline: true };
    };
    if (mockMode) return local();
    try {
      return await request(`/api/fraud/explain/${encodeURIComponent(item.id)}`);
    } catch (e) {
      if (e?.status === 422 || e?.status === 404) return local();
      if (!isNetworkError(e)) throw e;
      return local();
    }
  },

  // Batch scoring and model performance need the API (no offline mirror for feature derivation).
  async scoreBatch({ file = null, useSample = false, mapping = null, threshold = 40 } = {}) {
    const form = new FormData();
    if (file) form.append('file', file);
    form.append('use_sample', useSample ? 'true' : 'false');
    form.append('threshold', String(threshold));
    if (mapping) form.append('mapping', JSON.stringify(mapping));
    try {
      return await request('/api/fraud/batch', { method: 'POST', body: form, timeout: 60000 });
    } catch (e) {
      if (isNetworkError(e)) throw new Error('Batch scoring needs the API. Start the backend and turn off Offline demo.');
      throw e;
    }
  },

  async fraudPerformance(threshold = 40) {
    try {
      return await request(`/api/fraud/performance?threshold=${threshold}`, { timeout: 30000 });
    } catch (e) {
      if (isNetworkError(e)) return null;
      throw e;
    }
  },

  sampleCsvUrl() {
    return `${API_BASE}/api/fraud/sample.csv`;
  },

  // --- ITEMS / CRUD ---
  async getItems({ mockMode = false, search = '', status = 'all', priority = 'all', submittedBy = '' } = {}) {
    const filterLocal = (arr) =>
      arr.filter((i) => {
        const matchSearch =
          !search ||
          i.title.toLowerCase().includes(search.toLowerCase()) ||
          i.summary.toLowerCase().includes(search.toLowerCase()) ||
          i.category.toLowerCase().includes(search.toLowerCase());
        const matchStatus = status === 'all' || i.status === status;
        const matchPriority = priority === 'all' || i.priority === priority;
        const matchOwner = !submittedBy || (i.submitted_by || '').toLowerCase() === submittedBy.toLowerCase();
        return matchSearch && matchStatus && matchPriority && matchOwner;
      });

    if (mockMode) return filterLocal(localMockStore);
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (status !== 'all') params.set('status', status);
      if (priority !== 'all') params.set('priority', priority);
      if (submittedBy) params.set('submitted_by', submittedBy);
      return await request(`/api/items?${params.toString()}`);
    } catch {
      return filterLocal(localMockStore);
    }
  },

  async createItem(payload, { mockMode = false } = {}) {
    if (mockMode) {
      const item = {
        ...payload,
        id: `REC-${Math.floor(2000 + Math.random() * 7999)}`,
        created_at: new Date().toISOString(),
      };
      localMockStore = [item, ...localMockStore];
      return item;
    }
    return request('/api/items', { method: 'POST', body: JSON.stringify(payload) });
  },

  async updateItem(id, patch, { mockMode = false } = {}) {
    if (mockMode) {
      localMockStore = localMockStore.map((i) => (i.id === id ? { ...i, ...patch } : i));
      return localMockStore.find((i) => i.id === id);
    }
    return request(`/api/items/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
  },

  async deleteItem(id, { mockMode = false } = {}) {
    if (mockMode) {
      localMockStore = localMockStore.filter((i) => i.id !== id);
      return { deleted: true, id };
    }
    return request(`/api/items/${id}`, { method: 'DELETE' });
  },

  async resetDemoData({ mockMode = false } = {}) {
    localMockStore = [...MOCK_ITEMS];
    if (mockMode) return localMockStore;
    return request('/api/items/reset', { method: 'POST' });
  },

  async getMetrics({ mockMode = false } = {}) {
    if (mockMode) return computeMockMetrics(localMockStore);
    try {
      return await request('/api/metrics');
    } catch {
      return computeMockMetrics(localMockStore);
    }
  },

  async uploadFile(file, { mockMode = false } = {}) {
    if (mockMode) {
      const text = await file.text();
      return {
        filename: file.name,
        bytes: file.size,
        imported_count: 0,
        preview_text: text.slice(0, 4000),
        items: [],
      };
    }
    const fd = new FormData();
    fd.append('file', file);
    return request('/api/upload', { method: 'POST', body: fd });
  },

  // --- RAG MODULE ---
  async getRagDocs({ mockMode = false } = {}) {
    if (mockMode) return localRagDocs;
    try {
      return await request('/api/rag/docs');
    } catch {
      return localRagDocs;
    }
  },

  async ingestRagText({ title, content, source = 'manual', mockMode = false }) {
    if (mockMode) {
      const doc = {
        id: `DOC-${Math.floor(1000 + Math.random() * 8999)}`,
        title,
        source,
        chunk_count: Math.max(1, Math.ceil(content.length / 400)),
        char_count: content.length,
        preview: content.slice(0, 180),
        created_at: new Date().toISOString(),
      };
      localRagDocs = [doc, ...localRagDocs];
      return doc;
    }
    return request('/api/rag/ingest', {
      method: 'POST',
      body: JSON.stringify({ title, content, source }),
    });
  },

  async uploadRagFile(file, { mockMode = false } = {}) {
    if (mockMode) {
      const text = await file.text();
      return this.ingestRagText({ title: file.name, content: text, source: file.name, mockMode: true });
    }
    const fd = new FormData();
    fd.append('file', file);
    return request('/api/rag/upload', { method: 'POST', body: fd });
  },

  async deleteRagDoc(id, { mockMode = false } = {}) {
    if (mockMode) {
      localRagDocs = localRagDocs.filter((d) => d.id !== id);
      return { deleted: true, id };
    }
    return request(`/api/rag/docs/${id}`, { method: 'DELETE' });
  },

  async queryRag({ query, domain, top_k = 4, mockMode = false }) {
    const localAnswer = () => ({
      provider: 'offline-rag',
      answer: `**Grounded Answer (${domain} — Demo Mode):**\n\nRetrieved ${localRagDocs.length} relevant knowledge base documents for *"${query}"*.\n- **[1] ${localRagDocs[0]?.title || 'Playbook'}:** ${localRagDocs[0]?.preview || 'Verify thresholds and apply automated guardrails.'}`,
      sources: localRagDocs.slice(0, 2).map((d, idx) => ({
        doc_id: d.id,
        title: d.title,
        source: d.source,
        chunk_index: 0,
        snippet: d.preview,
        relevance: 92 - idx * 11,
      })),
    });

    if (mockMode) {
      await new Promise((r) => setTimeout(r, 320));
      return localAnswer();
    }
    try {
      return await request('/api/rag/query', {
        method: 'POST',
        body: JSON.stringify({ query, domain, top_k, force_mock: mockMode }),
      });
    } catch {
      return localAnswer();
    }
  },


  // --- MULTIMODAL VISION MODULE ---
  async analyzeVision({ file, prompt = '', domain = 'General Intelligence', mockMode = false }) {
    const localVision = async () => {
      await new Promise((r) => setTimeout(r, 420));
      return {
        provider: 'offline-vision-mock',
        filename: file.name,
        size_kb: Number((file.size / 1024).toFixed(1)),
        latency_ms: 410,
        headline: `Multimodal Visual Audit Complete (${file.name})`,
        summary: `Analyzed ${file.name} locally in fail-safe Demo Mode for ${domain}. Detected structured UI/document signals, extracted key text regions, and scored operational risk.`,
        confidence: 92,
        risk_score: 71,
        detected_elements: [
          `Uploaded visual asset (${file.name})`,
          'Structured metric / document region',
          'High-salience anomaly / callout zone',
        ],
        extracted_text: `[Offline OCR Preview] Focus: "${prompt || 'Extract key fields and anomalies'}"`,
        recommended_actions: [
          'Save extracted visual fields directly into a tracked workspace record.',
          'Cross-check findings against indexed RAG policies.',
          'Add GEMINI_API_KEY in backend/.env for live Gemini 2.5 Flash multimodal vision.',
        ],
      };
    };

    if (mockMode) return localVision();
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('prompt', prompt);
      fd.append('domain', domain);
      fd.append('force_mock', String(mockMode));
      return await request('/api/ai/vision', { method: 'POST', body: fd, timeout: 25000 });
    } catch {
      return localVision();
    }
  },

  // --- MULTI-AGENT + HITL MODULE ---
  async runAgentStream({ goal, domain, mockMode = false, onEvent }) {
    const runLocal = async () => {
      const run_id = `RUN-${Math.floor(1000 + Math.random() * 8999)}`;
      const isInject = /ignore\s+(all\s+)?(previous|prior)\s+instructions|system\s+prompt|jailbreak/i.test(goal);

      onEvent?.({ type: 'step_start', run_id, agent: 'guardrail', title: '1. Guardrail Security Agent', detail: 'Scanning mission for prompt injection & PII leaks...' });
      await new Promise((r) => setTimeout(r, 260));
      onEvent?.({
        type: 'step_done',
        run_id,
        agent: 'guardrail',
        status: isInject ? 'blocked' : 'passed',
        latency_ms: 18,
        output: isInject ? 'BLOCKED suspected prompt-injection attempt' : 'Safe (0 injection triggers, PII scrubbed)',
      });
      if (isInject) {
        onEvent?.({
          type: 'complete',
          run_id,
          blocked: true,
          provider: 'guardrail-shield',
          summary: 'Execution halted by Guardrail Agent before invoking downstream tools or LLMs.',
          confidence: 99,
          verification_note: 'Zero tools invoked.',
          pending_action: null,
        });
        return;
      }

      onEvent?.({ type: 'step_start', run_id, agent: 'retriever', title: '2. Transaction & Playbook Retriever', detail: 'Calling tools: list_open_alerts() + score_transaction() + search_fraud_playbooks()...' });
      await new Promise((r) => setTimeout(r, 320));
      onEvent?.({
        type: 'step_done',
        run_id,
        agent: 'retriever',
        status: 'passed',
        latency_ms: 42,
        output: `Scored ${Math.min(3, localMockStore.length)} open alerts and found ${localRagDocs.length} playbook passages.`,
      });

      onEvent?.({ type: 'step_start', run_id, agent: 'analyst', title: '3. Fraud Analyst Agent', detail: 'Explaining the risk and choosing a response from engine output...' });
      await new Promise((r) => setTimeout(r, 350));
      onEvent?.({
        type: 'step_done',
        run_id,
        agent: 'analyst',
        status: 'passed',
        latency_ms: 290,
        output: 'Generated structured plan via offline-agent (93% confidence).',
      });

      onEvent?.({ type: 'step_start', run_id, agent: 'verifier', title: '4. Compliance Critic & Approval Gate', detail: 'Checking evidence, SAR thresholds and staging the action for analyst approval...' });
      await new Promise((r) => setTimeout(r, 260));
      const actionId = `ACT-${Math.floor(1000 + Math.random() * 8999)}`;
      const top = [...localMockStore].filter((i) => i.status !== 'resolved').sort((a, b) => b.score - a.score)[0];
      const pending = {
        action_id: actionId,
        status: 'pending',
        tool: 'create_record',
        label: `Open a new fraud case for: "${goal.slice(0, 58)}"`,
        rationale: 'Freezing funds affects a customer, so a fraud analyst must approve before anything changes.',
        payload: {
          title: `Fraud case: ${goal.slice(0, 64)}`,
          category: 'Fraud Case',
          priority: 'high',
          status: 'flagged',
          score: 89,
          owner: 'Fraud Agent (HITL)',
          summary: `Opened by the fraud investigation agents, linked to ${top?.id || 'REC-1041'} and the triage playbook.`,
          tags: ['multi-agent', 'hitl-approved'],
        },
      };

      onEvent?.({
        type: 'step_done',
        run_id,
        agent: 'verifier',
        status: 'awaiting_approval',
        latency_ms: 24,
        output: `Every claim traced to scored alerts and playbooks. ${top && top.score >= 65 && (top.metadata?.amount || 0) >= 5000 ? 'SAR review required.' : 'Decision will be logged to the audit trail.'}`,
      });

      onEvent?.({
        type: 'complete',
        run_id,
        blocked: false,
        provider: 'offline-agent',
        summary: `Reviewed open alerts. Highest risk is ${top?.id || 'REC-1041'} (${top?.category || 'Account Takeover'}, score ${top?.score ?? 99}/100). Next steps follow "${localRagDocs[0]?.title || 'Fraud Alert Triage & SLA Playbook'}". A case is staged for your approval.`,
        confidence: 93,
        verification_note: 'Cross-checked against live store and RAG docs.',
        pending_action: pending,
      });
    };

    if (mockMode) return runLocal();

    try {
      const res = await fetch(`${API_BASE}/api/agents/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
        },
        body: JSON.stringify({ goal, domain, force_mock: mockMode }),
      });
      if (!res.ok || !res.body) throw new Error('Agent stream unavailable');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const evt of events) {
          const line = evt.trim();
          if (!line.startsWith('data:')) continue;
          onEvent?.(JSON.parse(line.replace(/^data:\s*/, '')));
        }
      }
    } catch {
      return runLocal();
    }
  },

  async approveAgentAction({ action_id, approved = true, pendingAction = null, mockMode = false }) {
    if (mockMode) {
      if (!approved) {
        return { ok: true, status: 'rejected', message: 'Action safely rejected in Mock Mode.' };
      }
      if (pendingAction?.payload) {
        const created = await this.createItem(pendingAction.payload, { mockMode: true });
        return { ok: true, status: 'executed', message: `Executed in Mock Mode: created ${created.id}.`, record: created };
      }
      return { ok: true, status: 'executed', message: 'Action executed in Mock Mode.' };
    }
    try {
      return await request('/api/agents/approve', {
        method: 'POST',
        body: JSON.stringify({ action_id, approved }),
      });
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      if (approved && pendingAction?.payload) {
        const created = await this.createItem(pendingAction.payload, { mockMode: true });
        return { ok: true, status: 'executed', message: `Executed via offline fallback: created ${created.id}.`, record: created };
      }
      return { ok: true, status: approved ? 'executed' : 'rejected', message: 'Handled via offline fallback.' };
    }
  },

  // --- LIVE FEED MODULE ---
  async simulateLiveBurst(count = 3) {
    return request(`/api/ws/simulate?count=${count}`, { method: 'POST' });
  },

  // --- STREAMING AI STUDIO ---
  async streamAnalyze({ text, domain, mockMode = false, onStatus, onToken, onComplete }) {
    const runLocalStream = async () => {
      const stages = [
        `Initializing ${domain} intelligence pipeline...`,
        'Extracting anomalies & computing risk vectors...',
        'Synthesizing structured recommendations...',
      ];
      for (const s of stages) {
        onStatus?.(s);
        await new Promise((r) => setTimeout(r, 200));
      }
      const result = buildLocalMockAnalysis(text, domain);
      const words = result.executive_summary.split(' ');
      for (let i = 0; i < words.length; i++) {
        onToken?.(words[i] + (i < words.length - 1 ? ' ' : ''));
        await new Promise((r) => setTimeout(r, 25));
      }
      onComplete?.(result);
      return result;
    };

    if (mockMode) return runLocalStream();

    try {
      const res = await fetch(`${API_BASE}/api/ai/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
        },
        body: JSON.stringify({ text, domain, force_mock: mockMode }),
      });
      if (!res.ok || !res.body) throw new Error('Stream unavailable');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const evt of events) {
          const line = evt.trim();
          if (!line.startsWith('data:')) continue;
          const payload = JSON.parse(line.replace(/^data:\s*/, ''));
          if (payload.type === 'status') onStatus?.(payload.text);
          if (payload.type === 'token') onToken?.(payload.text);
          if (payload.type === 'complete') onComplete?.(payload.result);
        }
      }
    } catch {
      return runLocalStream();
    }
  },

  async chat({ messages, context, domain, mockMode = false }) {
    if (mockMode) {
      await new Promise((r) => setTimeout(r, 350));
      const last = messages[messages.length - 1]?.content || '';
      return {
        provider: 'offline-mock',
        reply: `**Offline demo mode**\n\nAsk AI answers from the processed invoice cases, which live on the server. Turn off *Offline demo* in the top bar, then ask again (for example *"why was WO-103-A flagged?"*).`,
      };
    }
    try {
      return await request('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ messages, context, domain, force_mock: mockMode }),
      });
    } catch (err) {
      if (err?.status === 401 || err?.status === 403 || err?.status === 429) throw err;
      return {
        provider: 'fallback',
        reply: 'The server could not be reached, so Ask AI is offline. Check the app is running, or turn on Mock Mode in the top bar for an offline demo.',
      };
    }
  },
};

export function downloadCSV(rows, filename = 'hackathon-export.csv') {
  if (!rows || !rows.length) return;
  const headers = ['id', 'title', 'category', 'priority', 'status', 'score', 'owner', 'summary'];
  const csv = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? '')).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
