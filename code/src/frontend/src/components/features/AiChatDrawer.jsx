import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageSquare, Send, X, Sparkles, Wrench, Lock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { Button } from '../ui/Button';
import { PolicyCitations } from '../invoice/PolicyCitations';
import { EASE_OUT } from '../ui/motion';

// Minimal, safe markdown for chat replies: **bold**, `code`, _italic_, "- " bullets, "> " quotes.
// Builds React elements (no innerHTML), so model or document text can never inject markup.
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) return <code key={i} className="rounded bg-surface px-1 font-mono">{part.slice(1, -1)}</code>;
    if (/^_[^_]+_$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

function ChatText({ text }) {
  return (
    <div className="space-y-1">
      {String(text || '').split('\n').map((raw, i) => {
        const indent = raw.match(/^\s*/)[0].length >= 2;
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1.5" />;
        const bullet = line.match(/^[-*]\s+(.*)$/);
        if (bullet) {
          return (
            <div key={i} className={`flex gap-1.5 ${indent ? 'pl-4' : ''}`}>
              <span className="text-ink-3">•</span>
              <span>{inline(bullet[1])}</span>
            </div>
          );
        }
        if (line.startsWith('>')) {
          return <div key={i} className="border-l-2 border-line-strong pl-2 text-ink-3">{inline(line.replace(/^>\s?/, ''))}</div>;
        }
        return <div key={i} className={indent ? 'pl-4' : ''}>{inline(line)}</div>;
      })}
    </div>
  );
}

export function AiChatDrawer({ contextSummary = '' }) {
  const { mockMode, domainConfig } = useApp();
  const [scope, setScope] = useState(null); // role and tools the server allowed on the last answer
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        domainConfig.chatGreeting ||
        `Hi! I'm your ${domainConfig.appName} AI Copilot. Ask me anything about your live workspace data.`,
    },
  ]);

  const sendMessage = async (textOverride) => {
    const content = (textOverride ?? input).trim();
    if (!content || loading) return;

    const nextMessages = [...messages, { role: 'user', content }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const res = await api.chat({
        messages: nextMessages,
        context: contextSummary,
        domain: domainConfig.domainLabel,
        mockMode,
      });
      if (res.role) setScope({ role: res.role, tools: res.allowed_tools || [] });
      setMessages((prev) => [...prev, {
        role: 'assistant', content: res.reply, tools: res.tools, citations: res.citations, citationNote: res.citation_note,
      }]);
    } catch (err) {
      const msg = err?.status === 401 ? 'Please sign in again to use Ask AI.'
        : err?.status === 403 ? 'Your role is not allowed to use Ask AI.'
        : err?.status === 429 ? 'Too many questions in a short time. Wait a few seconds and try again.'
        : 'Ask AI could not reach the server.';
      setMessages((prev) => [...prev, { role: 'assistant', content: msg }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence initial={false} mode="wait">
      {!open ? (
        <motion.button
          key="launcher"
          type="button"
          onClick={() => setOpen(true)}
          initial={{ opacity: 0, y: 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
          exit={{ opacity: 0, y: 8, scale: 0.96, transition: { duration: 0.12 } }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.97 }}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-navy-900 py-2.5 pl-3.5 pr-4 text-sm font-medium text-white shadow-pop ring-1 ring-white/10 transition-colors hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-gradient">
            <Sparkles className="h-3.5 w-3.5 text-white" />
          </span>
          <span>Ask AI</span>
        </motion.button>
      ) : (
    <motion.div
      key="panel"
      role="dialog"
      aria-label="Ask AI"
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.24, ease: EASE_OUT } }}
      exit={{ opacity: 0, y: 12, scale: 0.97, transition: { duration: 0.14, ease: 'easeIn' } }}
      style={{ transformOrigin: 'bottom right' }}
      className="fixed bottom-5 right-5 z-40 flex h-[min(540px,calc(100vh-6rem))] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop"
    >
      <div className="flex items-center justify-between bg-navy-gradient px-4 py-3 text-white">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-gradient shadow-inset-top">
            <MessageSquare className="h-3.5 w-3.5 text-white" />
          </span>
          <span className="text-sm font-semibold">Ask AI</span>
          {scope && (
            <span className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-2xs text-navy-100 ring-1 ring-inset ring-white/10" title={`Tools: ${scope.tools.join(', ')}`}>
              <Lock className="h-3 w-3" /> {scope.role} · {scope.tools.length} tools
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close Ask AI"
          className="rounded-md p-1.5 text-navy-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`max-w-[88%] rounded-lg px-3.5 py-2.5 leading-relaxed ${
              m.role === 'user'
                ? 'ml-auto bg-accent-soft text-ink'
                : 'bg-subtle text-ink-2'
            }`}
          >
            <ChatText text={m.content} />
            {m.tools?.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1 text-2xs text-ink-3">
                <Wrench className="h-3 w-3" />
                {m.tools.map((t, i) => (
                  <code key={i} className={`rounded px-1 font-mono ${t.denied ? 'bg-warn-soft text-warn line-through' : 'bg-surface text-ink-2'}`}
                    title={t.denied ? 'Refused: above this role' : JSON.stringify(t.args || {})}>{t.tool}</code>
                ))}
              </div>
            )}
            {m.citations?.length > 0 && <div className="mt-2"><PolicyCitations citations={m.citations} note={m.citationNote} compact /></div>}
          </div>
        ))}
        {loading && (
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-subtle px-3.5 py-2 text-ink-3">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent [animation-delay:120ms]" />
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent [animation-delay:240ms]" />
          </div>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto border-t border-line bg-subtle px-3 py-2">
        {domainConfig.quickPrompts.map((qp, i) => (
          <button
            key={i}
            onClick={() => sendMessage(qp)}
            className="shrink-0 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-2xs text-ink-2 hover:bg-subtle hover:text-ink"
          >
            {qp}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-center gap-2 border-t border-line bg-subtle p-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask AI about your workspace..."
          className="field flex-1 text-xs"
        />
        <Button size="sm" type="submit" loading={loading}>
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </motion.div>
      )}
    </AnimatePresence>
  );
}
