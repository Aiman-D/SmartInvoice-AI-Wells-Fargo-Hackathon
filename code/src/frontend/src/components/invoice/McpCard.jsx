import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { SimpleTable } from './shared';

const ROLE_TOOLS = [
  { id: 'user', role: 'AP Processor', variant: 'neutral', tools: 'list_cases (own cases), case_detail, search_policy' },
  { id: 'approver', role: 'Approver', variant: 'info', tools: '+ review_recommendation, payment_request' },
  { id: 'auditor', role: 'Auditor / Admin', variant: 'accent', tools: '+ audit_log, overrides, verify_audit' },
];

function CopyBlock({ label, command }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    navigator.clipboard?.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-2">{label}</span>
        <Button size="xs" variant="secondary" onClick={copy}>
          {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md border border-line bg-subtle px-3 py-2 font-mono text-2xs text-ink">
        <code>{command}</code>
      </pre>
    </div>
  );
}

/** Displays read-only MCP server tool permissions and client connection commands. */
export function McpCard() {
  const endpoint = `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8000'}/api/mcp`;
  const commands = [
    {
      label: 'HTTP (role from your sign-in token)',
      command: `claude mcp add --transport http smartinvoice ${endpoint} --header "Authorization: Bearer <your token>"`,
    },
    {
      label: 'Local stdio (least privilege by default)',
      command: 'claude mcp add smartinvoice -e SMARTINVOICE_MCP_ROLE=user -- python -m app.invoice.mcp_server',
    },
  ];

  return (
    <Card
      title="MCP server"
      action={<Badge variant="ok" dot>Read-only</Badge>}
    >
      <div className="space-y-4">
        <div className="space-y-0.5 text-xs text-ink-2">
          <p>SmartInvoice exposes its read-only accounts payable tools over the Model Context Protocol, so Claude, Copilot or any MCP client can query cases and policy.</p>
          <p>Each caller sees only the tools their role allows; every call is audited and PII-redacted.</p>
        </div>

        <div className="rounded-md border border-line">
          <SimpleTable
            rows={ROLE_TOOLS}
            columns={[
              { key: 'role', label: 'Role', render: (r) => <Badge variant={r.variant}>{r.role}</Badge> },
              { key: 'tools', label: 'Tools', render: (r) => <span className="font-mono text-2xs text-ink">{r.tools}</span> },
            ]}
          />
          <div className="border-t border-line px-3 py-1.5 text-2xs text-ink-3">
            All read-only: none can approve, pay, reclassify or email.
          </div>
        </div>

        <div className="space-y-2.5">
          <h4 className="text-xs font-semibold text-ink">Connect</h4>
          {commands.map((c) => (
            <CopyBlock key={c.label} label={c.label} command={c.command} />
          ))}
        </div>
      </div>
    </Card>
  );
}
