// App name, labels and Ask AI prompts for SmartInvoice.

export const DOMAIN_PRESETS = {
  smartinvoice: {
    key: 'smartinvoice',
    appName: 'SmartInvoice AI',
    tagline: 'Agentic invoice validation, classification and payment routing',
    domainLabel: 'Accounts Payable',
    entityPlural: 'Invoice cases',
    entitySingular: 'Invoice case',
    scoreLabel: 'Confidence',
    chatGreeting:
      "Hi! Ask me about the processed invoices: why one was flagged (e.g. WO-103-A), what's waiting for approval, or what the AP policy says. What I can see depends on your role. I explain the rule engine's decisions; I never approve or pay.",
    samplePrompt:
      'Completion notes: Maintained three of the five safe deposit boxes; the remaining two were not serviced. Both dual-custody locks replaced. Billed for 5 boxes and 2 locks.',
    quickPrompts: [
      'Can we short-pay an overbilled invoice?',
      'Which invoices are in Dispute and why?',
      'Which invoices are waiting for approval?',
      'Draft an email asking the vendor to correct the billed quantity',
    ],
  },
};

export const DEFAULT_PRESET_KEY = 'smartinvoice';
