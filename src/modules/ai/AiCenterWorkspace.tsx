import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Cpu, RefreshCw, Send, Sparkles } from 'lucide-react';
import {
  CommandButton,
  KpiCard,
  PropertyGridRow,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { summarizeBusinessAndCashflow, summarizeContractsAndProcurement } from '../../engineering/ecosystem';
import { summarizeBoqValuation } from '../../engineering/quantitySurveying';
import { hasPermission } from '../../security/rbac';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';

interface AiProviderCatalogItem {
  id: 'gemini' | 'openai' | 'ollama';
  label: string;
  configured: boolean;
  reachable?: boolean;
  baseUrl?: string;
  models: string[];
  defaultModel: string;
  note: string;
}

export function AiCenterWorkspace() {
  const {
    snapshot,
    activeProject,
    activeUser,
    createKnowledgeNote,
    setActiveModule,
  } = useAppState();

  const [providers, setProviders] = useState<AiProviderCatalogItem[]>([]);
  const [checkedAt, setCheckedAt] = useState<string>('');
  const [probing, setProbing] = useState(false);

  const [selectedProvider, setSelectedProvider] = useState<'gemini' | 'openai' | 'ollama'>('gemini');
  const [selectedModel, setSelectedModel] = useState<string>('gemini-4-hydrogen');
  const [injectProjectContext, setInjectProjectContext] = useState(true);
  const [prompt, setPrompt] = useState(
    'Review the active project cost commitment, open QA/QC non-conformances, and critical path risks, and list 3 concise engineering mitigation actions with applicable design code references.'
  );
  const [generating, setGenerating] = useState(false);
  const [responseText, setResponseText] = useState<string>('');
  const [responseMeta, setResponseMeta] = useState<{
    provider: string;
    modelUsed: string;
    requestedModel?: string;
    fallbackUsed?: boolean;
    fallbackReason?: string;
    generatedAt: string;
  } | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const canSaveKnowledge = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const probeProviders = useCallback(async () => {
    setProbing(true);
    try {
      const res = await fetch('/api/ai/providers', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        checkedAt?: string;
        providers?: AiProviderCatalogItem[];
      };
      const list = json.providers ?? [];
      setProviders(list);
      setCheckedAt(json.checkedAt ?? new Date().toISOString());
      const current = list.find((p) => p.id === selectedProvider);
      if (current && !current.models.includes(selectedModel)) {
        setSelectedModel(current.defaultModel);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to probe /api/ai/providers.');
    } finally {
      setProbing(false);
    }
  }, [selectedModel, selectedProvider]);

  useEffect(() => {
    void probeProviders();
  }, [probeProviders]);

  const activeProviderObj = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? null,
    [providers, selectedProvider]
  );

  const handleProviderChange = (nextProvider: 'gemini' | 'openai' | 'ollama') => {
    setSelectedProvider(nextProvider);
    const match = providers.find((p) => p.id === nextProvider);
    if (match) {
      setSelectedModel(match.defaultModel);
    } else if (nextProvider === 'gemini') {
      setSelectedModel('gemini-4-hydrogen');
    } else if (nextProvider === 'openai') {
      setSelectedModel('gpt-4o-mini');
    } else {
      setSelectedModel('llama3.1:8b');
    }
  };

  const contextSummaryText = useMemo(() => {
    if (!activeProject || !snapshot) return 'No active project selected.';
    const boqValuation = summarizeBoqValuation(
      snapshot.boqItems.filter((b) => b.projectId === activeProject.id),
      { rateAnalyses: snapshot.rateAnalyses, mrsRates: snapshot.mrsRates }
    );
    const failedQaqc = snapshot.qaqcRecords.filter(
      (q) => q.projectId === activeProject.id && (q.status === 'Failed' || q.status === 'Open')
    );
    const delayedTasks = snapshot.tasks.filter(
      (t) => t.projectId === activeProject.id && t.status === 'Delayed'
    );
    const contracts = summarizeContractsAndProcurement(
      snapshot.contractRecords.filter((c) => c.projectId === activeProject.id)
    );
    const biz = summarizeBusinessAndCashflow(snapshot.businessEntries);

    return [
      `Project: ${activeProject.code} — ${activeProject.name} (${activeProject.location})`,
      `Design Code: ${activeProject.designCode} | Units: ${activeProject.unitSystem}`,
      `Budget: ${formatCompactCurrency(activeProject.budget, activeProject.currency)} | Certified BOQ: ${formatCompactCurrency(boqValuation.certifiedBoqAmount, activeProject.currency)} (Locked Est: ${formatCompactCurrency(boqValuation.lockedBoqAmount, activeProject.currency)})`,
      `Adjusted Contract: ${formatCompactCurrency(contracts.adjustedContractValue, activeProject.currency)} | Pending VOs: ${contracts.pendingApprovalCount}`,
      `Open/Failed QAQC: ${failedQaqc.length} | Delayed Tasks: ${delayedTasks.length} | Portfolio Receivables: ${formatCompactCurrency(biz.outstandingReceivables, activeProject.currency)}`,
    ].join('\n');
  }, [activeProject, snapshot]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setFeedback(null);
    setGenerating(true);
    try {
      const composedPrompt = injectProjectContext
        ? `ACTIVE ENGINEERING CONTEXT:\n${contextSummaryText}\n\nENGINEER REQUEST:\n${prompt.trim()}`
        : prompt.trim();

      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: selectedProvider,
          model: selectedModel,
          prompt: composedPrompt,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        provider?: string;
        model?: string;
        modelUsed?: string;
        requestedModel?: string;
        fallbackUsed?: boolean;
        fallbackReason?: string;
        text?: string;
        generatedAt?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `AI server returned HTTP ${res.status}`);
      }
      const actualModel = json.modelUsed || json.model || selectedModel;
      setResponseText(json.text || '');
      setResponseMeta({
        provider: json.provider || selectedProvider,
        modelUsed: actualModel,
        requestedModel: json.requestedModel || selectedModel,
        fallbackUsed: Boolean(json.fallbackUsed),
        fallbackReason: json.fallbackReason,
        generatedAt: json.generatedAt || new Date().toISOString(),
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Server-side AI invocation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveToKnowledge = async () => {
    if (!responseText.trim()) return;
    setErrMsg(null);
    setFeedback(null);
    try {
      const codeRef = activeProject ? `${activeProject.code}-AI` : 'AI-NOTE';
      const usedModel = responseMeta?.modelUsed ?? selectedModel;
      await createKnowledgeNote({
        codeRef,
        category: 'Field Notes',
        title: `AI Technical Review (${usedModel})`,
        sourceCitation: `Server AI Proxy (${responseMeta?.provider ?? selectedProvider} / ${usedModel}) — Verify against official design code before issue`,
        content: responseText.trim().slice(0, 3500),
        tags: ['ai-review', responseMeta?.provider ?? selectedProvider, activeProject?.designCode ?? 'engineering'],
      });
      setFeedback('Saved AI engineering output to Knowledge Hub in local IndexedDB.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save output to Knowledge Hub.');
    }
  };

  const configuredCount = providers.filter((p) => p.configured).length;

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cep-border)] pb-3">
        <div>
          <div className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--cep-vector)]">
            Module 21 · Server-Side Multi-Provider AI Console
          </div>
          <h1 className="text-[20px] font-bold text-[var(--cep-text)]">AI Center</h1>
          <p className="text-[12px] text-[var(--cep-muted)]">
            Routes engineering prompts strictly through Express server proxies (`/api/ai/generate`). API credentials remain isolated on the server.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CommandButton
            variant="ghost"
            onClick={() => void probeProviders()}
            disabled={probing}
          >
            <RefreshCw size={12} /> {probing ? 'Probing...' : 'Refresh Provider Status'}
          </CommandButton>
          <CommandButton variant="ghost" onClick={() => setActiveModule('knowledge-hub')}>
            <BookOpenCheck size={12} /> Open Knowledge Hub
          </CommandButton>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard
          label="Configured Providers"
          value={`${configuredCount} / ${providers.length || 3}`}
          sub="Checked via /api/ai/providers"
          accent={configuredCount > 0 ? 'ok' : 'warn'}
        />
        <KpiCard
          label="Active Provider"
          value={selectedProvider.toUpperCase()}
          sub={activeProviderObj?.configured ? 'Server credentials active' : 'Server key unconfigured'}
          accent={activeProviderObj?.configured ? 'ok' : 'warn'}
        />
        <KpiCard
          label="Selected Model"
          value={selectedModel}
          sub="Strict allow-listed runtime"
          accent="vector"
        />
        <KpiCard
          label="Scoped Project"
          value={activeProject?.code ?? 'NONE'}
          sub={injectProjectContext ? 'Context injection enabled' : 'Standalone technical prompt'}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-4 space-y-4">
          <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu size={14} className="text-[var(--cep-vector)]" />
                <h2 className="text-[13px] font-bold uppercase tracking-[0.06em]">
                  Server Provider Readiness
                </h2>
              </div>
              {checkedAt && (
                <span className="font-mono-tech text-[10px] text-[var(--cep-muted)]">
                  {checkedAt.slice(11, 19)} UTC
                </span>
              )}
            </div>

            <div className="space-y-2">
              {providers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleProviderChange(p.id)}
                  className={`w-full text-left border rounded-[3px] p-2.5 transition-colors ${
                    selectedProvider === p.id
                      ? 'border-[var(--cep-vector)] bg-[var(--cep-vector)]/5'
                      : 'border-[var(--cep-border)] bg-[var(--cep-canvas)]/40 hover:border-[var(--cep-vector)]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--cep-text)]">{p.label}</span>
                    <StatusPill tone={p.configured ? 'ok' : 'warn'}>
                      {p.configured ? 'CONFIGURED' : 'UNCONFIGURED'}
                    </StatusPill>
                  </div>
                  <div className="text-[11px] text-[var(--cep-muted)] mt-1">{p.note}</div>
                </button>
              ))}
            </div>

            <div className="border-t border-[var(--cep-border)] pt-2">
              <PropertyGridRow label="Secret Isolation" value="Server Env Only (.env)" />
              <PropertyGridRow label="Gemini SDK" value="@google/genai (Server)" />
              <PropertyGridRow label="Fabrication Guard" value="MRS/Code Caution Enforced" />
            </div>
          </div>

          <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 space-y-2">
            <h3 className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--cep-text)]">
              Active Context Snapshot
            </h3>
            <pre className="whitespace-pre-wrap font-mono-tech text-[11px] text-[var(--cep-muted)] bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] p-2.5">
              {contextSummaryText}
            </pre>
          </div>
        </div>

        <div className="xl:col-span-8 space-y-4">
          <form
            onSubmit={handleGenerate}
            className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles size={14} className="text-[var(--cep-vector)]" />
                <h2 className="text-[13px] font-bold uppercase tracking-[0.06em]">
                  Engineering Technical Prompt
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="AI Provider"
                  value={selectedProvider}
                  onChange={(e) =>
                    handleProviderChange(e.target.value as 'gemini' | 'openai' | 'ollama')
                  }
                  className="bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2 py-1 text-[11px] font-mono-tech"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="ollama">Local Ollama</option>
                </select>
                <select
                  aria-label="AI Model"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2 py-1 text-[11px] font-mono-tech"
                >
                  {(activeProviderObj?.models ??
                    (selectedProvider === 'gemini'
                      ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
                      : selectedProvider === 'openai'
                      ? ['gpt-4o-mini', 'gpt-4.1-mini']
                      : ['llama3.1:8b', 'mistral:7b'])
                  ).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <textarea
              aria-label="Engineering prompt input"
              rows={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Enter technical engineering query, code check, or risk review request..."
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-3 py-2 text-[12px] font-sans focus:outline-none focus:border-[var(--cep-vector)]"
              required
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[11px] text-[var(--cep-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={injectProjectContext}
                  onChange={(e) => setInjectProjectContext(e.target.checked)}
                />
                Inject active project BOQ, contract &amp; QA/QC metrics
              </label>
              <CommandButton type="submit" disabled={generating || prompt.trim().length < 3}>
                <Send size={12} /> {generating ? 'Generating via Server Proxy...' : 'Run Server AI Query'}
              </CommandButton>
            </div>

            {errMsg && (
              <div className="text-[11px] text-[var(--cep-err)] bg-[var(--cep-err-bg)] border border-[var(--cep-err)] rounded-[3px] px-3 py-2">
                {errMsg}
              </div>
            )}
            {feedback && (
              <div className="text-[11px] text-[var(--cep-ok)] bg-[var(--cep-ok-bg)] border border-[var(--cep-ok)] rounded-[3px] px-3 py-2">
                {feedback}
              </div>
            )}
          </form>

          <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] pb-2">
              <div>
                <h3 className="text-[13px] font-bold uppercase tracking-[0.06em]">
                  AI Output &amp; Verification Buffer
                </h3>
                {responseMeta && (
                  <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[10px] text-[var(--cep-text-muted)] mt-0.5">
                    <span>
                      Provider: {responseMeta.provider} · Model Used: <strong className="text-[var(--cep-text)]">{responseMeta.modelUsed}</strong> · Generated: {responseMeta.generatedAt.slice(0, 19)}
                    </span>
                    {responseMeta.fallbackUsed && (
                      <StatusPill tone="warn">
                        Fallback from {responseMeta.requestedModel}
                      </StatusPill>
                    )}
                  </div>
                )}
              </div>
              <CommandButton
                variant="secondary"
                disabled={!responseText.trim() || !canSaveKnowledge}
                onClick={() => void handleSaveToKnowledge()}
              >
                <BookOpenCheck size={12} /> Save Response to Knowledge Hub
              </CommandButton>
            </div>
            {responseMeta?.fallbackUsed && responseMeta.fallbackReason && (
              <div className="text-[11px] text-[var(--cep-warn)] bg-[var(--cep-warn-bg)] border border-[var(--cep-warn)] rounded-[3px] px-2.5 py-1.5">
                Automatic Failover: {responseMeta.fallbackReason}
              </div>
            )}

            {responseText ? (
              <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-[var(--cep-text)] bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] p-3 max-h-[380px] overflow-auto">
                {responseText}
              </pre>
            ) : (
              <div className="text-[12px] text-[var(--cep-muted)] py-6 text-center border border-dashed border-[var(--cep-border)] rounded-[3px]">
                Run a server-side AI query above to inspect technical output here before committing any findings to Knowledge Hub.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
