// Offline mirror of backend/app/services/fraud_engine.py so the Risk Simulator keeps working without
// the API. Keep weights, thresholds and codes identical to the Python version.

const BASE_POINTS = 5;
// BSA/AML: banks file a SAR for suspicious activity involving $5,000 or more (31 CFR 1020.320).
const SAR_REVIEW_THRESHOLD = 5000;
const MAX_SCORE = 99;

const BANDS = [
  [85, 'critical', 'block', 'critical'],
  [65, 'high', 'hold_for_review', 'high'],
  [40, 'medium', 'step_up_auth', 'medium'],
  [0, 'low', 'approve', 'low'],
];

export const DECISION_LABELS = {
  block: 'Block and freeze account',
  hold_for_review: 'Hold for analyst review',
  step_up_auth: 'Step-up authentication (OTP / call-back)',
  approve: 'Approve',
};

const TYPOLOGIES = {
  account_takeover: 'Account takeover (ATO)',
  card_testing: 'Card testing / BIN attack',
  money_mule: 'Money mule pass-through',
  app_scam: 'Authorised push payment (APP) scam',
  synthetic_identity: 'Synthetic identity bust-out',
  watchlist: 'Watchlisted beneficiary',
  none: 'No known typology',
};

export const DEFAULT_FEATURES = {
  amount: 0,
  avg_amount_90d: 0,
  txn_count_1h: 0,
  baseline_txn_per_hour: 0.5,
  small_auths_1h: 0,
  new_device: false,
  failed_logins_24h: 0,
  geo_distance_km: 0,
  hours_since_last_txn: 24,
  beneficiary_watchlist: false,
  new_payee: false,
  account_age_days: 3650,
  pass_through_ratio: 0,
  credit_utilisation: 0,
  mcc_risk: 'low',
  hour_of_day: 12,
  channel: 'card',
};

const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);
const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
const g = (v) => String(Number(v.toPrecision(6)));

function normalise(raw = {}) {
  const f = { ...DEFAULT_FEATURES, ...raw };
  ['amount', 'avg_amount_90d', 'baseline_txn_per_hour', 'geo_distance_km', 'hours_since_last_txn', 'pass_through_ratio', 'credit_utilisation'].forEach(
    (k) => (f[k] = num(f[k], DEFAULT_FEATURES[k]))
  );
  ['txn_count_1h', 'small_auths_1h', 'failed_logins_24h', 'account_age_days', 'hour_of_day'].forEach(
    (k) => (f[k] = Math.trunc(num(f[k], DEFAULT_FEATURES[k])))
  );
  ['new_device', 'beneficiary_watchlist', 'new_payee'].forEach((k) => (f[k] = Boolean(f[k])));
  f.mcc_risk = String(f.mcc_risk).toLowerCase();
  return f;
}

export function scoreTransaction(rawFeatures) {
  const f = normalise(rawFeatures);
  const reasons = [];
  const add = (code, label, points, detail) => reasons.push({ code, label, points, detail });

  const amountRatio = f.avg_amount_90d > 0 ? f.amount / Math.max(f.avg_amount_90d, 1) : 0;
  if (amountRatio >= 10) add('AMT_SPIKE', 'Amount far above baseline', 22, `${amountRatio.toFixed(1)}x the 90-day average of ${money(f.avg_amount_90d)}`);
  else if (amountRatio >= 5) add('AMT_SPIKE', 'Amount well above baseline', 16, `${amountRatio.toFixed(1)}x the 90-day average of ${money(f.avg_amount_90d)}`);
  else if (amountRatio >= 3) add('AMT_HIGH', 'Amount above baseline', 9, `${amountRatio.toFixed(1)}x the 90-day average`);

  const velocity = f.txn_count_1h / Math.max(f.baseline_txn_per_hour, 0.1);
  if (f.txn_count_1h >= 3 && velocity >= 8)
    add('VELOCITY', 'Extreme transaction velocity', 18, `${f.txn_count_1h} transactions in 1h vs baseline ${g(f.baseline_txn_per_hour)}/h`);
  else if (f.txn_count_1h >= 2 && velocity >= 4)
    add('VELOCITY', 'High transaction velocity', 12, `${f.txn_count_1h} transactions in 1h vs baseline ${g(f.baseline_txn_per_hour)}/h`);

  if (f.small_auths_1h >= 5)
    add('CARD_TEST', 'Burst of micro-authorisations', f.small_auths_1h >= 10 ? 28 : 14, `${f.small_auths_1h} authorisations under $2 in the last hour`);

  if (f.new_device) add('NEW_DEVICE', 'First-seen device', 12, 'Device fingerprint never seen on this account');
  if (f.failed_logins_24h >= 3) {
    add('FAILED_LOGINS', 'Repeated failed logins', 8, `${f.failed_logins_24h} failed logins in 24h`);
    if (f.new_device) add('ATO_COMBO', 'Login failures then new device', 10, 'Classic credential-stuffing then takeover pattern');
  }

  if (f.geo_distance_km > 0 && f.hours_since_last_txn > 0) {
    const speed = f.geo_distance_km / f.hours_since_last_txn;
    if (f.geo_distance_km >= 500 && speed > 900)
      add('IMPOSSIBLE_TRAVEL', 'Impossible travel', 14, `${Math.round(f.geo_distance_km).toLocaleString('en-US')} km from last activity in ${g(f.hours_since_last_txn)}h`);
    else if (f.geo_distance_km >= 1000)
      add('GEO_FAR', 'Unusual location', 5, `${Math.round(f.geo_distance_km).toLocaleString('en-US')} km from home region (travel plausible)`);
  }

  if (f.beneficiary_watchlist) add('WATCHLIST', 'Beneficiary on watchlist', 20, 'Receiving account appears on an internal or consortium watchlist');
  if (f.new_payee) add('NEW_PAYEE', 'Payee added recently', 8, 'First payment to this beneficiary');

  if (f.account_age_days < 30) add('NEW_ACCOUNT', 'Very new account', 10, `Account opened ${f.account_age_days} days ago`);
  else if (f.account_age_days < 90) add('YOUNG_ACCOUNT', 'Young account', 5, `Account opened ${f.account_age_days} days ago`);
  if (f.pass_through_ratio >= 0.8)
    add('PASS_THROUGH', 'Funds in and straight out', 16, `${Math.round(f.pass_through_ratio * 100)}% of inbound funds moved out within 24h`);
  if (f.credit_utilisation >= 0.9 && f.account_age_days < 180)
    add('BUST_OUT', 'Credit maxed soon after opening', 12, `${Math.round(f.credit_utilisation * 100)}% utilisation on a ${f.account_age_days}-day-old account`);

  if (f.mcc_risk === 'high') add('MCC_HIGH', 'High-risk merchant category', 8, 'Crypto, gift cards, money transfer or gambling');
  else if (f.mcc_risk === 'medium') add('MCC_MED', 'Elevated merchant category', 4, 'Electronics or travel');
  if (f.hour_of_day >= 0 && f.hour_of_day <= 5) add('ODD_HOUR', 'Unusual hour', 4, `Initiated at ${String(f.hour_of_day).padStart(2, '0')}:00 local time`);

  const score = Math.min(MAX_SCORE, BASE_POINTS + reasons.reduce((s, r) => s + r.points, 0));
  const [, band, decision, priority] = BANDS.find(([floor]) => score >= floor);

  const codes = new Set(reasons.map((r) => r.code));
  let typology = 'none';
  if (codes.has('CARD_TEST')) typology = 'card_testing';
  else if (codes.has('ATO_COMBO') || (codes.has('NEW_DEVICE') && codes.has('IMPOSSIBLE_TRAVEL'))) typology = 'account_takeover';
  else if (codes.has('PASS_THROUGH')) typology = 'money_mule';
  else if (codes.has('BUST_OUT')) typology = 'synthetic_identity';
  else if (codes.has('WATCHLIST')) typology = 'watchlist';
  else if (codes.has('NEW_PAYEE') && amountRatio >= 5 && !f.new_device) typology = 'app_scam';

  reasons.sort((a, b) => b.points - a.points);
  const sar = f.amount >= SAR_REVIEW_THRESHOLD && (band === 'critical' || band === 'high');

  return {
    score,
    band,
    priority,
    decision,
    decision_label: DECISION_LABELS[decision],
    typology,
    typology_label: TYPOLOGIES[typology],
    reasons,
    base_points: BASE_POINTS,
    sar_review_required: sar,
    compliance_note: sar
      ? 'High-risk alert of $5,000 or more: open a SAR review. File within 30 days of initial detection (up to 60 if no suspect is identified) and keep records for 5 years.'
      : 'Below SAR review threshold; document the decision in the case notes.',
    features: f,
    model: 'rules-v1 (deterministic, explainable)',
  };
}
