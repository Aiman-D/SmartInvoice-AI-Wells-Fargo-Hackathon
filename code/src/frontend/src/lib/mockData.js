// Frontend offline mirror so the demo NEVER breaks even if backend stops!
// Generated from backend/app/core/mock_data.py: keep the two in sync (synthetic data only).
export const MOCK_ITEMS = [
  {
    id: "REC-1041",
    title: "Account takeover: $48,900 wire burst from new device",
    category: "Account Takeover",
    priority: "critical",
    status: "flagged",
    score: 99,
    owner: "Jordan Vance",
    submitted_by: "system@detector",
    organization: "Accounts Payable",
    summary: "6 failed logins, then a first-seen device 2,400 km away sent 7 wires to a new, watchlisted beneficiary within 40 minutes at 02:00.",
    tags: [
      "ato",
      "wire",
      "watchlist",
      "auto-detected"
    ],
    metadata: {
      customer: "CUST-88213 (retail, 5.9 yrs)",
      counterparty: "BEN-55071 (offshore, watchlisted)",
      channel: "wire",
      amount: 48900,
      currency: "USD",
      features: {
        channel: "wire",
        amount: 48900,
        avg_amount_90d: 1150,
        txn_count_1h: 7,
        baseline_txn_per_hour: 0.3,
        new_device: true,
        failed_logins_24h: 6,
        geo_distance_km: 2400,
        hours_since_last_txn: 1.5,
        beneficiary_watchlist: true,
        new_payee: true,
        account_age_days: 2140,
        mcc_risk: "low",
        hour_of_day: 2
      }
    },
    created_at: "2026-11-27T09:15:00Z"
  },
  {
    id: "REC-1042",
    title: "Card testing: 23 micro-authorisations at online merchant",
    category: "Card Testing",
    priority: "high",
    status: "in_progress",
    score: 75,
    owner: "Jordan Vance",
    submitted_by: "system@detector",
    organization: "Accounts Payable",
    summary: "23 authorisations under $2 in one hour from a headless browser on a gift-card merchant. Typical BIN-attack pattern before a large purchase.",
    tags: [
      "card-testing",
      "bot",
      "cnp"
    ],
    metadata: {
      customer: "CUST-40176 (credit card)",
      counterparty: "MER-GIFTZONE (MCC 5815)",
      channel: "online",
      amount: 23,
      currency: "USD",
      features: {
        channel: "online",
        amount: 1.0,
        avg_amount_90d: 64,
        txn_count_1h: 26,
        baseline_txn_per_hour: 0.4,
        small_auths_1h: 23,
        new_device: true,
        mcc_risk: "high",
        hour_of_day: 3,
        account_age_days: 900
      }
    },
    created_at: "2026-11-27T08:40:00Z"
  },
  {
    id: "REC-1043",
    title: "Money mule: 93% of inbound funds moved out within 24h",
    category: "Money Mule",
    priority: "high",
    status: "open",
    score: 79,
    owner: "S. Patel",
    submitted_by: "system@detector",
    organization: "Accounts Payable",
    summary: "21-day-old account received 11 P2P credits from unrelated senders and forwarded $9,400 to a new payee the same day.",
    tags: [
      "mule",
      "p2p",
      "aml"
    ],
    metadata: {
      customer: "CUST-91402 (new, 21 days)",
      counterparty: "BEN-77310 (new payee)",
      channel: "p2p",
      amount: 9400,
      currency: "USD",
      features: {
        channel: "p2p",
        amount: 9400,
        avg_amount_90d: 310,
        txn_count_1h: 6,
        baseline_txn_per_hour: 0.5,
        new_payee: true,
        account_age_days: 21,
        pass_through_ratio: 0.93,
        mcc_risk: "low",
        hour_of_day: 14
      }
    },
    created_at: "2026-11-27T07:55:00Z"
  },
  {
    id: "REC-1044",
    title: "Possible scam: $15,000 first payment to crypto exchange",
    category: "APP Scam",
    priority: "medium",
    status: "open",
    score: 43,
    owner: "K. Nair",
    submitted_by: "user@demo.dev",
    organization: "Accounts Payable",
    summary: "Long-standing customer on their usual device sent 16x their normal amount to a new crypto payee. Customer reported an 'investment advisor' asked them to move funds.",
    tags: [
      "app-scam",
      "crypto",
      "customer-reported"
    ],
    metadata: {
      customer: "CUST-12087 (retail, 11.5 yrs)",
      counterparty: "BEN-CRYPTOX (new payee)",
      channel: "wire",
      amount: 15000,
      currency: "USD",
      features: {
        channel: "wire",
        amount: 15000,
        avg_amount_90d: 900,
        txn_count_1h: 1,
        baseline_txn_per_hour: 0.4,
        new_payee: true,
        account_age_days: 4200,
        mcc_risk: "high",
        hour_of_day: 19
      }
    },
    created_at: "2026-11-27T06:20:00Z"
  },
  {
    id: "REC-1045",
    title: "False positive: card used abroad during notified travel",
    category: "False Positive",
    priority: "low",
    status: "resolved",
    score: 14,
    owner: "Maya Lin",
    submitted_by: "user@demo.dev",
    organization: "Accounts Payable",
    summary: "Purchase 6,500 km from home 14h after the last transaction. Travel is plausible and the customer had filed a travel notice. Cleared without friction.",
    tags: [
      "false-positive",
      "travel",
      "cleared"
    ],
    metadata: {
      customer: "CUST-30551 (retail, 8.5 yrs)",
      counterparty: "MER-AIRPORT-DXB (MCC 4722)",
      channel: "card",
      amount: 640,
      currency: "USD",
      features: {
        channel: "card",
        amount: 640,
        avg_amount_90d: 420,
        txn_count_1h: 1,
        baseline_txn_per_hour: 0.6,
        geo_distance_km: 6500,
        hours_since_last_txn: 14,
        account_age_days: 3100,
        mcc_risk: "medium",
        hour_of_day: 21
      }
    },
    created_at: "2026-11-26T22:10:00Z"
  },
  {
    id: "REC-1046",
    title: "Synthetic identity: credit line maxed 74 days after opening",
    category: "Synthetic Identity",
    priority: "medium",
    status: "resolved",
    score: 60,
    owner: "Jordan Vance",
    submitted_by: "admin@demo.dev",
    organization: "Accounts Payable",
    summary: "New credit card reached 97% utilisation through 4 electronics purchases in an hour. Identity documents failed re-verification; account closed and reported.",
    tags: [
      "synthetic-id",
      "bust-out",
      "closed"
    ],
    metadata: {
      customer: "CUST-66019 (new, 74 days)",
      counterparty: "MER-ELECTRO (MCC 5732)",
      channel: "card",
      amount: 7800,
      currency: "USD",
      features: {
        channel: "card",
        amount: 7800,
        avg_amount_90d: 1100,
        txn_count_1h: 4,
        baseline_txn_per_hour: 0.5,
        account_age_days: 74,
        credit_utilisation: 0.97,
        mcc_risk: "medium",
        hour_of_day: 23
      }
    },
    created_at: "2026-11-26T18:30:00Z"
  }
];

export const MOCK_TREND = [
  { label: 'Mon', value: 42, secondary: 28 },
  { label: 'Tue', value: 58, secondary: 35 },
  { label: 'Wed', value: 51, secondary: 44 },
  { label: 'Thu', value: 74, secondary: 52 },
  { label: 'Fri', value: 89, secondary: 67 },
  { label: 'Sat', value: 63, secondary: 59 },
  { label: 'Sun', value: 95, secondary: 78 },
];

export function computeMockMetrics(items) {
  const total = items.length;
  const critical = items.filter((i) => i.priority === 'critical' || i.status === 'flagged').length;
  const avg_score = total ? Number((items.reduce((a, b) => a + (b.score || 0), 0) / total).toFixed(1)) : 0;
  const resolved = items.filter((i) => i.status === 'resolved').length;
  const resolved_rate = total ? Number(((resolved / total) * 100).toFixed(1)) : 0;

  const catMap = {};
  items.forEach((i) => {
    catMap[i.category] = (catMap[i.category] || 0) + 1;
  });

  return {
    total_records: total,
    critical_count: critical,
    avg_score,
    resolved_rate,
    trend: MOCK_TREND,
    by_category: Object.entries(catMap).map(([label, value]) => ({ label, value, secondary: 0 })),
  };
}

export function buildLocalMockAnalysis(text, domain = 'General Intelligence') {
  const lower = (text || '').toLowerCase();
  const criticalKw = ['outage', 'breach', 'attack', 'fraud', 'critical', 'down', 'crash', 'leak', '500', '503', 'offline', 'unauthorized', 'takeover', 'watchlist', 'mule', 'stolen', 'scam'];
  const elevatedKw = ['spike', 'error', 'fail', '401', 'anomaly', 'pm10', 'surge', 'payment', 'payments', 'timeout', 'angry', 'broken', 'refund', 'degraded', 'slow', 'latency', 'urgent', 'wire', 'velocity', 'new device', 'new payee', 'crypto', 'baseline'];
  const cHits = criticalKw.filter((t) => lower.includes(t));
  const eHits = elevatedKw.filter((t) => lower.includes(t));
  const hits = [...new Set([...cHits, ...eHits])];
  const risk = Math.min(96, 36 + cHits.length * 20 + eHits.length * 12);
  const confidence = Math.min(96, 86 + Math.min(Math.floor((text || '').length / 60), 10));

  return {
    provider: 'offline-mock',
    headline: `${risk >= 75 ? 'Action Required' : 'Elevated Signal'}: ${domain} AI Diagnostic`,
    executive_summary: `Processed ${(text || '').length} characters locally in fail-safe Demo Mode for ${domain}. Detected ${hits.length || 1} high-signal indicator(s) yielding a ${risk}/100 composite risk index with ${confidence}% confidence.`,
    confidence,
    risk_score: risk,
    sentiment_or_verdict: risk >= 75 ? 'Action Required' : 'Elevated Risk',
    key_findings: [
      {
        title: hits.length ? `Critical Keywords Flagged (${hits.slice(0, 3).join(', ')})` : 'Baseline Deviation Identified',
        severity: risk >= 80 ? 'critical' : 'high',
        detail: `Automated parser isolated anomalous behavior inside "${(text || '').slice(0, 95)}..." requiring rapid triage.`,
      },
      {
        title: 'Behaviour vs Customer Baseline',
        severity: 'medium',
        detail: 'Amount, velocity and device signals deviate from the customer baseline in a pattern consistent with known fraud typologies.',
      },
      {
        title: 'Explainability & Audit',
        severity: 'info',
        detail: 'Signals map to deterministic reason codes, so the decision can be explained to the customer and an auditor.',
      },
    ],
    recommended_actions: [
      risk >= 75
        ? 'Hold the transaction and step up authentication via a phone number already on file.'
        : 'Apply step-up authentication (OTP or call-back) before releasing the payment.',
      'Open a fraud case, attach the reason codes and check if a SAR review is required ($5,000 or more).',
      'Label the outcome (fraud or false positive) to tune rule weights in the monthly model review.',
    ],
    tags: [...hits.slice(0, 3), 'ai-audited', 'demo-safe'],
    latency_ms: 420,
  };
}
