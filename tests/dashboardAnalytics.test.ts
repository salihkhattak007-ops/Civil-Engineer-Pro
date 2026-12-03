import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboardAnalytics } from '../src/services/dashboardAnalytics';
import type { ProjectRecord, TaskRecord } from '../src/types/domain';

const NOW = '2026-11-01T00:00:00.000Z';

const PROJECTS: ProjectRecord[] = [
  {
    id: 'p1',
    code: 'KPR-01',
    name: 'Ring Road Flyover',
    clientName: 'Highway Authority',
    consultantName: 'Civic Eng',
    contractorName: 'Frontier Civil',
    location: 'Peshawar',
    contractAmount: 485_000_000,
    budget: 460_000_000,
    currency: 'PKR',
    startDate: '2026-03-01',
    completionDate: '2027-08-30',
    status: 'Active',
    progress: 42.5,
    designCode: 'ACI 318',
    unitSystem: 'SI',
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    syncState: 'synced',
  },
  {
    id: 'p2',
    code: 'BLD-02',
    name: 'Medical Complex Frame',
    clientName: 'Health Dept',
    consultantName: 'Civic Eng',
    contractorName: 'Al-Mizan',
    location: 'Islamabad',
    contractAmount: 215_500_000,
    budget: 200_000_000,
    currency: 'PKR',
    startDate: '2026-05-15',
    completionDate: '2027-11-15',
    status: 'Active',
    progress: 68.0,
    designCode: 'ACI 318',
    unitSystem: 'SI',
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    syncState: 'synced',
  },
];

const TASKS: TaskRecord[] = [
  {
    id: 't2',
    projectId: 'p1',
    title: 'Pier Cap Rebar & Pour',
    discipline: 'Structural',
    dueDate: '2026-11-18',
    status: 'In Progress',
    priority: 'Critical',
    assignee: 'Engr. A',
    progress: 50,
    startOffsetDays: 10,
    durationDays: 8,
    predecessorIds: ['t1'],
    plannedValue: 20_000_000,
    actualCost: 12_000_000,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    syncState: 'synced',
  },
  {
    id: 't1',
    projectId: 'p1',
    title: 'Pile Cap Excavation',
    discipline: 'Geotechnical',
    dueDate: '2026-11-12',
    status: 'Completed',
    priority: 'High',
    assignee: 'Engr. A',
    progress: 100,
    startOffsetDays: 0,
    durationDays: 10,
    predecessorIds: [],
    plannedValue: 10_000_000,
    actualCost: 8_000_000,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    syncState: 'synced',
  },
  {
    id: 't3',
    projectId: 'p2',
    title: 'Level 4 Cube Testing',
    discipline: 'QA/QC',
    dueDate: '2026-11-15',
    status: 'Review',
    priority: 'High',
    assignee: 'Lab Lead',
    progress: 90,
    startOffsetDays: 0,
    durationDays: 5,
    predecessorIds: [],
    plannedValue: 10_000_000,
    actualCost: 10_000_000,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    syncState: 'synced',
  },
];

describe('Dashboard Analytics Engine (Milestones & Budget Burn)', () => {
  it('computes active-project EVM burn curve, CPI, SPI, and ordered milestones accurately', () => {
    const res = computeDashboardAnalytics({
      scope: 'active_project',
      activeProjectId: 'p1',
      projects: PROJECTS,
      tasks: TASKS,
      currency: 'PKR',
    });

    assert.equal(res.scope, 'active_project');
    // PV = 10M + 20M = 30M; EV = 10M*1.0 + 20M*0.5 = 20M; AC = 8M + 12M = 20M
    assert.equal(res.totalPlannedValue, 30_000_000);
    assert.equal(res.totalEarnedValue, 20_000_000);
    assert.equal(res.totalActualSpend, 20_000_000);
    assert.equal(res.cpi, 1.0);
    assert.equal(res.spi, 0.67);
    assert.equal(res.costVariance, 0);
    assert.equal(res.burnRatePct, 4.3); // 20M / 460M = 4.347% -> 4.3%

    // Burn curve starts with baseline 0, then chronologically t1 (Nov 12) -> t2 (Nov 18)
    assert.equal(res.burnCurve.length, 3);
    assert.equal(res.burnCurve[0].cumulativePlanned, 0);
    assert.equal(res.burnCurve[1].cumulativePlanned, 10_000_000);
    assert.equal(res.burnCurve[1].cumulativeActual, 8_000_000);
    assert.equal(res.burnCurve[2].cumulativePlanned, 30_000_000);
    assert.equal(res.burnCurve[2].cumulativeActual, 20_000_000);

    // Milestones sorted chronologically by due date
    assert.equal(res.milestones.length, 2);
    assert.equal(res.milestones[0].taskId, 't1');
    assert.equal(res.milestones[1].taskId, 't2');
    assert.equal(res.milestoneStats.completed, 1);
    assert.equal(res.milestoneStats.inProgress, 1);
    assert.equal(res.milestoneStats.avgCompletionPct, 75);
  });

  it('aggregates across all non-archived projects in portfolio mode', () => {
    const res = computeDashboardAnalytics({
      scope: 'all_projects',
      activeProjectId: 'p1',
      projects: PROJECTS,
      tasks: TASKS,
      currency: 'PKR',
    });

    assert.equal(res.scope, 'all_projects');
    assert.equal(res.projectBurns.length, 2);
    assert.equal(res.totalBudget, 660_000_000);
    assert.equal(res.totalPlannedValue, 40_000_000);
    assert.equal(res.totalEarnedValue, 29_000_000);
    assert.equal(res.totalActualSpend, 30_000_000);
    assert.equal(res.milestones.length, 3);
    assert.equal(res.milestones[1].taskId, 't3'); // Nov 15 between Nov 12 and Nov 18
  });

  it('handles empty projects and empty tasks safely without NaN or division by zero', () => {
    const res = computeDashboardAnalytics({
      scope: 'active_project',
      activeProjectId: null,
      projects: [],
      tasks: [],
      currency: 'PKR',
    });

    assert.equal(res.totalBudget, 0);
    assert.equal(res.burnRatePct, 0);
    assert.equal(res.cpi, null);
    assert.equal(res.spi, null);
    assert.equal(res.burnCurve.length, 0);
    assert.equal(res.milestones.length, 0);
  });
});
