import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ConstructionFieldNotesSection } from './ConstructionFieldNotesSection';
import { CpmProgressSummaryPanel } from './CpmProgressSummaryPanel';
import { CpmScheduleImportPanel } from './CpmScheduleImportPanel';
import {
  calculateFinishDateFromStartAndDuration,
  isoToUtcMs,
  splitActivityCodeAndName,
  type ImportedCpmActivity,
} from '../../engineering/cpmScheduleImport';
import {
  CommandButton,
  StatusPill,
  type PillTone,
} from '../../components/ui/TechnicalPrimitives';
import {
  solveCpmAndEvm,
  summarizeCpmProgress,
  type CpmNode,
} from '../../engineering/construction';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { TaskPriority, TaskRecord, TaskStatus } from '../../types/domain';

const MS_PER_DAY = 86_400_000;
const GANTT_ROW_HEIGHT = 38;
const GANTT_SVG_WIDTH = 245;
const GANTT_PAD_LEFT = 8;
const GANTT_CHART_WIDTH = 190;

function taskStatusTone(status: TaskStatus): PillTone {
  if (status === 'Completed') return 'ok';
  if (status === 'Delayed') return 'err';
  if (status === 'In Progress' || status === 'Review') return 'vector';
  return 'neutral';
}

function resolveNodeScheduleDisplay(
  node: CpmNode,
  projectStartDate: string | undefined,
  rowIndex: number
) {
  const { activityCode, activityName } = splitActivityCodeAndName(
    node.task.activityCode,
    node.task.title,
    rowIndex + 1
  );
  const baseProjectStart = projectStartDate || '2026-04-01';
  const plannedStartDate =
    node.task.plannedStartDate ||
    calculateFinishDateFromStartAndDuration(baseProjectStart, node.es) ||
    baseProjectStart;
  const plannedDurationDays = Math.max(
    1,
    node.task.plannedDurationDays ?? node.durationDays ?? 5
  );
  const plannedFinishDate =
    calculateFinishDateFromStartAndDuration(plannedStartDate, plannedDurationDays) ||
    node.task.plannedFinishDate ||
    node.task.dueDate;

  return {
    activityCode,
    activityName,
    plannedStartDate,
    plannedDurationDays,
    plannedFinishDate,
  };
}

export function ConstructionManagementWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createTask,
    importTasks,
    updateTask,
    deleteTask,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const tasks = snapshot?.tasks ?? [];

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [inputMode, setInputMode] = useState<'manual' | 'file'>('manual');
  const [editingDateCell, setEditingDateCell] = useState<{
    taskId: string;
    field: 'plannedStartDate';
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';
  const targetProject = projects.find((p) => p.id === targetProjectId) ?? null;

  const projectTasks = useMemo(
    () => tasks.filter((t) => !targetProjectId || t.projectId === targetProjectId),
    [targetProjectId, tasks]
  );

  // Manual Activity Input State
  const [activityCode, setActivityCode] = useState('');
  const [title, setTitle] = useState('');
  const [discipline, setDiscipline] = useState('Structural Engineering');
  const [plannedStartDate, setPlannedStartDate] = useState(
    () => targetProject?.startDate || new Date().toISOString().slice(0, 10)
  );
  const [plannedDurationDays, setPlannedDurationDays] = useState('7');
  const [progressPct, setProgressPct] = useState('0');
  const [startOffsetDays] = useState('0');
  const [predecessorId, setPredecessorId] = useState('');
  const [plannedValue, setPlannedValue] = useState('5000000');
  const [actualCost, setActualCost] = useState('0');
  const [priority, setPriority] = useState<TaskPriority>('High');

  const [deleteTarget, setDeleteTarget] = useState<TaskRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const cpm = useMemo(() => solveCpmAndEvm(projectTasks), [projectTasks]);
  const cpmSummary = useMemo(() => summarizeCpmProgress(cpm), [cpm]);

  // Deterministically calculated Planned Finish in Manual Form
  const calculatedPlannedFinish = useMemo(
    () =>
      calculateFinishDateFromStartAndDuration(
        plannedStartDate,
        Math.max(1, Number(plannedDurationDays) || 1)
      ),
    [plannedDurationDays, plannedStartDate]
  );

  // Precompute row display models and calendar-aligned Gantt bar coordinates
  const ganttLayout = useMemo(() => {
    const rawRows = cpm.nodes.map((node, rowIndex) => {
      const disp = resolveNodeScheduleDisplay(node, targetProject?.startDate, rowIndex);
      return {
        node,
        rowIndex,
        disp,
        pStartMs: isoToUtcMs(disp.plannedStartDate),
        pFinishMs: isoToUtcMs(disp.plannedFinishDate),
      };
    });

    const allStartMs: number[] = [];
    const allFinishMs: number[] = [];
    for (const r of rawRows) {
      if (r.pStartMs !== null) allStartMs.push(r.pStartMs);
      if (r.pFinishMs !== null) allFinishMs.push(r.pFinishMs);
    }

    const minMs =
      allStartMs.length > 0 ? Math.min(...allStartMs) : Date.UTC(2026, 3, 1);
    const rawMaxMs =
      allFinishMs.length > 0 ? Math.max(...allFinishMs) : minMs + 10 * MS_PER_DAY;
    const maxMs = Math.max(minMs + 5 * MS_PER_DAY, rawMaxMs);
    const spanMs = Math.max(MS_PER_DAY, maxMs - minMs);
    const totalSpanDays = Math.max(10, cpm.projectDurationDays);

    const msToX = (ms: number) =>
      GANTT_PAD_LEFT +
      Math.max(0, Math.min(1, (ms - minMs) / spanMs)) * GANTT_CHART_WIDTH;

    const rows = rawRows.map((r) => {
      const pStartX =
        r.pStartMs !== null
          ? msToX(r.pStartMs)
          : GANTT_PAD_LEFT + (r.node.es / totalSpanDays) * GANTT_CHART_WIDTH;
      const pEndX =
        r.pFinishMs !== null
          ? msToX(r.pFinishMs)
          : pStartX + (r.node.durationDays / totalSpanDays) * GANTT_CHART_WIDTH;
      const pBarW = Math.max(10, pEndX - pStartX);
      const pFillW = Math.round((pBarW * r.node.task.progress) / 100);

      return {
        ...r,
        pStartX,
        pBarW,
        pFillW,
      };
    });

    const rowIdxByTaskId = new Map<string, number>();
    rows.forEach((r, idx) => rowIdxByTaskId.set(r.node.task.id, idx));

    // Build dynamic Finish-to-Start SVG connector paths between linked or sequential activities
    const connectors: Array<{
      id: string;
      d: string;
      isCritical: boolean;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    }> = [];

    rows.forEach((succ, succIdx) => {
      const explicitPredIndices = (succ.node.task.predecessorIds ?? [])
        .map((pid) => rowIdxByTaskId.get(pid))
        .filter((idx): idx is number => idx !== undefined && idx !== succIdx);

      // Connect from explicit predecessors, or dynamically from the previous activity row when no predecessor IDs are set
      const predIndices =
        explicitPredIndices.length > 0
          ? explicitPredIndices
          : succIdx > 0
          ? [succIdx - 1]
          : [];

      for (const predIdx of predIndices) {
        const pred = rows[predIdx];
        if (!pred) continue;

        const x1 = pred.pStartX + pred.pBarW;
        const y1 = predIdx * GANTT_ROW_HEIGHT + 19;
        const x2 = succ.pStartX;
        const y2 = succIdx * GANTT_ROW_HEIGHT + 19;

        let d: string;
        if (x2 >= x1 + 6) {
          const midX = x1 + Math.min(10, Math.max(4, (x2 - x1) / 2));
          d = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
        } else {
          const rX = Math.min(GANTT_SVG_WIDTH - 5, x1 + 6);
          const stepY = y1 < y2 ? y1 + 16 : y1 - 16;
          const lX = Math.max(3, x2 - 7);
          d = `M ${x1} ${y1} L ${rX} ${y1} L ${rX} ${stepY} L ${lX} ${stepY} L ${lX} ${y2} L ${x2} ${y2}`;
        }

        connectors.push({
          id: `${pred.node.task.id}->${succ.node.task.id}`,
          d,
          isCritical: pred.node.isCritical && succ.node.isCritical,
          fromX: x1,
          fromY: y1,
          toX: x2,
          toY: y2,
        });
      }
    });

    const startIso =
      allStartMs.length > 0
        ? new Date(minMs).toISOString().slice(0, 10)
        : targetProject?.startDate || '—';
    const finishIso =
      allFinishMs.length > 0
        ? new Date(rawMaxMs).toISOString().slice(0, 10)
        : targetProject?.completionDate || '—';

    return {
      rows,
      connectors,
      startDate: startIso,
      finishDate: finishIso,
    };
  }, [cpm.nodes, cpm.projectDurationDays, targetProject?.completionDate, targetProject?.startDate]);

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const openManualAddModal = () => {
    setActivityCode(`A${1000 + (projectTasks.length + 1) * 10}`);
    setPlannedStartDate(targetProject?.startDate || new Date().toISOString().slice(0, 10));
    setInputMode('manual');
    setAddOpen(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetProjectId) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      const pDur = Math.max(1, Math.trunc(Number(plannedDurationDays) || 1));
      const pct = Math.min(100, Math.max(0, Math.round(Number(progressPct) || 0)));

      const created = await createTask({
        projectId: targetProjectId,
        activityCode: activityCode.trim() || `A${1000 + (projectTasks.length + 1) * 10}`,
        title: title.trim(),
        discipline,
        durationDays: pDur,
        plannedStartDate,
        plannedDurationDays: pDur,
        plannedFinishDate: calculatedPlannedFinish,
        dueDate: calculatedPlannedFinish,
        startOffsetDays: Number(startOffsetDays),
        predecessorIds: predecessorId ? [predecessorId] : [],
        plannedValue: Number(plannedValue),
        actualCost: Number(actualCost),
        priority,
        status: pct >= 100 ? 'Completed' : pct > 0 ? 'In Progress' : 'Pending',
        progress: pct,
      });
      setTitle('');
      setProgressPct('0');
      setAddOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: `Added CPM activity '${created.activityCode} — ${created.title}' (${created.plannedStartDate} → ${created.plannedFinishDate}, ${created.plannedDurationDays}d).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to create schedule task.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleImportSchedule = async (
    activities: ImportedCpmActivity[],
    options: { replaceExisting: boolean; syncProjectDates: boolean; sourceLabel: string }
  ) => {
    if (!targetProjectId) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      const imported = await importTasks(targetProjectId, activities, options);
      setAddOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: `Imported ${imported.length} CPM schedule ${
          imported.length === 1 ? 'activity' : 'activities'
        } (${options.sourceLabel}).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to import schedule file.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCycleProgress = async (task: TaskRecord) => {
    const nextProgress = task.progress >= 100 ? 0 : Math.min(100, task.progress + 25);
    const nextStatus: TaskStatus =
      nextProgress === 100 ? 'Completed' : nextProgress > 0 ? 'In Progress' : 'Pending';
    try {
      await updateTask(task.id, { progress: nextProgress, status: nextStatus });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to update task.',
      });
    }
  };

  const handleInlineScheduleEdit = async (
    task: TaskRecord,
    currentDisp: ReturnType<typeof resolveNodeScheduleDisplay>,
    patch: {
      plannedStartDate?: string;
      plannedDurationDays?: number;
    }
  ) => {
    const nextPStart = (patch.plannedStartDate ?? currentDisp.plannedStartDate).trim();
    const nextPDur = Math.max(
      1,
      Math.trunc(Number(patch.plannedDurationDays ?? currentDisp.plannedDurationDays) || 1)
    );
    const nextPFinish =
      calculateFinishDateFromStartAndDuration(nextPStart, nextPDur) ||
      currentDisp.plannedFinishDate;

    try {
      await updateTask(task.id, {
        plannedStartDate: nextPStart,
        plannedDurationDays: nextPDur,
        durationDays: nextPDur,
        plannedFinishDate: nextPFinish,
        dueDate: nextPFinish,
      });

      // Dynamically cascade Finish-to-Start planned date changes to connected successor activities
      if (
        (patch.plannedStartDate !== undefined || patch.plannedDurationDays !== undefined) &&
        nextPFinish !== currentDisp.plannedFinishDate
      ) {
        const oldFinishByTaskId = new Map<string, string>();
        const newFinishByTaskId = new Map<string, string>();
        const changedIds = new Set<string>([task.id]);

        ganttLayout.rows.forEach((r) => {
          oldFinishByTaskId.set(r.node.task.id, r.disp.plannedFinishDate);
          newFinishByTaskId.set(r.node.task.id, r.disp.plannedFinishDate);
        });
        newFinishByTaskId.set(task.id, nextPFinish);

        for (let i = 0; i < ganttLayout.rows.length; i++) {
          const r = ganttLayout.rows[i];
          const tid = r.node.task.id;
          if (tid === task.id) continue;

          const explicitPreds = (r.node.task.predecessorIds ?? []).filter((pid) =>
            newFinishByTaskId.has(pid)
          );
          const effectivePreds =
            explicitPreds.length > 0
              ? explicitPreds
              : i > 0 &&
                r.disp.plannedStartDate ===
                  oldFinishByTaskId.get(ganttLayout.rows[i - 1].node.task.id)
              ? [ganttLayout.rows[i - 1].node.task.id]
              : [];

          if (
            effectivePreds.length > 0 &&
            effectivePreds.some((pid) => changedIds.has(pid))
          ) {
            const predFinishes = effectivePreds
              .map((pid) => newFinishByTaskId.get(pid) ?? '')
              .filter(Boolean)
              .sort();
            const latestPredFinish = predFinishes[predFinishes.length - 1];
            if (latestPredFinish && latestPredFinish !== r.disp.plannedStartDate) {
              const cascadedFinish = calculateFinishDateFromStartAndDuration(
                latestPredFinish,
                r.disp.plannedDurationDays
              );
              newFinishByTaskId.set(tid, cascadedFinish);
              changedIds.add(tid);
              await updateTask(tid, {
                plannedStartDate: latestPredFinish,
                plannedFinishDate: cascadedFinish,
                dueDate: cascadedFinish,
              });
            }
          }
        }
      }
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to update schedule dates.',
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await deleteTask(target.id);
      setStatusMessage({ tone: 'ok', text: `Deleted schedule task '${target.title}'.` });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete task.',
      });
    }
  };

  const currency = targetProject?.currency ?? 'PKR';

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              14 · CONSTRUCTION MANAGEMENT (CPM &amp; EVM)
            </span>
            <StatusPill tone="vector">Duration: {cpm.projectDurationDays} Days</StatusPill>
            <StatusPill tone="neutral">
              Schedule: {ganttLayout.startDate} → {ganttLayout.finishDate}
            </StatusPill>
            <StatusPill tone={cpm.evm.spi >= 0.95 ? 'ok' : 'warn'}>
              SPI {cpm.evm.spi.toFixed(2)} · CPI {cpm.evm.cpi.toFixed(2)}
            </StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Critical Path Method (CPM) Gantt &amp; Earned Value Dashboard
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Compute Start + Duration → Finish and live connected Gantt bars next to Status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Filter construction schedule by project"
            value={targetProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] max-w-[230px]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
          <CommandButton
            variant="secondary"
            size="sm"
            disabled={!canSave || !targetProjectId}
            onClick={() => {
              setInputMode('file');
              setAddOpen(true);
            }}
          >
            <Upload className="h-3.5 w-3.5" />
            Import PDF / P6 / Excel
          </CommandButton>
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canSave || !targetProjectId}
            onClick={openManualAddModal}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Activity
          </CommandButton>
        </div>
      </section>

      {statusMessage ? (
        <div
          className={`flex items-center justify-between gap-2 border px-3 py-2 rounded-[4px] text-[12px] ${
            statusMessage.tone === 'err'
              ? 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
              : 'border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            aria-label="Dismiss construction status"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* EVM KPI Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Planned Value (PV)</div>
          <div className="font-mono-tech text-[15px] font-semibold text-[var(--cep-text)] tabular-nums">
            {formatCompactCurrency(cpm.evm.totalPlannedValue, currency)}
          </div>
        </div>
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Earned Value (EV)</div>
          <div className="font-mono-tech text-[15px] font-semibold text-[var(--cep-vector)] tabular-nums">
            {formatCompactCurrency(cpm.evm.earnedValue, currency)}
          </div>
        </div>
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Actual Cost (AC)</div>
          <div className="font-mono-tech text-[15px] font-semibold text-[var(--cep-warn)] tabular-nums">
            {formatCompactCurrency(cpm.evm.actualCost, currency)}
          </div>
        </div>
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
          <div className="label-caps text-[var(--cep-text-muted)]">Est. At Completion (EAC)</div>
          <div className="font-mono-tech text-[15px] font-semibold text-[var(--cep-ok)] tabular-nums">
            {formatCompactCurrency(cpm.evm.estimateAtCompletion, currency)}
          </div>
        </div>
      </section>

      {cpm.hasCycle ? (
        <div className="border border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] px-3 py-2 rounded-[4px] text-[12px] text-[var(--cep-warn)] flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Predecessor dependency cycle detected — fallback sequential ordering applied.</span>
        </div>
      ) : null}

      {/* Critical Path Progress & Duration Summary Dashboard */}
      <CpmProgressSummaryPanel summary={cpmSummary} />

      {/* Unified Schedule Table + Inline Connected Gantt Chart Fitted Directly Next to Status */}
      <section className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)]">
          <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            CPM Schedule &amp; Dynamic Connected Gantt (Critical = Amber · Standard = Cyan · Arrows = Linked Network)
          </span>
          <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)]">
            {ganttLayout.startDate} → {ganttLayout.finishDate} · {ganttLayout.rows.length} activities ·{' '}
            {ganttLayout.connectors.length} dynamic links
          </span>
        </div>

        {ganttLayout.rows.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <div className="text-[13px] font-semibold text-[var(--cep-text)]">
              No construction schedule tasks
            </div>
            <div className="text-[12px] text-[var(--cep-text-muted)]">
              Click Add Activity or Import PDF / P6 / Excel to create a CPM task with schedule dates.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="h-9 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] text-[10px] leading-tight font-semibold uppercase tracking-wide text-[var(--cep-text-muted)]">
                  <th className="px-1.5 py-1">Activity Code</th>
                  <th className="px-1.5 py-1">Activity Name</th>
                  <th className="px-1.5 py-1">Start</th>
                  <th className="px-1.5 py-1 text-right">Duration</th>
                  <th className="px-1.5 py-1">Finish</th>
                  <th className="px-1.5 py-1 text-right">%</th>
                  <th className="px-1.5 py-1">Status</th>
                  <th className="px-2 py-1 border-l border-[var(--cep-border)] bg-[var(--cep-canvas)] w-[245px] min-w-[235px]">
                    <div className="flex items-center justify-between gap-2 font-mono-tech text-[9.5px] text-[var(--cep-text-secondary)]">
                      <span>{ganttLayout.startDate}</span>
                      <span className="text-[var(--cep-vector)] font-semibold">
                        GANTT CHART
                      </span>
                      <span>{ganttLayout.finishDate}</span>
                    </div>
                  </th>
                  <th className="px-1.5 py-1 text-right">Del</th>
                </tr>
              </thead>
              <tbody>
                {ganttLayout.rows.map((r, rowIdx) => {
                  const { node, disp } = r;
                  const isEditingPlannedStart =
                    editingDateCell?.taskId === node.task.id &&
                    editingDateCell.field === 'plannedStartDate';

                  return (
                    <tr
                      key={node.task.id}
                      className="h-[38px] border-b border-[var(--cep-border)] hover:bg-[var(--cep-surface-alt)] transition-colors"
                    >
                      <td className="px-1.5 py-0.5 align-middle whitespace-nowrap">
                        <span className="font-mono-tech text-[10.5px] font-semibold text-[var(--cep-vector)]">
                          {disp.activityCode}
                        </span>
                      </td>
                      <td className="px-1.5 py-0.5 align-middle">
                        <span
                          className="font-sans text-[11.5px] font-medium text-[var(--cep-text)] truncate block max-w-[160px] xl:max-w-[210px]"
                          title={disp.activityName}
                        >
                          {disp.activityName}
                        </span>
                      </td>
                      <td className="px-1.5 py-0.5 align-middle whitespace-nowrap">
                        {canSave && isEditingPlannedStart ? (
                          <input
                            type="date"
                            autoFocus
                            aria-label={`Start date for ${disp.activityCode}`}
                            value={disp.plannedStartDate}
                            onBlur={() => setEditingDateCell(null)}
                            onChange={(e) => {
                              void handleInlineScheduleEdit(node.task, disp, {
                                plannedStartDate: e.target.value,
                              });
                              setEditingDateCell(null);
                            }}
                            className="h-6 w-[105px] px-1 font-mono-tech text-[10.5px] rounded-[3px] border border-[var(--cep-vector)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                          />
                        ) : (
                          <button
                            type="button"
                            disabled={!canSave}
                            onClick={() =>
                              setEditingDateCell({
                                taskId: node.task.id,
                                field: 'plannedStartDate',
                              })
                            }
                            title="Click to edit Start date"
                            className="font-mono-tech text-[10.5px] tracking-tight text-[var(--cep-text)] hover:text-[var(--cep-vector)] cursor-pointer"
                          >
                            {disp.plannedStartDate}
                          </button>
                        )}
                      </td>
                      <td className="px-1.5 py-0.5 align-middle text-right whitespace-nowrap">
                        {canSave ? (
                          <div className="inline-flex items-center gap-0.5">
                            <input
                              type="number"
                              min={1}
                              aria-label={`Duration for ${disp.activityCode}`}
                              value={disp.plannedDurationDays}
                              onChange={(e) =>
                                void handleInlineScheduleEdit(node.task, disp, {
                                  plannedDurationDays: Math.max(1, Number(e.target.value) || 1),
                                })
                              }
                              className="h-5 w-8 px-1 text-right font-mono-tech text-[10.5px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <span className="font-mono-tech text-[9.5px] text-[var(--cep-text-muted)]">
                              d
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono-tech text-[10.5px]">
                            {disp.plannedDurationDays}d
                          </span>
                        )}
                      </td>
                      <td className="px-1.5 py-0.5 align-middle whitespace-nowrap">
                        <span className="font-mono-tech text-[10.5px] tracking-tight text-[var(--cep-vector)]">
                          {disp.plannedFinishDate}
                        </span>
                      </td>
                      <td className="px-1.5 py-0.5 align-middle text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!canSave}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleCycleProgress(node.task);
                          }}
                          className="font-mono-tech text-[10.5px] px-1.5 py-0.5 rounded-[3px] border border-[var(--cep-border)] hover:border-[var(--cep-vector)] text-[var(--cep-text)] cursor-pointer"
                          title="Click to advance task progress by +25%"
                        >
                          {node.task.progress}%
                        </button>
                      </td>
                      <td className="px-1.5 py-0.5 align-middle whitespace-nowrap">
                        <StatusPill tone={taskStatusTone(node.task.status)}>
                          {node.task.status}
                        </StatusPill>
                      </td>

                      {/* Multi-row aligned Connected Gantt Chart cell fitted right next to Status */}
                      {rowIdx === 0 ? (
                        <td
                          rowSpan={ganttLayout.rows.length}
                          className="p-0 align-top border-l border-[var(--cep-border)] bg-[var(--cep-canvas)] w-[245px] min-w-[235px]"
                        >
                          <svg
                            width={GANTT_SVG_WIDTH}
                            height={ganttLayout.rows.length * GANTT_ROW_HEIGHT}
                            viewBox={`0 0 ${GANTT_SVG_WIDTH} ${
                              ganttLayout.rows.length * GANTT_ROW_HEIGHT
                            }`}
                            className="w-full block"
                            role="img"
                            aria-label="Critical Path Method Gantt Chart"
                          >
                            <defs>
                              <marker
                                id="cpm-arrow-crit"
                                viewBox="0 0 8 8"
                                refX="7"
                                refY="4"
                                markerWidth="5"
                                markerHeight="5"
                                orient="auto"
                              >
                                <path d="M 0 1 L 7 4 L 0 7 z" fill="#F59E0B" />
                              </marker>
                              <marker
                                id="cpm-arrow-norm"
                                viewBox="0 0 8 8"
                                refX="7"
                                refY="4"
                                markerWidth="5"
                                markerHeight="5"
                                orient="auto"
                              >
                                <path d="M 0 1 L 7 4 L 0 7 z" fill="#00B4D8" />
                              </marker>
                            </defs>

                            {/* Vertical quarter-grid lines across the timeline */}
                            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                              const gx = Math.round(
                                GANTT_PAD_LEFT + frac * GANTT_CHART_WIDTH
                              );
                              return (
                                <line
                                  key={frac}
                                  x1={gx}
                                  y1={0}
                                  x2={gx}
                                  y2={ganttLayout.rows.length * GANTT_ROW_HEIGHT}
                                  stroke="rgba(35,50,81,0.3)"
                                  strokeDasharray="2 2"
                                  strokeWidth="1"
                                />
                              );
                            })}

                            {/* Horizontal row dividers and Planned / Actual bars per row */}
                            {ganttLayout.rows.map((item, idx) => {
                              const yTop = idx * GANTT_ROW_HEIGHT;
                              const barColor = item.node.isCritical ? '#F59E0B' : '#00B4D8';
                              return (
                                <g key={item.node.task.id}>
                                  <line
                                    x1={0}
                                    y1={yTop + GANTT_ROW_HEIGHT}
                                    x2={GANTT_SVG_WIDTH}
                                    y2={yTop + GANTT_ROW_HEIGHT}
                                    stroke="rgba(35,50,81,0.45)"
                                    strokeWidth="1"
                                  />
                                  {/* Planned Bar Track */}
                                  <rect
                                    x={item.pStartX}
                                    y={yTop + 12}
                                    width={item.pBarW}
                                    height={14}
                                    rx="2"
                                    fill={
                                      item.node.isCritical
                                        ? 'rgba(245,158,11,0.22)'
                                        : 'rgba(0,180,216,0.2)'
                                    }
                                    stroke={barColor}
                                    strokeWidth="1.25"
                                  />
                                  {/* Planned Bar Progress Fill */}
                                  {item.pFillW > 0 ? (
                                    <rect
                                      x={item.pStartX}
                                      y={yTop + 12}
                                      width={item.pFillW}
                                      height={14}
                                      rx="2"
                                      fill={barColor}
                                      opacity="0.75"
                                    />
                                  ) : null}
                                  {/* Inline Bar Label */}
                                  <text
                                    x={Math.min(
                                      GANTT_SVG_WIDTH - 48,
                                      item.pStartX + item.pBarW + 5
                                    )}
                                    y={yTop + 22}
                                    fill="#94A3B8"
                                    fontSize="9"
                                    fontFamily="JetBrains Mono, monospace"
                                  >
                                    {item.disp.plannedDurationDays}d·{item.node.task.progress}%
                                  </text>
                                </g>
                              );
                            })}

                            {/* Dynamic Dependency Connector Lines & Arrowheads Connecting Activities */}
                            {ganttLayout.connectors.map((conn) => (
                              <g key={conn.id}>
                                <path
                                  d={conn.d}
                                  fill="none"
                                  stroke={conn.isCritical ? '#F59E0B' : '#00B4D8'}
                                  strokeWidth="1.35"
                                  markerEnd={
                                    conn.isCritical
                                      ? 'url(#cpm-arrow-crit)'
                                      : 'url(#cpm-arrow-norm)'
                                  }
                                  opacity="0.95"
                                />
                                <circle
                                  cx={conn.fromX}
                                  cy={conn.fromY}
                                  r="2"
                                  fill={conn.isCritical ? '#F59E0B' : '#00B4D8'}
                                />
                              </g>
                            ))}
                          </svg>
                        </td>
                      ) : null}

                      <td className="px-1.5 py-0.5 align-middle text-right whitespace-nowrap">
                        {canSave ? (
                          <button
                            type="button"
                            aria-label={`Delete task ${node.task.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(node.task);
                            }}
                            className="p-1 rounded-[3px] border border-[var(--cep-border)] hover:border-[var(--cep-err)] text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConstructionFieldNotesSection
        project={targetProject}
        canSave={canSave}
        onStatus={setStatusMessage}
      />

      {addOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-cpm-task-title"
        >
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)] shrink-0">
              <h2
                id="add-cpm-task-title"
                className="text-[13px] font-semibold text-[var(--cep-text)] flex items-center gap-1.5"
              >
                <CheckCircle2 className="h-4 w-4 text-[var(--cep-vector)]" />
                Add CPM Schedule Activity
              </h2>
              <button
                type="button"
                aria-label="Close Add Activity modal"
                onClick={() => setAddOpen(false)}
                className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Mode Switcher: Manual Input vs Schedule File Import (PDF / Primavera P6 / Excel) */}
            <div
              className="flex items-center gap-1 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 py-1.5 shrink-0"
              role="tablist"
              aria-label="CPM input method"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'manual'}
                onClick={() => setInputMode('manual')}
                className={`px-2.5 py-1 rounded-[3px] text-[11.5px] font-medium cursor-pointer transition-colors ${
                  inputMode === 'manual'
                    ? 'bg-[var(--cep-vector)] text-slate-950'
                    : 'text-[var(--cep-text-secondary)] hover:bg-[var(--cep-surface)]'
                }`}
              >
                Manual Input
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'file'}
                onClick={() => setInputMode('file')}
                className={`px-2.5 py-1 rounded-[3px] text-[11.5px] font-medium cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                  inputMode === 'file'
                    ? 'bg-[var(--cep-vector)] text-slate-950'
                    : 'text-[var(--cep-text-secondary)] hover:bg-[var(--cep-surface)]'
                }`}
              >
                <Upload className="h-3 w-3" />
                File Import (PDF / P6 / Excel)
              </button>
            </div>

            <div className="overflow-y-auto">
              {inputMode === 'manual' ? (
                <form onSubmit={(e) => void handleCreateTask(e)} className="p-3 space-y-3">
                  {/* Row 1: Activity Code & Activity Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label
                        htmlFor="tsk-code"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Activity Code *
                      </label>
                      <input
                        id="tsk-code"
                        required
                        type="text"
                        value={activityCode}
                        onChange={(e) => setActivityCode(e.target.value)}
                        placeholder="e.g. A1050"
                        className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-vector)]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="tsk-title"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Activity Name *
                      </label>
                      <input
                        id="tsk-title"
                        required
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. Cast Pier P5 Hammerhead Cap"
                        className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      />
                    </div>
                  </div>

                  {/* Row 2: Start, Duration -> Auto-Calculated Finish & Percentage */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 border border-[var(--cep-border)] bg-[var(--cep-surface)] p-2.5 rounded-[4px]">
                    <div>
                      <label
                        htmlFor="tsk-pstart"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Start *
                      </label>
                      <input
                        id="tsk-pstart"
                        required
                        type="date"
                        value={plannedStartDate}
                        onChange={(e) => setPlannedStartDate(e.target.value)}
                        className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tsk-dur"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Duration (days) *
                      </label>
                      <input
                        id="tsk-dur"
                        required
                        type="number"
                        min="1"
                        value={plannedDurationDays}
                        onChange={(e) => setPlannedDurationDays(e.target.value)}
                        className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tsk-pfinish"
                        className="block label-caps text-[var(--cep-vector)] mb-1"
                      >
                        Finish (Start + Dur)
                      </label>
                      <input
                        id="tsk-pfinish"
                        type="date"
                        readOnly
                        value={calculatedPlannedFinish}
                        className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)] cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tsk-pct"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Percentage (%)
                      </label>
                      <input
                        id="tsk-pct"
                        type="number"
                        min="0"
                        max="100"
                        value={progressPct}
                        onChange={(e) => setProgressPct(e.target.value)}
                        className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      />
                    </div>
                  </div>

                  {/* Row 4: Discipline, Predecessor, Priority, PV & AC */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div>
                      <label
                        htmlFor="tsk-disc"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Discipline
                      </label>
                      <input
                        id="tsk-disc"
                        type="text"
                        value={discipline}
                        onChange={(e) => setDiscipline(e.target.value)}
                        className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tsk-pred"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Predecessor
                      </label>
                      <select
                        id="tsk-pred"
                        value={predecessorId}
                        onChange={(e) => setPredecessorId(e.target.value)}
                        className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      >
                        <option value="">None (Start Day {startOffsetDays})</option>
                        {projectTasks.map((t, i) => {
                          const { activityCode: c, activityName: n } = splitActivityCodeAndName(
                            t.activityCode,
                            t.title,
                            i + 1
                          );
                          return (
                            <option key={t.id} value={t.id}>
                              {c} — {n.slice(0, 30)}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="tsk-prio"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Priority
                      </label>
                      <select
                        id="tsk-prio"
                        value={priority}
                        onChange={(e) => setPriority(e.target.value as TaskPriority)}
                        className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="tsk-pv"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Planned Value
                      </label>
                      <input
                        id="tsk-pv"
                        type="number"
                        min="0"
                        value={plannedValue}
                        onChange={(e) => setPlannedValue(e.target.value)}
                        className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tsk-ac"
                        className="block label-caps text-[var(--cep-text-muted)] mb-1"
                      >
                        Actual Cost
                      </label>
                      <input
                        id="tsk-ac"
                        type="number"
                        min="0"
                        value={actualCost}
                        onChange={(e) => setActualCost(e.target.value)}
                        className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                    <CommandButton variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                      Cancel
                    </CommandButton>
                    <CommandButton type="submit" variant="primary" size="sm" disabled={saving}>
                      <Plus className="h-3.5 w-3.5" />
                      {saving ? 'Saving...' : 'Save Activity'}
                    </CommandButton>
                  </div>
                </form>
              ) : (
                <CpmScheduleImportPanel
                  existingTaskCount={projectTasks.length}
                  importing={saving}
                  onCancel={() => setAddOpen(false)}
                  onImport={handleImportSchedule}
                />
              )}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Schedule Activity"
        description={deleteTarget ? `Delete CPM schedule task '${deleteTarget.title}'?` : ''}
        confirmLabel="Delete Activity"
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
