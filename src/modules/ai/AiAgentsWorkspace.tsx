import React, { useMemo, useState } from 'react';
import { Bot, CheckCircle2, Play, ShieldAlert } from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  KpiCard,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { summarizeContractsAndProcurement } from '../../engineering/ecosystem';
import { summarizeBoqValuation } from '../../engineering/quantitySurveying';
import { hasPermission } from '../../security/rbac';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';
import type { AgentRecord } from '../../types/domain';

export function AiAgentsWorkspace() {
  const { snapshot, activeProject, activeUser, updateAgentState } = useAppState();

  const [runningId, setRunningId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [agentOutput, setAgentOutput] = useState<Record<string, string>>({});
  const [approveTarget, setApproveTarget] = useState<AgentRecord | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const canOperate = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;
  const agents = snapshot?.agents ?? [];

  const counts = useMemo(() => {
    const awaiting = agents.filter((a) => a.status === 'Awaiting Approval').length;
    const idle = agents.filter((a) => a.status === 'Idle').length;
    return { total: agents.length, awaiting, idle };
  }, [agents]);

  const buildDeterministicInspection = (agent: AgentRecord): string => {
    if (!snapshot || !activeProject) {
      return `[Local Deterministic Audit — ${agent.name}] No active project selected; checked ${snapshot?.projects.length ?? 0} workspace project(s).`;
    }
    const projBoq = snapshot.boqItems.filter((b) => b.projectId === activeProject.id);
    const boqValuation = summarizeBoqValuation(projBoq, {
      rateAnalyses: snapshot.rateAnalyses,
      mrsRates: snapshot.mrsRates,
    });
    const projTasks = snapshot.tasks.filter((t) => t.projectId === activeProject.id);
    const delayed = projTasks.filter((t) => t.status === 'Delayed');
    const projQaqc = snapshot.qaqcRecords.filter((q) => q.projectId === activeProject.id);
    const failedQaqc = projQaqc.filter((q) => q.status === 'Failed' || q.status === 'Open');
    const contracts = summarizeContractsAndProcurement(
      snapshot.contractRecords.filter((c) => c.projectId === activeProject.id)
    );
    const projCalcs = snapshot.calculations.filter((c) => c.projectId === activeProject.id);

    if (agent.key.includes('qs')) {
      return `[Deterministic QS Audit] ${activeProject.code}: ${projBoq.length} BOQ line(s), certified ${formatCompactCurrency(boqValuation.certifiedBoqAmount, activeProject.currency)} (locked est ${formatCompactCurrency(boqValuation.lockedBoqAmount, activeProject.currency)}) vs budget ${formatCompactCurrency(activeProject.budget, activeProject.currency)}. Pending VOs: ${contracts.pendingApprovalCount}.`;
    }
    if (agent.key.includes('qa')) {
      return `[Deterministic QA/QC Audit] ${activeProject.code}: ${projQaqc.length} inspection/test log(s), ${failedQaqc.length} open or non-conforming record(s) requiring engineer sign-off.`;
    }
    if (agent.key.includes('cpm') || agent.key.includes('schedule')) {
      return `[Deterministic CPM Audit] ${activeProject.code}: ${projTasks.length} scheduled task(s), ${delayed.length} delayed activity/activities impacting critical path.`;
    }
    if (agent.key.includes('contract')) {
      return `[Deterministic Contract Audit] ${activeProject.code}: Adjusted contract ${formatCompactCurrency(contracts.adjustedContractValue, activeProject.currency)}, ${contracts.pendingApprovalCount} unapproved item(s).`;
    }
    return `[Deterministic Engineering Audit] ${activeProject.code} (${activeProject.designCode}): ${projCalcs.length} saved calculation(s), ${projTasks.length} task(s), ${failedQaqc.length} open QA/QC item(s).`;
  };

  const handleRunAgent = async (agent: AgentRecord, mode: 'server-ai' | 'deterministic') => {
    setErrMsg(null);
    setFeedback(null);
    setRunningId(agent.id);
    setSelectedAgentId(agent.id);
    try {
      const localSummary = buildDeterministicInspection(agent);
      let finalReport = localSummary;
      let modelNote = '';

      if (mode === 'server-ai') {
        const res = await fetch('/api/ai/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'gemini',
            model:
              agent.assignedModel === 'gemini-3.1-flash-lite'
                ? 'gemini-3.1-flash-lite'
                : 'gemini-4-hydrogen',
            prompt: `Agent Role: ${agent.role}\nScoped Tools: ${agent.tools.join(', ')}\nWorkspace Telemetry:\n${localSummary}\n\nProvide 3 verification checks and next recommended engineering action requiring Principal Engineer sign-off.`,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          text?: string;
          modelUsed?: string;
          model?: string;
          fallbackUsed?: boolean;
          fallbackReason?: string;
          error?: string;
        };
        if (!res.ok || !json.ok) {
          throw new Error(
            json.error || `Server AI returned HTTP ${res.status}. Use Deterministic Audit for offline inspection.`
          );
        }
        const usedModel = json.modelUsed || json.model || agent.assignedModel;
        modelNote = json.fallbackUsed
          ? ` via fallback ${usedModel} (${json.fallbackReason ?? 'primary unavailable'})`
          : ` via ${usedModel}`;
        finalReport = `[Model Used: ${usedModel}${json.fallbackUsed ? ' — Auto-Fallback' : ''}]\n\n${
          json.text || localSummary
        }`;
      }

      setAgentOutput((prev) => ({ ...prev, [agent.id]: finalReport }));
      await updateAgentState(agent.id, {
        status: 'Awaiting Approval',
        lastTask: `${mode === 'server-ai' ? `AI${modelNote}` : 'Deterministic'} audit staged on ${activeProject?.code ?? 'portfolio'}`,
      });
      setFeedback(
        `Agent '${agent.name}' staged recommendation${modelNote} and entered 'Awaiting Approval'. Human sign-off required.`
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Agent execution failed.');
    } finally {
      setRunningId(null);
    }
  };

  const handleConfirmApproval = async () => {
    if (!approveTarget) return;
    setErrMsg(null);
    try {
      await updateAgentState(approveTarget.id, {
        status: 'Idle',
        lastTask: `Approved by ${activeUser?.name ?? 'Engineer'} (${new Date().toISOString().slice(0, 10)})`,
      });
      setFeedback(`Human approval checkpoint cleared for '${approveTarget.name}'.`);
      setApproveTarget(null);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to approve agent checkpoint.');
    }
  };

  const activeOutputText = selectedAgentId ? agentOutput[selectedAgentId] : '';
  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cep-border)] pb-3">
        <div>
          <div className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--cep-vector)]">
            Module 22 · Scoped Engineering Agents &amp; Approval Gates
          </div>
          <h1 className="text-[20px] font-bold text-[var(--cep-text)]">AI Agents</h1>
          <p className="text-[12px] text-[var(--cep-muted)]">
            Specialized civil engineering agents with scoped tools, server-side AI or deterministic workspace audit modes, and mandatory human approval checkpoints.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard label="Registered Agents" value={counts.total} sub="Scoped tool permissions" accent="vector" />
        <KpiCard
          label="Awaiting Approval"
          value={counts.awaiting}
          sub="Requires engineer checkpoint"
          accent={counts.awaiting > 0 ? 'warn' : 'ok'}
        />
        <KpiCard label="Idle Ready" value={counts.idle} sub="Available for task dispatch" accent="ok" />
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

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {agents.map((agent) => (
          <div
            key={agent.id}
            className={`border rounded-[4px] bg-[var(--cep-surface)] p-4 flex flex-col justify-between gap-3 ${
              selectedAgentId === agent.id ? 'border-[var(--cep-vector)]' : 'border-[var(--cep-border)]'
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bot size={15} className="text-[var(--cep-vector)] shrink-0" />
                  <div>
                    <h2 className="text-[13px] font-bold text-[var(--cep-text)]">{agent.name}</h2>
                    <div className="font-mono-tech text-[10px] text-[var(--cep-muted)]">
                      {agent.role}
                    </div>
                  </div>
                </div>
                <StatusPill
                  tone={
                    agent.status === 'Awaiting Approval'
                      ? 'warn'
                      : agent.status === 'Idle'
                      ? 'ok'
                      : 'neutral'
                  }
                >
                  {agent.status}
                </StatusPill>
              </div>

              <div className="font-mono-tech text-[10px] text-[var(--cep-muted)]">
                Model: <span className="text-[var(--cep-text)]">{agent.assignedModel}</span>
              </div>

              <div className="flex flex-wrap gap-1">
                {agent.tools.map((t) => (
                  <span
                    key={t}
                    className="px-1.5 py-0.5 rounded-[2px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] font-mono-tech text-[10px] text-[var(--cep-muted)]"
                  >
                    {t}
                  </span>
                ))}
              </div>

              <div className="text-[11px] text-[var(--cep-muted)] bg-[var(--cep-canvas)]/60 border border-[var(--cep-border)] rounded-[3px] p-2">
                Last Run: {agent.lastTask}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--cep-border)]">
              <CommandButton
                disabled={!canOperate || runningId === agent.id}
                onClick={() => void handleRunAgent(agent, 'deterministic')}
              >
                <Play size={11} /> Deterministic Audit
              </CommandButton>
              <CommandButton
                variant="secondary"
                disabled={!canOperate || runningId === agent.id}
                onClick={() => void handleRunAgent(agent, 'server-ai')}
              >
                <Play size={11} /> Server AI
              </CommandButton>
              {agent.status === 'Awaiting Approval' && (
                <CommandButton
                  variant="ghost"
                  disabled={!canOperate}
                  onClick={() => setApproveTarget(agent)}
                >
                  <CheckCircle2 size={11} /> Approve Checkpoint
                </CommandButton>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 space-y-2">
        <div className="flex items-center gap-2">
          <ShieldAlert size={14} className="text-[var(--cep-vector)]" />
          <h3 className="text-[13px] font-bold uppercase tracking-[0.06em]">
            Agent Recommendation Transcript {selectedAgent ? `— ${selectedAgent.name}` : ''}
          </h3>
        </div>
        {activeOutputText ? (
          <pre className="whitespace-pre-wrap font-sans text-[12px] text-[var(--cep-text)] bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] p-3">
            {activeOutputText}
          </pre>
        ) : (
          <div className="text-[12px] text-[var(--cep-muted)] py-4">
            Run any agent in Deterministic Audit or Server AI mode to inspect its staged technical output prior to human sign-off.
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(approveTarget)}
        title="Approve Agent Checkpoint"
        description={
          approveTarget
            ? `Confirm engineering sign-off for '${approveTarget.name}' (${approveTarget.lastTask}) and return agent to Idle?`
            : ''
        }
        confirmLabel="Approve & Clear Gate"
        onConfirm={() => void handleConfirmApproval()}
        onCancel={() => setApproveTarget(null)}
      />
    </div>
  );
}
