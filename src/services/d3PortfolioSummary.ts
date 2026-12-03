import type { ProjectRecord, TaskRecord } from '../types/domain';
import { computeDashboardAnalytics } from './dashboardAnalytics';

export type BudgetHealthStatus = 'Under Budget' | 'On Track' | 'At Risk' | 'Over Budget';
export type BudgetHealthTone = 'ok' | 'vector' | 'warn' | 'err';
export type D3PortfolioFilter = 'all' | 'active' | 'at_risk' | 'completed';
export type D3PortfolioSort = 'completion' | 'burn' | 'budget';

export interface D3ProjectSummaryDatum {
  projectId: string;
  code: string;
  name: string;
  shortLabel: string;
  status: ProjectRecord['status'];
  completionPct: number;
  budget: number;
  actualSpend: number;
  earnedValue: number;
  remainingBudget: number;
  overrunAmount: number;
  burnRatePct: number;
  burnBarPct: number;
  variance: number;
  budgetStatus: BudgetHealthStatus;
  budgetTone: BudgetHealthTone;
  isActive: boolean;
}

export interface D3BudgetDonutSlice {
  key: 'spent_within_cap' | 'overrun' | 'remaining';
  label: string;
  amount: number;
  pct: number;
  tone: 'vector' | 'ok' | 'warn' | 'err' | 'muted';
}

export interface D3PortfolioSummaryData {
  currency: string;
  filter: D3PortfolioFilter;
  sortBy: D3PortfolioSort;
  totalPortfolioCount: number;
  filteredCount: number;
  projects: D3ProjectSummaryDatum[];
  avgCompletionPct: number;
  weightedCompletionPct: number;
  totalBudget: number;
  totalActualSpend: number;
  totalEarnedValue: number;
  totalRemainingBudget: number;
  totalOverrun: number;
  portfolioBurnRatePct: number;
  portfolioVariance: number;
  portfolioBudgetStatus: BudgetHealthStatus;
  portfolioBudgetTone: BudgetHealthTone;
  statusCounts: Record<BudgetHealthStatus, number>;
  donutSlices: D3BudgetDonutSlice[];
}

function roundTo(value: number, decimals = 1): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function abbreviateName(text: string, maxLen = 22): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function budgetStatusToTone(status: BudgetHealthStatus): BudgetHealthTone {
  switch (status) {
    case 'Under Budget':
      return 'ok';
    case 'On Track':
      return 'vector';
    case 'At Risk':
      return 'warn';
    case 'Over Budget':
      return 'err';
  }
}

export function classifyProjectBudgetStatus(params: {
  budget: number;
  actualSpend: number;
  earnedValue: number;
  burnRatePct: number;
  progressPct: number;
}): BudgetHealthStatus {
  const budget = Number.isFinite(params.budget) ? Math.max(0, params.budget) : 0;
  const actualSpend = Number.isFinite(params.actualSpend) ? Math.max(0, params.actualSpend) : 0;
  const earnedValue = Number.isFinite(params.earnedValue) ? Math.max(0, params.earnedValue) : 0;
  const burnRatePct = Number.isFinite(params.burnRatePct) ? Math.max(0, params.burnRatePct) : 0;
  const progressPct = clampPct(params.progressPct);

  if (budget <= 0) {
    return actualSpend > 0 ? 'Over Budget' : 'On Track';
  }

  if (actualSpend > budget || burnRatePct > 100) {
    return 'Over Budget';
  }

  const nearCapBeforeCompletion = burnRatePct >= 90 && progressPct < 95;
  const cpiSlippage = burnRatePct >= 5 && actualSpend > 0 && earnedValue < actualSpend * 0.88;
  const burnAheadOfCompletion = burnRatePct - progressPct > 15;

  if (nearCapBeforeCompletion || cpiSlippage || burnAheadOfCompletion) {
    return 'At Risk';
  }

  if (burnRatePct <= 75 && (earnedValue >= actualSpend || burnRatePct < 5)) {
    return 'Under Budget';
  }

  return 'On Track';
}

export function buildCompletionTickValues(): number[] {
  return [0, 25, 50, 75, 100];
}

export function computeD3PortfolioSummary(params: {
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  activeProjectId: string | null;
  currency?: string;
  filter?: D3PortfolioFilter;
  sortBy?: D3PortfolioSort;
}): D3PortfolioSummaryData {
  const filter: D3PortfolioFilter = params.filter ?? 'all';
  const sortBy: D3PortfolioSort = params.sortBy ?? 'completion';

  const analytics = computeDashboardAnalytics({
    scope: 'all_projects',
    activeProjectId: params.activeProjectId,
    projects: params.projects,
    tasks: params.tasks,
    currency: params.currency,
  });

  const allItems: D3ProjectSummaryDatum[] = analytics.projectBurns.map((pb) => {
    const completionPct = roundTo(clampPct(pb.progressPct), 1);
    const budgetStatus = classifyProjectBudgetStatus({
      budget: pb.budget,
      actualSpend: pb.actualSpend,
      earnedValue: pb.earnedValue,
      burnRatePct: pb.burnRatePct,
      progressPct: completionPct,
    });
    const remainingBudget = Math.max(0, Math.round(pb.budget - pb.actualSpend));
    const overrunAmount = Math.max(0, Math.round(pb.actualSpend - pb.budget));

    return {
      projectId: pb.projectId,
      code: pb.code,
      name: pb.name,
      shortLabel: `${pb.code} · ${abbreviateName(pb.name, 18)}`,
      status: pb.status,
      completionPct,
      budget: pb.budget,
      actualSpend: pb.actualSpend,
      earnedValue: pb.earnedValue,
      remainingBudget,
      overrunAmount,
      burnRatePct: roundTo(Math.max(0, pb.burnRatePct), 1),
      burnBarPct: roundTo(clampPct(pb.burnRatePct), 1),
      variance: pb.variance,
      budgetStatus,
      budgetTone: budgetStatusToTone(budgetStatus),
      isActive: params.activeProjectId === pb.projectId,
    };
  });

  const filtered = allItems.filter((item) => {
    if (filter === 'active') return item.status === 'Active';
    if (filter === 'completed') return item.status === 'Completed';
    if (filter === 'at_risk') {
      return item.budgetStatus === 'At Risk' || item.budgetStatus === 'Over Budget';
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === 'burn') {
      if (b.burnRatePct !== a.burnRatePct) return b.burnRatePct - a.burnRatePct;
      return b.completionPct - a.completionPct;
    }
    if (sortBy === 'budget') {
      if (b.budget !== a.budget) return b.budget - a.budget;
      return b.completionPct - a.completionPct;
    }
    if (b.completionPct !== a.completionPct) return b.completionPct - a.completionPct;
    return a.code.localeCompare(b.code);
  });

  const statusCounts: Record<BudgetHealthStatus, number> = {
    'Under Budget': 0,
    'On Track': 0,
    'At Risk': 0,
    'Over Budget': 0,
  };
  for (const item of sorted) {
    statusCounts[item.budgetStatus] += 1;
  }

  const totalBudget = sorted.reduce((sum, item) => sum + item.budget, 0);
  const totalActualSpend = sorted.reduce((sum, item) => sum + item.actualSpend, 0);
  const totalEarnedValue = sorted.reduce((sum, item) => sum + item.earnedValue, 0);
  const totalRemainingBudget = Math.max(0, Math.round(totalBudget - totalActualSpend));
  const totalOverrun = Math.max(0, Math.round(totalActualSpend - totalBudget));

  const avgCompletionPct =
    sorted.length > 0
      ? roundTo(sorted.reduce((sum, item) => sum + item.completionPct, 0) / sorted.length, 1)
      : 0;

  const weightedCompletionPct =
    totalBudget > 0
      ? roundTo(
          sorted.reduce((sum, item) => sum + item.completionPct * item.budget, 0) / totalBudget,
          1
        )
      : avgCompletionPct;

  const portfolioBurnRatePct =
    totalBudget > 0 ? roundTo((totalActualSpend / totalBudget) * 100, 1) : 0;
  const portfolioVariance = Math.round(totalEarnedValue - totalActualSpend);

  const portfolioBudgetStatus = classifyProjectBudgetStatus({
    budget: totalBudget,
    actualSpend: totalActualSpend,
    earnedValue: totalEarnedValue,
    burnRatePct: portfolioBurnRatePct,
    progressPct: weightedCompletionPct,
  });
  const portfolioBudgetTone = budgetStatusToTone(portfolioBudgetStatus);

  const spentWithinCap = Math.min(totalActualSpend, totalBudget);
  const donutDenominator = spentWithinCap + totalOverrun + totalRemainingBudget;

  const rawSlices: Array<{
    key: D3BudgetDonutSlice['key'];
    label: string;
    amount: number;
    tone: D3BudgetDonutSlice['tone'];
  }> = [];

  if (spentWithinCap > 0) {
    rawSlices.push({
      key: 'spent_within_cap',
      label: 'Spent Within Cap',
      amount: Math.round(spentWithinCap),
      tone: portfolioBudgetTone === 'warn' ? 'warn' : 'vector',
    });
  }
  if (totalOverrun > 0) {
    rawSlices.push({
      key: 'overrun',
      label: 'Budget Overrun',
      amount: Math.round(totalOverrun),
      tone: 'err',
    });
  }
  if (totalRemainingBudget > 0) {
    rawSlices.push({
      key: 'remaining',
      label: 'Remaining Cap',
      amount: Math.round(totalRemainingBudget),
      tone: 'ok',
    });
  }

  const donutSlices: D3BudgetDonutSlice[] =
    donutDenominator > 0
      ? rawSlices.map((slice) => ({
          ...slice,
          pct: roundTo((slice.amount / donutDenominator) * 100, 1),
        }))
      : [];

  return {
    currency: analytics.currency,
    filter,
    sortBy,
    totalPortfolioCount: allItems.length,
    filteredCount: sorted.length,
    projects: sorted,
    avgCompletionPct,
    weightedCompletionPct,
    totalBudget: Math.round(totalBudget),
    totalActualSpend: Math.round(totalActualSpend),
    totalEarnedValue: Math.round(totalEarnedValue),
    totalRemainingBudget,
    totalOverrun,
    portfolioBurnRatePct,
    portfolioVariance,
    portfolioBudgetStatus,
    portfolioBudgetTone,
    statusCounts,
    donutSlices,
  };
}
