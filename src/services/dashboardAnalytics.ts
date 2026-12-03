import type { ProjectRecord, TaskRecord } from '../types/domain';

export type AnalyticsScope = 'active_project' | 'all_projects';

export interface BurnCurvePoint {
  key: string;
  label: string;
  dueDate: string;
  milestoneTitle: string;
  periodPlanned: number;
  periodEarned: number;
  periodActual: number;
  cumulativePlanned: number;
  cumulativeEarned: number;
  cumulativeActual: number;
  budgetCap: number;
  burnPctOfBudget: number;
}

export interface ProjectBurnPoint {
  projectId: string;
  code: string;
  name: string;
  shortName: string;
  status: ProjectRecord['status'];
  budget: number;
  contractAmount: number;
  plannedValue: number;
  earnedValue: number;
  actualSpend: number;
  burnRatePct: number;
  progressPct: number;
  variance: number; // EV - AC (positive = under budget / favorable)
}

export interface MilestoneChartPoint {
  taskId: string;
  projectId: string;
  projectCode: string;
  label: string;
  fullTitle: string;
  discipline: string;
  dueDate: string;
  status: TaskRecord['status'];
  priority: TaskRecord['priority'];
  progressPct: number;
  plannedValue: number;
  actualCost: number;
  costUtilizationPct: number;
}

export interface DashboardAnalyticsResult {
  scope: AnalyticsScope;
  scopeLabel: string;
  currency: string;
  totalBudget: number;
  totalContractAmount: number;
  totalPlannedValue: number;
  totalEarnedValue: number;
  totalActualSpend: number;
  burnRatePct: number; // AC / Budget * 100
  plannedUtilizationPct: number; // PV / Budget * 100
  cpi: number | null; // EV / AC
  spi: number | null; // EV / PV
  costVariance: number; // EV - AC
  remainingBudget: number;
  milestoneStats: {
    total: number;
    completed: number;
    inProgress: number;
    pending: number;
    delayed: number;
    review: number;
    avgCompletionPct: number;
  };
  burnCurve: BurnCurvePoint[];
  projectBurns: ProjectBurnPoint[];
  milestones: MilestoneChartPoint[];
}

function safeNonNegative(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatShortDate(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate || 'TBD';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate.slice(0, 10);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) {
    return isoDate.slice(0, 10);
  }
  return `${months[monthIdx]} ${String(day).padStart(2, '0')}`;
}

function abbreviateLabel(text: string, maxLen = 22): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function computeDashboardAnalytics(params: {
  scope: AnalyticsScope;
  activeProjectId: string | null;
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  currency?: string;
}): DashboardAnalyticsResult {
  const nonArchived = params.projects.filter((p) => p.status !== 'Archived');
  const activeProj = params.activeProjectId
    ? nonArchived.find((p) => p.id === params.activeProjectId) ?? null
    : null;

  const effectiveScope: AnalyticsScope =
    params.scope === 'active_project' && activeProj ? 'active_project' : 'all_projects';

  const scopedProjects =
    effectiveScope === 'active_project' && activeProj ? [activeProj] : nonArchived;
  const scopedProjectIds = new Set(scopedProjects.map((p) => p.id));
  const projectById = new Map(scopedProjects.map((p) => [p.id, p]));

  const scopedTasks = params.tasks
    .filter((t) => scopedProjectIds.has(t.projectId))
    .sort((a, b) => {
      const dateCmp = (a.dueDate || '').localeCompare(b.dueDate || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.startOffsetDays ?? 0) - (b.startOffsetDays ?? 0);
    });

  const currency =
    (effectiveScope === 'active_project' && activeProj?.currency) ||
    params.currency ||
    scopedProjects[0]?.currency ||
    'PKR';

  const totalBudget = scopedProjects.reduce((sum, p) => sum + safeNonNegative(p.budget), 0);
  const totalContractAmount = scopedProjects.reduce(
    (sum, p) => sum + safeNonNegative(p.contractAmount),
    0
  );

  // Per-project budget burn breakdown
  const projectBurns: ProjectBurnPoint[] = scopedProjects.map((p) => {
    const pTasks = params.tasks.filter((t) => t.projectId === p.id);
    const budget = safeNonNegative(p.budget);
    const contractAmount = safeNonNegative(p.contractAmount);

    let plannedValue = 0;
    let earnedValue = 0;
    let actualSpend = 0;

    if (pTasks.length > 0) {
      for (const task of pTasks) {
        const pv = safeNonNegative(task.plannedValue);
        const ac = safeNonNegative(task.actualCost);
        const pct = clampPct(Number(task.progress));
        plannedValue += pv;
        earnedValue += pv * (pct / 100);
        actualSpend += ac;
      }
    } else {
      // Fallback for projects with no task-level EVM entries yet: derive earned baseline from progress
      const pct = clampPct(Number(p.progress));
      plannedValue = budget;
      earnedValue = budget * (pct / 100);
      actualSpend = budget * (pct / 100);
    }

    const burnRatePct = budget > 0 ? roundTo((actualSpend / budget) * 100, 1) : 0;

    return {
      projectId: p.id,
      code: p.code,
      name: p.name,
      shortName: p.code,
      status: p.status,
      budget: Math.round(budget),
      contractAmount: Math.round(contractAmount),
      plannedValue: Math.round(plannedValue),
      earnedValue: Math.round(earnedValue),
      actualSpend: Math.round(actualSpend),
      burnRatePct,
      progressPct: roundTo(clampPct(Number(p.progress)), 1),
      variance: Math.round(earnedValue - actualSpend),
    };
  });

  // Cumulative budget burn curve ordered across milestone due dates
  const burnCurve: BurnCurvePoint[] = [];
  let runningPV = 0;
  let runningEV = 0;
  let runningAC = 0;

  if (scopedTasks.length > 0) {
    // Baseline anchor point (Start = 0)
    burnCurve.push({
      key: 'baseline-0',
      label: 'Baseline',
      dueDate: scopedProjects[0]?.startDate ?? '',
      milestoneTitle: 'Project Baseline Allocation',
      periodPlanned: 0,
      periodEarned: 0,
      periodActual: 0,
      cumulativePlanned: 0,
      cumulativeEarned: 0,
      cumulativeActual: 0,
      budgetCap: Math.round(totalBudget),
      burnPctOfBudget: 0,
    });

    scopedTasks.forEach((task, index) => {
      const pv = safeNonNegative(task.plannedValue);
      const ac = safeNonNegative(task.actualCost);
      const pct = clampPct(Number(task.progress));
      const ev = pv * (pct / 100);

      runningPV += pv;
      runningEV += ev;
      runningAC += ac;

      burnCurve.push({
        key: `${task.id}-${index}`,
        label: `M${index + 1} · ${formatShortDate(task.dueDate)}`,
        dueDate: task.dueDate,
        milestoneTitle: task.title,
        periodPlanned: Math.round(pv),
        periodEarned: Math.round(ev),
        periodActual: Math.round(ac),
        cumulativePlanned: Math.round(runningPV),
        cumulativeEarned: Math.round(runningEV),
        cumulativeActual: Math.round(runningAC),
        budgetCap: Math.round(totalBudget),
        burnPctOfBudget: totalBudget > 0 ? roundTo((runningAC / totalBudget) * 100, 1) : 0,
      });
    });
  } else if (projectBurns.length > 0) {
    // Graceful fallback if tasks haven't been entered yet
    projectBurns.forEach((pb, index) => {
      runningPV += pb.plannedValue;
      runningEV += pb.earnedValue;
      runningAC += pb.actualSpend;
      burnCurve.push({
        key: `proj-${pb.projectId}-${index}`,
        label: pb.code,
        dueDate: scopedProjects[index]?.completionDate ?? '',
        milestoneTitle: pb.name,
        periodPlanned: pb.plannedValue,
        periodEarned: pb.earnedValue,
        periodActual: pb.actualSpend,
        cumulativePlanned: Math.round(runningPV),
        cumulativeEarned: Math.round(runningEV),
        cumulativeActual: Math.round(runningAC),
        budgetCap: Math.round(totalBudget),
        burnPctOfBudget: totalBudget > 0 ? roundTo((runningAC / totalBudget) * 100, 1) : 0,
      });
    });
  }

  // Milestone completion & cost burn chart items
  const milestones: MilestoneChartPoint[] = scopedTasks.map((task, idx) => {
    const pv = safeNonNegative(task.plannedValue);
    const ac = safeNonNegative(task.actualCost);
    const projectCode = projectById.get(task.projectId)?.code ?? 'PRJ';
    const costUtilizationPct = pv > 0 ? roundTo((ac / pv) * 100, 1) : 0;

    return {
      taskId: task.id,
      projectId: task.projectId,
      projectCode,
      label: `M${idx + 1} · ${abbreviateLabel(task.title, 15)}`,
      fullTitle: task.title,
      discipline: task.discipline,
      dueDate: task.dueDate,
      status: task.status,
      priority: task.priority,
      progressPct: roundTo(clampPct(Number(task.progress)), 1),
      plannedValue: Math.round(pv),
      actualCost: Math.round(ac),
      costUtilizationPct,
    };
  });

  const totalPlannedValue = Math.round(
    scopedTasks.length > 0
      ? runningPV
      : projectBurns.reduce((sum, p) => sum + p.plannedValue, 0)
  );
  const totalEarnedValue = Math.round(
    scopedTasks.length > 0
      ? runningEV
      : projectBurns.reduce((sum, p) => sum + p.earnedValue, 0)
  );
  const totalActualSpend = Math.round(
    scopedTasks.length > 0
      ? runningAC
      : projectBurns.reduce((sum, p) => sum + p.actualSpend, 0)
  );

  // Burn rate: against planned milestone envelope when active project has partial milestone schedule,
  // and also track overall budget burn rate (AC / Budget)
  const burnRatePct = totalBudget > 0 ? roundTo((totalActualSpend / totalBudget) * 100, 1) : 0;
  const plannedUtilizationPct =
    totalBudget > 0 ? roundTo((totalPlannedValue / totalBudget) * 100, 1) : 0;
  const cpi = totalActualSpend > 0 ? roundTo(totalEarnedValue / totalActualSpend, 2) : null;
  const spi = totalPlannedValue > 0 ? roundTo(totalEarnedValue / totalPlannedValue, 2) : null;
  const costVariance = Math.round(totalEarnedValue - totalActualSpend);
  const remainingBudget = Math.max(0, Math.round(totalBudget - totalActualSpend));

  const completed = scopedTasks.filter((t) => t.status === 'Completed').length;
  const inProgress = scopedTasks.filter((t) => t.status === 'In Progress').length;
  const pending = scopedTasks.filter((t) => t.status === 'Pending').length;
  const delayed = scopedTasks.filter((t) => t.status === 'Delayed').length;
  const review = scopedTasks.filter((t) => t.status === 'Review').length;
  const avgCompletionPct =
    scopedTasks.length > 0
      ? roundTo(
          scopedTasks.reduce((sum, t) => sum + clampPct(Number(t.progress)), 0) /
            scopedTasks.length,
          1
        )
      : scopedProjects.length > 0
      ? roundTo(
          scopedProjects.reduce((sum, p) => sum + clampPct(Number(p.progress)), 0) /
            scopedProjects.length,
          1
        )
      : 0;

  const scopeLabel =
    effectiveScope === 'active_project' && activeProj
      ? `${activeProj.code} — ${activeProj.name}`
      : `All Portfolio Projects (${scopedProjects.length})`;

  return {
    scope: effectiveScope,
    scopeLabel,
    currency,
    totalBudget: Math.round(totalBudget),
    totalContractAmount: Math.round(totalContractAmount),
    totalPlannedValue,
    totalEarnedValue,
    totalActualSpend,
    burnRatePct,
    plannedUtilizationPct,
    cpi,
    spi,
    costVariance,
    remainingBudget,
    milestoneStats: {
      total: scopedTasks.length,
      completed,
      inProgress,
      pending,
      delayed,
      review,
      avgCompletionPct,
    },
    burnCurve,
    projectBurns,
    milestones,
  };
}
