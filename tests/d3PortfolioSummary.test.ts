import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectRecord, TaskRecord } from '../src/types/domain';
import {
  buildCompletionTickValues,
  classifyProjectBudgetStatus,
  computeD3PortfolioSummary,
} from '../src/services/d3PortfolioSummary';

function makeProject(overrides: Partial<ProjectRecord> & { id: string; code: string; name: string }): ProjectRecord {
  return {
    id: overrides.id,
    code: overrides.code,
    name: overrides.name,
    clientName: overrides.clientName ?? 'Metro Infrastructure Authority',
    consultantName: overrides.consultantName ?? 'Nespak Consultants',
    contractorName: overrides.contractorName ?? 'Frontier Works Organization',
    location: overrides.location ?? 'Karachi',
    status: overrides.status ?? 'Active',
    startDate: overrides.startDate ?? '2026-01-01',
    completionDate: overrides.completionDate ?? '2026-12-31',
    budget: overrides.budget ?? 10_000_000,
    contractAmount: overrides.contractAmount ?? 12_000_000,
    currency: overrides.currency ?? 'PKR',
    progress: overrides.progress ?? 50,
    designCode: overrides.designCode ?? 'ACI 318',
    unitSystem: overrides.unitSystem ?? 'SI',
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00Z',
    updatedAt: overrides.updatedAt ?? '2026-06-01T00:00:00Z',
    version: overrides.version ?? 1,
    syncState: overrides.syncState ?? 'synced',
  };
}

function makeTask(overrides: Partial<TaskRecord> & { id: string; projectId: string; title: string }): TaskRecord {
  return {
    id: overrides.id,
    projectId: overrides.projectId,
    title: overrides.title,
    discipline: overrides.discipline ?? 'Structural',
    assignee: overrides.assignee ?? 'Lead Engineer',
    status: overrides.status ?? 'In Progress',
    priority: overrides.priority ?? 'High',
    startOffsetDays: overrides.startOffsetDays ?? 0,
    durationDays: overrides.durationDays ?? 30,
    dueDate: overrides.dueDate ?? '2026-08-01',
    progress: overrides.progress ?? 50,
    plannedValue: overrides.plannedValue ?? 5_000_000,
    actualCost: overrides.actualCost ?? 2_500_000,
    createdAt: overrides.createdAt ?? '2026-01-10T00:00:00Z',
    updatedAt: overrides.updatedAt ?? '2026-06-01T00:00:00Z',
    version: overrides.version ?? 1,
    syncState: overrides.syncState ?? 'synced',
  };
}

test('classifyProjectBudgetStatus distinguishes Under Budget, On Track, At Risk, and Over Budget', () => {
  assert.equal(
    classifyProjectBudgetStatus({
      budget: 10_000_000,
      actualSpend: 5_000_000,
      earnedValue: 6_000_000,
      burnRatePct: 50,
      progressPct: 60,
    }),
    'Under Budget'
  );

  assert.equal(
    classifyProjectBudgetStatus({
      budget: 10_000_000,
      actualSpend: 8_200_000,
      earnedValue: 8_000_000,
      burnRatePct: 82,
      progressPct: 80,
    }),
    'On Track'
  );

  assert.equal(
    classifyProjectBudgetStatus({
      budget: 10_000_000,
      actualSpend: 9_300_000,
      earnedValue: 7_500_000,
      burnRatePct: 93,
      progressPct: 75,
    }),
    'At Risk'
  );

  assert.equal(
    classifyProjectBudgetStatus({
      budget: 10_000_000,
      actualSpend: 11_200_000,
      earnedValue: 8_500_000,
      burnRatePct: 112,
      progressPct: 85,
    }),
    'Over Budget'
  );

  // Completed project finishing cleanly at 100% of budget is On Track, not At Risk
  assert.equal(
    classifyProjectBudgetStatus({
      budget: 34_500_000,
      actualSpend: 34_500_000,
      earnedValue: 34_500_000,
      burnRatePct: 100,
      progressPct: 100,
    }),
    'On Track'
  );

  // Early-stage mobilization spend (<5% of budget) is Under Budget, not false At Risk
  assert.equal(
    classifyProjectBudgetStatus({
      budget: 65_200_000,
      actualSpend: 380_000,
      earnedValue: 0,
      burnRatePct: 0.6,
      progressPct: 14,
    }),
    'Under Budget'
  );
});

test('computeD3PortfolioSummary aggregates completion, budget health, donut slices, and excludes Archived projects', () => {
  const projects: ProjectRecord[] = [
    makeProject({ id: 'p1', code: 'PRJ-01', name: 'Bridge Deck Retrofit', status: 'Active', budget: 10_000_000, progress: 60 }),
    makeProject({ id: 'p2', code: 'PRJ-02', name: 'Stormwater Culvert', status: 'Completed', budget: 5_000_000, progress: 100 }),
    makeProject({ id: 'p3', code: 'PRJ-03', name: 'Highway Overpass', status: 'Active', budget: 8_000_000, progress: 40 }),
    makeProject({ id: 'p4', code: 'PRJ-04', name: 'Archived Study', status: 'Archived', budget: 3_000_000, progress: 100 }),
  ];

  const tasks: TaskRecord[] = [
    // p1: PV 10M, progress 60% -> EV 6M, AC 4.8M -> Under Budget (48% burn)
    makeTask({ id: 't1', projectId: 'p1', title: 'Pier Footings', plannedValue: 10_000_000, actualCost: 4_800_000, progress: 60 }),
    // p2: PV 5M, progress 100% -> EV 5M, AC 4.4M -> On Track (88% burn)
    makeTask({ id: 't2', projectId: 'p2', title: 'Box Culvert', plannedValue: 5_000_000, actualCost: 4_400_000, progress: 100 }),
    // p3: PV 8M, progress 40% -> EV 3.2M, AC 8.6M -> Over Budget (107.5% burn)
    makeTask({ id: 't3', projectId: 'p3', title: 'Girders & Bearings', plannedValue: 8_000_000, actualCost: 8_600_000, progress: 40 }),
  ];

  const summary = computeD3PortfolioSummary({
    projects,
    tasks,
    activeProjectId: 'p1',
    currency: 'PKR',
    filter: 'all',
    sortBy: 'completion',
  });

  assert.equal(summary.totalPortfolioCount, 3);
  assert.equal(summary.filteredCount, 3);
  assert.deepEqual(
    summary.projects.map((p) => p.code),
    ['PRJ-02', 'PRJ-01', 'PRJ-03']
  );
  assert.equal(summary.projects.find((p) => p.projectId === 'p1')?.isActive, true);
  assert.equal(summary.projects.find((p) => p.projectId === 'p1')?.budgetStatus, 'Under Budget');
  assert.equal(summary.projects.find((p) => p.projectId === 'p2')?.budgetStatus, 'On Track');
  assert.equal(summary.projects.find((p) => p.projectId === 'p3')?.budgetStatus, 'Over Budget');
  assert.equal(summary.statusCounts['Under Budget'], 1);
  assert.equal(summary.statusCounts['On Track'], 1);
  assert.equal(summary.statusCounts['Over Budget'], 1);

  assert.equal(summary.totalBudget, 23_000_000);
  assert.equal(summary.totalActualSpend, 17_800_000);
  assert.equal(summary.totalRemainingBudget, 5_200_000);
  assert.equal(summary.avgCompletionPct, 66.7);

  const slicePctSum = summary.donutSlices.reduce((sum, s) => sum + s.pct, 0);
  assert.ok(Math.abs(slicePctSum - 100) <= 0.2, `Expected donut percentages to sum near 100, got ${slicePctSum}`);
});

test('computeD3PortfolioSummary supports at_risk filter, burn sorting, and empty state', () => {
  const projects: ProjectRecord[] = [
    makeProject({ id: 'p1', code: 'PRJ-01', name: 'Healthy Project', status: 'Active', budget: 10_000_000, progress: 70 }),
    makeProject({ id: 'p2', code: 'PRJ-02', name: 'Overrun Project', status: 'Active', budget: 10_000_000, progress: 45 }),
  ];
  const tasks: TaskRecord[] = [
    makeTask({ id: 't1', projectId: 'p1', title: 'Task A', plannedValue: 10_000_000, actualCost: 5_000_000, progress: 70 }),
    makeTask({ id: 't2', projectId: 'p2', title: 'Task B', plannedValue: 10_000_000, actualCost: 11_000_000, progress: 45 }),
  ];

  const atRisk = computeD3PortfolioSummary({
    projects,
    tasks,
    activeProjectId: null,
    filter: 'at_risk',
    sortBy: 'burn',
  });
  assert.equal(atRisk.filteredCount, 1);
  assert.equal(atRisk.projects[0]?.code, 'PRJ-02');
  assert.equal(atRisk.totalOverrun, 1_000_000);
  assert.ok(atRisk.donutSlices.some((s) => s.key === 'overrun'));

  const empty = computeD3PortfolioSummary({
    projects: [],
    tasks: [],
    activeProjectId: null,
  });
  assert.equal(empty.totalPortfolioCount, 0);
  assert.equal(empty.filteredCount, 0);
  assert.equal(empty.avgCompletionPct, 0);
  assert.deepEqual(empty.donutSlices, []);
  assert.deepEqual(buildCompletionTickValues(), [0, 25, 50, 75, 100]);
});
