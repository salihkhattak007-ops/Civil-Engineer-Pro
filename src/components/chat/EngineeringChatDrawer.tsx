import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  ENGINEERING_CHAT_ROLES,
  getEngineeringChatRole,
  type EngineeringChatRoleId,
} from '../../server/chatRoles';
import type { AllowedGeminiModel } from '../../server/aiGateway';
import { computeDashboardAnalytics } from '../../services/dashboardAnalytics';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';

interface StoredChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
}

const CHAT_STORAGE_PREFIX = 'cep.geminiChat.history.v1.';

function loadRoleHistory(roleId: EngineeringChatRoleId): StoredChatMessage[] {
  try {
    const raw = window.localStorage.getItem(`${CHAT_STORAGE_PREFIX}${roleId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is StoredChatMessage =>
        Boolean(m) &&
        typeof m.id === 'string' &&
        (m.role === 'user' || m.role === 'model') &&
        typeof m.text === 'string' &&
        typeof m.timestamp === 'string'
    );
  } catch {
    return [];
  }
}

function saveRoleHistory(roleId: EngineeringChatRoleId, messages: StoredChatMessage[]): void {
  try {
    window.localStorage.setItem(
      `${CHAT_STORAGE_PREFIX}${roleId}`,
      JSON.stringify(messages.slice(-40))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function formatChatErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('gemini_api_key')
  ) {
    return 'Gemini API key is missing or invalid on the server. Please check or select a valid key in Settings > Secrets.';
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return 'Gemini quota limit reached (HTTP 429). Wait a moment or check your API key quota in Settings > Secrets.';
  }
  // Extract inner message if SDK returned raw JSON string
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { message?: string } };
      if (parsed?.error?.message) return parsed.error.message;
    } catch {
      // Fall through to trimmed string
    }
  }
  return trimmed;
}

export interface EngineeringChatDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function EngineeringChatDrawer({ open, onClose }: EngineeringChatDrawerProps) {
  const { snapshot, activeProject } = useAppState();

  const [roleId, setRoleId] = useState<EngineeringChatRoleId>('principal_engineer');
  const activeRole = useMemo(() => getEngineeringChatRole(roleId), [roleId]);

  const [selectedModel, setSelectedModel] = useState<AllowedGeminiModel>(
    activeRole.defaultModel
  );
  const [includeContext, setIncludeContext] = useState(true);
  const [messages, setMessages] = useState<StoredChatMessage[]>(() =>
    loadRoleHistory('principal_engineer')
  );
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setMessages(loadRoleHistory(roleId));
    setErrorMsg(null);
  }, [roleId]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [open, messages, sending]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const projectContextSummary = useMemo(() => {
    if (!snapshot) return '';
    const analytics = computeDashboardAnalytics({
      scope: activeProject ? 'active_project' : 'all_projects',
      activeProjectId: activeProject?.id ?? null,
      projects: snapshot.projects,
      tasks: snapshot.tasks,
      currency: snapshot.settings.currency,
    });

    const lines: string[] = [
      `Scope: ${analytics.scopeLabel}`,
      `Budget: ${formatCompactCurrency(analytics.totalBudget, analytics.currency)} | Actual Spend: ${formatCompactCurrency(analytics.totalActualSpend, analytics.currency)} (${analytics.burnRatePct}% burn rate)`,
      `Earned Value: ${formatCompactCurrency(analytics.totalEarnedValue, analytics.currency)} | Planned Value: ${formatCompactCurrency(analytics.totalPlannedValue, analytics.currency)}`,
      `CPI: ${analytics.cpi ?? 'N/A'} | SPI: ${analytics.spi ?? 'N/A'} | Cost Variance: ${formatCompactCurrency(analytics.costVariance, analytics.currency)}`,
      `Milestones: ${analytics.milestoneStats.total} total (${analytics.milestoneStats.completed} completed, ${analytics.milestoneStats.inProgress} in progress, ${analytics.milestoneStats.delayed} delayed, avg ${analytics.milestoneStats.avgCompletionPct}%)`,
    ];

    if (activeProject) {
      lines.push(
        `Design Code: ${activeProject.designCode} | Units: ${activeProject.unitSystem} | Location: ${activeProject.location}`
      );
    }

    if (analytics.milestones.length > 0) {
      lines.push(
        'Top Milestones: ' +
          analytics.milestones
            .slice(0, 4)
            .map(
              (m) =>
                `${m.fullTitle} (${m.status}, ${m.progressPct}%, due ${m.dueDate}, AC ${formatCompactCurrency(m.actualCost, analytics.currency)} / PV ${formatCompactCurrency(m.plannedValue, analytics.currency)})`
            )
            .join('; ')
      );
    }

    return lines.join('\n');
  }, [snapshot, activeProject]);

  const sendMessage = useCallback(
    async (textToSend: string) => {
      const clean = textToSend.trim();
      if (!clean || sending) return;

      const userTurn: StoredChatMessage = {
        id: `usr-${Date.now()}`,
        role: 'user',
        text: clean,
        timestamp: new Date().toISOString(),
      };

      const updatedThread = [...messages, userTurn];
      setMessages(updatedThread);
      saveRoleHistory(roleId, updatedThread);
      setDraft('');
      setErrorMsg(null);
      setSending(true);

      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roleId,
            model: selectedModel,
            projectContext: includeContext ? projectContextSummary : undefined,
            messages: updatedThread.map((m) => ({ role: m.role, text: m.text })),
          }),
        });

        const json = (await res.json()) as {
          ok?: boolean;
          text?: string;
          modelUsed?: string;
          model?: string;
          fallbackUsed?: boolean;
          generatedAt?: string;
          error?: string;
        };

        if (!res.ok || !json.ok) {
          throw new Error(json.error || `Gemini chat returned HTTP ${res.status}`);
        }

        const assistantTurn: StoredChatMessage = {
          id: `mod-${Date.now()}`,
          role: 'model',
          text: (json.text || '').trim() || 'No response text returned from Gemini.',
          timestamp: json.generatedAt || new Date().toISOString(),
          modelUsed: json.modelUsed || json.model || selectedModel,
          fallbackUsed: Boolean(json.fallbackUsed),
        };

        const withReply = [...updatedThread, assistantTurn];
        setMessages(withReply);
        saveRoleHistory(roleId, withReply);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to reach the Gemini server proxy.';
        setErrorMsg(formatChatErrorMessage(msg));
      } finally {
        setSending(false);
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    },
    [messages, roleId, selectedModel, includeContext, projectContextSummary, sending]
  );

  const handleRetryLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser || sending) return;
    // Retry by re-sending existing thread ending at that user turn without duplicating
    const trimmed = messages.slice(0, messages.lastIndexOf(lastUser));
    setMessages(trimmed);
    void (async () => {
      const userTurn: StoredChatMessage = {
        ...lastUser,
        id: `usr-${Date.now()}`,
        timestamp: new Date().toISOString(),
      };
      const updated = [...trimmed, userTurn];
      setMessages(updated);
      saveRoleHistory(roleId, updated);
      setErrorMsg(null);
      setSending(true);
      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roleId,
            model: selectedModel,
            projectContext: includeContext ? projectContextSummary : undefined,
            messages: updated.map((m) => ({ role: m.role, text: m.text })),
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          text?: string;
          modelUsed?: string;
          model?: string;
          fallbackUsed?: boolean;
          generatedAt?: string;
          error?: string;
        };
        if (!res.ok || !json.ok) {
          throw new Error(json.error || `Gemini chat returned HTTP ${res.status}`);
        }
        const assistantTurn: StoredChatMessage = {
          id: `mod-${Date.now()}`,
          role: 'model',
          text: (json.text || '').trim() || 'No response text returned from Gemini.',
          timestamp: json.generatedAt || new Date().toISOString(),
          modelUsed: json.modelUsed || json.model || selectedModel,
          fallbackUsed: Boolean(json.fallbackUsed),
        };
        const withReply = [...updated, assistantTurn];
        setMessages(withReply);
        saveRoleHistory(roleId, withReply);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to reach the Gemini server proxy.';
        setErrorMsg(formatChatErrorMessage(msg));
      } finally {
        setSending(false);
      }
    })();
  };

  const handleClearThread = () => {
    setMessages([]);
    saveRoleHistory(roleId, []);
    setErrorMsg(null);
    inputRef.current?.focus();
  };

  const handleCopy = async (msg: StoredChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((curr) => (curr === msg.id ? null : curr)), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Gemini Engineering Assistant"
      data-testid="engineering-chat-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-[440px] h-full border-l border-[var(--cep-border)] bg-[var(--cep-surface)] flex flex-col overflow-hidden"
        style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
      >
        {/* Drawer Header */}
        <div className="h-12 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-4 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="h-4 w-4 text-[var(--cep-vector)] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-display text-[13.5px] font-semibold text-[var(--cep-text)] truncate">
                Engineering AI Chat
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 ? (
              <button
                type="button"
                aria-label="Clear conversation history"
                onClick={handleClearThread}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] text-[11px] font-medium text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] hover:bg-[var(--cep-surface-elevated)] transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Close Engineering AI Chat"
              onClick={onClose}
              className="p-1.5 rounded-[4px] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] hover:bg-[var(--cep-surface-elevated)] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Specialist Role & Model Controls */}
        <div className="border-b border-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)] px-4 py-2.5 space-y-2 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-6">
              <label
                htmlFor="cep-chat-role"
                className="block label-caps text-[var(--cep-text-muted)] mb-1"
              >
                Specialist Role
              </label>
              <select
                id="cep-chat-role"
                aria-label="Engineering assistant role"
                value={roleId}
                onChange={(e) => {
                  const nextRoleId = e.target.value as EngineeringChatRoleId;
                  setRoleId(nextRoleId);
                  setSelectedModel(getEngineeringChatRole(nextRoleId).defaultModel);
                }}
                className="w-full h-8 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 text-[12px] text-[var(--cep-text)] focus:outline-none focus:border-[var(--cep-vector)] cursor-pointer"
              >
                {ENGINEERING_CHAT_ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-6">
              <label
                htmlFor="cep-chat-model"
                className="block label-caps text-[var(--cep-text-muted)] mb-1"
              >
                Gemini Model
              </label>
              <select
                id="cep-chat-model"
                aria-label="Gemini model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value as AllowedGeminiModel)}
                className="w-full h-8 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 font-mono-tech text-[11px] text-[var(--cep-text)] focus:outline-none focus:border-[var(--cep-vector)] cursor-pointer"
              >
                <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cep-text-muted)]">
            <span className="truncate" title={activeRole.focus}>
              {activeRole.focus}
            </span>
            <label className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer text-[var(--cep-text-secondary)]">
              <input
                type="checkbox"
                checked={includeContext}
                onChange={(e) => setIncludeContext(e.target.checked)}
                className="accent-[var(--cep-vector)]"
              />
              <span>Live Metrics</span>
            </label>
          </div>
        </div>

        {/* Scrollable Multi-Turn Conversation Thread */}
        <div
          role="log"
          aria-live="polite"
          aria-label="Conversation messages"
          className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-[var(--cep-canvas)]/45"
        >
          {messages.length === 0 ? (
            <div className="space-y-4 py-4">
              <div className="space-y-1">
                <p className="font-display text-[14px] font-semibold text-[var(--cep-text)]">
                  {activeRole.label}
                </p>
                <p className="text-[12px] leading-relaxed text-[var(--cep-text-muted)]">
                  Ask multi-turn engineering questions with full conversation memory. Switch roles
                  above to change the system instruction focus.
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="label-caps text-[var(--cep-text-unit)]">Suggested Prompts</p>
                {activeRole.starterPrompts.map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessage(promptText)}
                    className="w-full text-left px-3 py-2 rounded-[5px] border border-[var(--cep-border)] bg-[var(--cep-surface)] hover:border-[var(--cep-vector)] text-[12px] leading-snug text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] transition-colors cursor-pointer"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <article
                  key={msg.id}
                  data-testid={`chat-msg-${msg.role}`}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-[6px] px-3 py-2.5 text-[12.5px] leading-[19px] whitespace-pre-wrap break-words ${
                      isUser
                        ? 'bg-[var(--cep-exec)] text-white'
                        : 'border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]'
                    }`}
                  >
                    {msg.text}
                  </div>
                  <div className="mt-1 px-0.5 flex items-center gap-2 text-[10.5px] text-[var(--cep-text-unit)] font-mono-tech">
                    <span>
                      {isUser ? 'You' : activeRole.shortLabel} ·{' '}
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {!isUser && msg.modelUsed ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{msg.modelUsed}</span>
                      </>
                    ) : null}
                    {!isUser ? (
                      <button
                        type="button"
                        aria-label="Copy response text"
                        onClick={() => void handleCopy(msg)}
                        className="inline-flex items-center gap-0.5 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3 w-3 text-[var(--cep-ok)]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })
          )}

          {sending ? (
            <div
              data-testid="chat-loading"
              className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] px-3 py-2.5 text-[12px] text-[var(--cep-text-muted)] max-w-[85%]"
            >
              Generating response with <span className="font-mono-tech">{selectedModel}</span>…
            </div>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              data-testid="chat-error"
              className="border border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] rounded-[6px] px-3 py-2.5 text-[12px] text-[var(--cep-err)] space-y-2 overflow-hidden"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-snug min-w-0 break-words">{errorMsg}</p>
              </div>
              <button
                type="button"
                onClick={handleRetryLast}
                className="inline-flex items-center gap-1 text-[11px] font-medium underline cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Retry last message
              </button>
            </div>
          ) : null}

          <div ref={threadEndRef} />
        </div>

        {/* Multi-Turn Message Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(draft);
          }}
          className="border-t border-[var(--cep-border)] bg-[var(--cep-surface)] p-3 space-y-2 shrink-0"
        >
          <textarea
            ref={inputRef}
            aria-label="Message Gemini Engineering Assistant"
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(draft);
              }
            }}
            placeholder={`Ask ${activeRole.shortLabel} (Enter to send, Shift+Enter for newline)...`}
            className="w-full resize-none rounded-[5px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] px-3 py-2 text-[12.5px] text-[var(--cep-text)] placeholder:text-[var(--cep-text-unit)] focus:outline-none focus:border-[var(--cep-vector)]"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-unit)]">
              {messages.length} turn{messages.length === 1 ? '' : 's'} · Server Proxy
            </span>
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[5px] bg-[var(--cep-exec)] hover:bg-[var(--cep-exec-hover)] text-white text-[12px] font-medium disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sending ? 'Sending…' : 'Send'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
