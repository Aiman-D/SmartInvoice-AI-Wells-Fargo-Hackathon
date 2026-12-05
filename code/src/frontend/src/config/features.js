// =============================================================================
// ONE-LINE MODULE SWITCHES (Token-Saver for Claude / Antigravity / Humans!)
// Flip any optional module to `false` to hide it instantly from nav & UI.
// See CLAUDE.md / TEMPLATE_MANIFEST.json for exact files if you want full removal.
// =============================================================================

export const FEATURES = {
  AUTH: true,           // JWT Login / Register modal + Topbar user badge
  RBAC_VIEWS: true,     // 3-Role Portals (User / Company / Admin) + 1-click Topbar switcher
  REQUIRE_LOGIN: true,  // Require real authentication before entering the workspace
  GUARDRAILS: true,     // Prompt-Injection & PII Redaction AI Security layer
  AI_COPILOT: true,     // Floating bottom-right AI chat drawer
  OFFLINE_DEMO: false,  // Starter-kit mock-data toggle. Off: SmartInvoice reads real PDFs on the server, so it has no offline mode
};
