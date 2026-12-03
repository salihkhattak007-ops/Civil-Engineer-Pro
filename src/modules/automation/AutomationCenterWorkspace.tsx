import React, { useMemo, useState } from 'react';
import { Play, Plus, Power, Trash2, Workflow } from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  DensityDataTable,
  KpiCard,
  StatusPill,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { AutomationTrigger, AutomationWorkflowRecord } from '../../types/domain';

const TRIGGERS: AutomationTrigger[] = [
  'CUBE_TEST_FAILED',
  'BOQ_OVER_BUDGET',
  'TASK_DELAYED',
  'PENDING_VARIATION_ORDER',
  'MANUAL',
];

export function AutomationCenterWorkspace() {
  const {
    snapshot,
    activeUser,
    saveAutomationWorkflow,
    runAutomationWorkflow,
    toggleAutomationWorkflow,
    deleteAutomationWorkflow,
  } = useAppState();

  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<AutomationTrigger>('CUBE_TEST_FAILED');
  const [conditionSummary, setConditionSummary] = useState('Measured cube strength < target 28-day MPa');
  const [actionType, setActionType] = useState('Stage NCR Alert & Audit Entry');
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [pendingApprovalRun, setPendingApprovalRun] = useState<AutomationWorkflowRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AutomationWorkflowRecord | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const canEdit = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;
  const workflows = snapshot?.automationWorkflows ?? [];

  const stats = useMemo(() => {
    const enabledCount = workflows.filter((w) => w.enabled).length;
    const totalRuns = workflows.reduce((s, w) => s + (w.runCount || 0), 0);
    const approvalGated = workflows.filter((w) => w.requiresApproval).length;
    return { total: workflows.length, enabledCount, totalRuns, approvalGated };
  }, [workflows]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setFeedback(null);
    try {
      const created = await saveAutomationWorkflow({
        name,
        trigger,
        conditionSummary,
        actionType,
        requiresApproval,
      });
      setFeedback(`Registered automation workflow '${created.name}' (${created.trigger}).`);
      setName('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create workflow.');
    }
  };

  const executeWorkflowNow = async (wf: AutomationWorkflowRecord) => {
    setErrMsg(null);
    setFeedback(null);
    try {
      const res = await runAutomationWorkflow(wf.id);
      setFeedback(
        `${res.triggered ? 'TRIGGERED' : 'CLEAR'}: ${res.outcomeSummary}`
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to execute workflow.');
    }
  };

  const handleRunClick = (wf: AutomationWorkflowRecord) => {
    if (wf.requiresApproval) {
      setPendingApprovalRun(wf);
      return;
    }
    void executeWorkflowNow(wf);
  };

  const columns: TableColumn<AutomationWorkflowRecord>[] = [
    {
      key: 'name',
      header: 'Workflow',
      render: (w) => (
        <div>
          <div className="font-sans text-[12px] font-bold text-[var(--cep-text)]">{w.name}</div>
          <div className="font-mono-tech text-[10px] text-[var(--cep-muted)]">{w.conditionSummary}</div>
        </div>
      ),
    },
    {
      key: 'trigger',
      header: 'Trigger',
      render: (w) => <StatusPill tone="neutral">{w.trigger}</StatusPill>,
    },
    {
      key: 'action',
      header: 'Action',
      render: (w) => <span className="font-sans text-[11px]">{w.actionType}</span>,
    },
    {
      key: 'gate',
      header: 'Gate',
      render: (w) => (
        <StatusPill tone={w.requiresApproval ? 'warn' : 'ok'}>
          {w.requiresApproval ? 'Approval Required' : 'Auto'}
        </StatusPill>
      ),
    },
    {
      key: 'state',
      header: 'State',
      render: (w) => (
        <StatusPill tone={w.enabled ? 'ok' : 'neutral'}>
          {w.enabled ? 'Enabled' : 'Paused'}
        </StatusPill>
      ),
    },
    {
      key: 'runs',
      header: 'Runs',
      align: 'right',
      render: (w) => w.runCount,
    },
    {
      key: 'outcome',
      header: 'Last Evaluation',
      render: (w) => (
        <span className="font-sans text-[11px] text-[var(--cep-muted)] line-clamp-2">
          {w.lastOutcome}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (w) => (
        <div className="flex items-center justify-end gap-1">
          <CommandButton
            variant="secondary"
            disabled={!canEdit}
            onClick={() => handleRunClick(w)}
            title="Evaluate workflow against live IndexedDB state"
          >
            <Play size={11} /> Run
          </CommandButton>
          <CommandButton
            variant="ghost"
            disabled={!canEdit}
            onClick={() => {
              setErrMsg(null);
              setFeedback(null);
              void toggleAutomationWorkflow(w.id)
                .then((updated) =>
                  setFeedback(
                    `Workflow '${updated.name}' ${updated.enabled ? 'enabled' : 'paused'}.`
                  )
                )
                .catch((err) =>
                  setErrMsg(err instanceof Error ? err.message : 'Failed to toggle workflow.')
                );
            }}
            title="Enable or pause workflow"
          >
            <Power size={11} />
          </CommandButton>
          <CommandButton
            variant="ghost"
            disabled={!canEdit}
            onClick={() => setDeleteTarget(w)}
            title="Delete workflow"
          >
            <Trash2 size={11} />
          </CommandButton>
        </div>
      ),
    },
  ];

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="border-b border-[var(--cep-border)] pb-3">
        <div className="font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[var(--cep-vector)]">
          Module 23 · Deterministic Event Rules &amp; Approval Workflows
        </div>
        <h1 className="text-[20px] font-bold text-[var(--cep-text)]">Automation Center</h1>
        <p className="text-[12px] text-[var(--cep-muted)]">
          Evaluates triggers deterministically across IndexedDB QA/QC tests, BOQ ceilings, CPM delays, and Variation Orders with explicit human approval gates.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard label="Workflows" value={stats.total} sub="Saved automation rules" accent="vector" />
        <KpiCard label="Enabled Rules" value={stats.enabledCount} sub="Active monitors" accent="ok" />
        <KpiCard label="Approval Gated" value={stats.approvalGated} sub="Require confirmation" accent="warn" />
        <KpiCard label="Total Executions" value={stats.totalRuns} sub="Logged in audit trail" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form
          onSubmit={handleCreate}
          className="xl:col-span-4 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-4 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Workflow size={14} className="text-[var(--cep-vector)]" />
            <h2 className="text-[13px] font-bold uppercase tracking-[0.06em]">
              Build Automation Rule
            </h2>
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Workflow Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Pending VO Escalation Monitor"
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px]"
              required
            />
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Trigger Condition
            </label>
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px]"
            >
              {TRIGGERS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Condition Summary
            </label>
            <input
              type="text"
              value={conditionSummary}
              onChange={(e) => setConditionSummary(e.target.value)}
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px]"
            />
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--cep-muted)] mb-1">
              Action Type
            </label>
            <input
              type="text"
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className="w-full bg-[var(--cep-canvas)] border border-[var(--cep-border)] rounded-[3px] px-2.5 py-1.5 text-[12px]"
            />
          </div>

          <label className="flex items-center gap-2 text-[11px] text-[var(--cep-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={requiresApproval}
              onChange={(e) => setRequiresApproval(e.target.checked)}
            />
            Require human confirmation checkpoint before execution
          </label>

          {errMsg && (
            <div className="text-[11px] text-[var(--cep-danger)] bg-[var(--cep-danger)]/10 border border-[var(--cep-danger)]/40 rounded-[3px] px-2.5 py-1.5">
              {errMsg}
            </div>
          )}
          {feedback && (
            <div className="text-[11px] text-[var(--cep-ok)] bg-[var(--cep-ok)]/10 border border-[var(--cep-ok)]/40 rounded-[3px] px-2.5 py-1.5">
              {feedback}
            </div>
          )}

          <CommandButton type="submit" disabled={!canEdit} className="w-full justify-center">
            <Plus size={12} /> Save Workflow Rule
          </CommandButton>
        </form>

        <div className="xl:col-span-8 space-y-2">
          <div className="label-caps text-[var(--cep-text-muted)]">Automation Rule Ledger</div>
          <DensityDataTable
            rows={workflows}
            columns={columns}
            emptyTitle="No automation workflows configured"
            emptyDescription="Build a deterministic workflow rule to monitor QA/QC, BOQ, CPM schedules, and VOs."
          />
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingApprovalRun)}
        title="Confirm Gated Workflow Execution"
        description={
          pendingApprovalRun
            ? `Workflow '${pendingApprovalRun.name}' (${pendingApprovalRun.trigger}) requires human confirmation before executing '${pendingApprovalRun.actionType}'. Proceed?`
            : ''
        }
        confirmLabel="Execute Workflow"
        onConfirm={() => {
          const target = pendingApprovalRun;
          setPendingApprovalRun(null);
          if (target) void executeWorkflowNow(target);
        }}
        onCancel={() => setPendingApprovalRun(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Automation Workflow"
        description={
          deleteTarget
            ? `Delete workflow '${deleteTarget.name}' from the workspace & cloud registry?`
            : ''
        }
        confirmLabel="Delete Workflow"
        destructive
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) {
            setErrMsg(null);
            setFeedback(null);
            void deleteAutomationWorkflow(target.id)
              .then(() => setFeedback(`Deleted workflow '${target.name}'.`))
              .catch((err) =>
                setErrMsg(err instanceof Error ? err.message : 'Failed to delete workflow.')
              );
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
