import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectRecord, TaskRecord } from '../src/types/domain';
import {
  buildGanttCsvFilename,
  buildProjectGanttCsv,
  buildProjectGanttTimeline,
  formatShortScheduleDate,
  parseIsoDateUtc,
} from '../src/services/projectGanttSchedule';

function makeProject(
  overrides: Partial<ProjectRecord> & { id: string; code: string; name: string }
): ProjectRecord {
  return {
    id: overrides.id,
    code: overrides.code,
    name: overrides.name,
    clientName: overrides.clientName ?? 'Highway Authority',
    consultantName: overrides.consultantName ?? 'Civil Consultants',
    contractorName: overrides.contractorName ?? 'Heavy Civil Works',
    location: overrides.location ?? 'Peshawar',
    status: overrides.status ?? 'Active',
    startDate: overrides.startDate ?? '2026-02-01',
    completionDate: overrides.completionDate ?? '2026-12-31',
    budget: overrides.budget ?? 100_000_000,
    contractAmount: overrides.contractAmount ?? 110_000_000,
    currency: overrides.currency ?? 'PKR',
    progress: overrides.progress ?? 45,
    designCode: overrides.designCode ?? 'ACI 318',
    unitSystem: overrides.unitSystem ?? 'SI',
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00Z',
    updatedAt: overrides.updatedAt ?? '2026-06-01T00:00:00Z',
    version: overrides.version ?? 1,
    syncState: overrides.syncState ?? 'synced',
  };
}

function makeTask(
  overrides: Partial<TaskRecord> & { id: string; projectId: string; title: string }
): TaskRecord {
  return {
    id: overrides.id,
    projectId: overrides.projectId,
    title: overrides.title,
    discipline: overrides.discipline ?? 'Structural Engineering',
    assignee: overrides.assignee ?? 'Bridge Team',
    status: overrides.status ?? 'In Progress',
    priority: overrides.priority ?? 'High',
    startOffsetDays: overrides.startOffsetDays ?? 0,
    durationDays: overrides.durationDays ?? 10,
    dueDate: overrides.dueDate ?? '2026-11-25',
    progress: overrides.progress ?? 50,
    predecessorIds: overrides.predecessorIds ?? [],
    plannedValue: overrides.plannedValue ?? 10_000_000,
    actualCost: overrides.actualCost ?? 5_000_000,
    createdAt: overrides.createdAt ?? '2026-01-10T00:00:00Z',
    updatedAt: overrides.updatedAt ?? '2026-06-01T00:00:00Z',
    version: overrides.version ?? 1,
    syncState: overrides.syncState ?? 'synced',
  };
}

test('buildProjectGanttTimeline computes portfolio schedule bounds, milestone positions, and excludes Archived projects', () => {
  const projects: ProjectRecord[] = [
    makeProject({
      id: 'p1',
      code: 'KPR-01',
      name: 'Ring Road Flyover',
      status: 'Active',
      startDate: '2026-01-15',
      completionDate: '2027-06-30',
      progress: 42,
    }),
    makeProject({
      id: 'p2',
      code: 'STR-02',
      name: 'Chitral Footbridge',
      status: 'Completed',
      startDate: '2025-04-10',
      completionDate: '2026-09-20',
      progress: 100,
    }),
    makeProject({
      id: 'p3',
      code: 'ARC-99',
      name: 'Archived Study',
      status: 'Archived',
      startDate: '2024-01-01',
      completionDate: '2024-12-31',
      progress: 100,
    }),
  ];

  const tasks: TaskRecord[] = [
    makeTask({
      id: 't1',
      projectId: 'p1',
      title: 'Pier Cap Pour',
      dueDate: '2026-11-20',
      durationDays: 10,
      priority: 'Critical',
      status: 'In Progress',
      progress: 60,
    }),
    makeTask({
      id: 't2',
      projectId: 'p1',
      title: 'Girder Launching',
      dueDate: '2026-12-05',
      durationDays: 14,
      predecessorIds: ['t1'],
      priority: 'High',
      status: 'Pending',
      progress: 15,
    }),
  ];

  const timeline = buildProjectGanttTimeline({
    projects,
    tasks,
    activeProjectId: 'p1',
    scope: 'all_projects',
    filter: 'all',
    referenceDateIso: '2026-11-25',
  });

  assert.equal(timeline.totalProjects, 2);
  assert.equal(timeline.totalMilestones, 2);
  assert.equal(timeline.criticalMilestones, 1);
  // Sorted chronologically: STR-02 (2025) before KPR-01 (2026)
  assert.deepEqual(
    timeline.projects.map((p) => p.code),
    ['STR-02', 'KPR-01']
  );
  assert.equal(timeline.tickGranularity, 'quarter');
  assert.ok(timeline.ticks.length >= 4);
  assert.ok(timeline.todayPct !== null && timeline.todayPct > 0 && timeline.todayPct < 100);

  const kpr = timeline.projects.find((p) => p.projectId === 'p1')!;
  assert.equal(kpr.isActive, true);
  assert.equal(kpr.milestones.length, 2);
  assert.equal(kpr.milestones[0].startDateIso, '2026-11-10');
  assert.equal(kpr.milestones[0].endDateIso, '2026-11-20');
  assert.ok(kpr.milestones[0].markerPct < kpr.milestones[1].markerPct);
});

test('active_project scope zooms tightly around project milestones with weekly ticks', () => {
  const projects: ProjectRecord[] = [
    makeProject({
      id: 'p1',
      code: 'KPR-01',
      name: 'Ring Road Flyover',
      startDate: '2026-01-15',
      completionDate: '2027-08-30',
    }),
  ];

  const tasks: TaskRecord[] = [
    makeTask({ id: 't1', projectId: 'p1', title: 'Substructure', dueDate: '2026-11-18', durationDays: 8 }),
    makeTask({ id: 't2', projectId: 'p1', title: 'Superstructure', dueDate: '2026-11-30', durationDays: 12, priority: 'Critical' }),
  ];

  const zoomed = buildProjectGanttTimeline({
    projects,
    tasks,
    activeProjectId: 'p1',
    scope: 'active_project',
    referenceDateIso: '2026-11-22',
  });

  assert.equal(zoomed.scope, 'active_project');
  assert.equal(zoomed.tickGranularity, 'week');
  assert.ok(zoomed.totalWindowDays <= 40, `Expected zoomed window <= 40 days, got ${zoomed.totalWindowDays}`);
  assert.ok(zoomed.projects[0].milestones[0].widthPct > 15);
  assert.ok(zoomed.todayPct !== null);
});

test('critical filter isolates critical/delayed milestones and handles empty portfolios cleanly', () => {
  const projects: ProjectRecord[] = [
    makeProject({ id: 'p1', code: 'P1', name: 'Normal Project' }),
    makeProject({ id: 'p2', code: 'P2', name: 'Critical Project' }),
  ];
  const tasks: TaskRecord[] = [
    makeTask({ id: 't1', projectId: 'p1', title: 'Routine Survey', priority: 'Medium', status: 'Pending' }),
    makeTask({ id: 't2', projectId: 'p2', title: 'Abutment Pour', priority: 'Critical', status: 'In Progress' }),
  ];

  const critOnly = buildProjectGanttTimeline({
    projects,
    tasks,
    activeProjectId: 'p1',
    filter: 'critical',
    referenceDateIso: '2026-11-20',
  });

  assert.equal(critOnly.totalProjects, 1);
  assert.equal(critOnly.projects[0].code, 'P2');
  assert.equal(critOnly.totalMilestones, 1);

  const empty = buildProjectGanttTimeline({
    projects: [],
    tasks: [],
    activeProjectId: null,
    referenceDateIso: '2026-11-20',
  });
  assert.equal(empty.totalProjects, 0);
  assert.equal(empty.totalMilestones, 0);
  assert.equal(parseIsoDateUtc('2026-11-20'), Date.UTC(2026, 10, 20));
  assert.equal(formatShortScheduleDate('2026-11-20'), 'Nov 20, 26');
});

test('buildProjectGanttCsv exports WBS project and milestone rows with RFC-4180 escaping and scope-aware filenames', () => {
  const projects: ProjectRecord[] = [
    makeProject({
      id: 'p1',
      code: 'KPR-01',
      name: 'Ring Road, Phase "A"',
      status: 'Active',
      startDate: '2026-01-15',
      completionDate: '2026-12-31',
      progress: 55,
    }),
  ];

  const tasks: TaskRecord[] = [
    makeTask({
      id: 't1',
      projectId: 'p1',
      title: 'Pier Cap Pour, Span 1',
      dueDate: '2026-11-20',
      durationDays: 10,
      priority: 'Critical',
      status: 'In Progress',
      progress: 60,
      predecessorIds: [],
    }),
    makeTask({
      id: 't2',
      projectId: 'p1',
      title: 'Girder Launching',
      dueDate: '2026-12-05',
      durationDays: 14,
      priority: 'High',
      status: 'Pending',
      progress: 15,
      predecessorIds: ['t1', 't0'],
    }),
  ];

  const allTimeline = buildProjectGanttTimeline({
    projects,
    tasks,
    activeProjectId: 'p1',
    scope: 'all_projects',
    filter: 'all',
    referenceDateIso: '2026-11-25',
  });

  const csv = buildProjectGanttCsv(allTimeline);
  const lines = csv.split('\n');
  assert.equal(lines.length, 4); // header + 1 project + 2 milestones
  assert.ok(lines[0].startsWith('WBS,Row Type,Task ID,Project Code,Project Name,Task / Milestone Name'));
  assert.ok(lines[1].includes('1,Project,p1,KPR-01,"Ring Road, Phase ""A"""'));
  assert.ok(lines[2].includes('1.1,Milestone,t1,KPR-01,"Ring Road, Phase ""A""","Pier Cap Pour, Span 1"'));
  assert.ok(lines[2].includes(',2026-11-10,2026-11-20,10,60.0,In Progress,Critical,Yes,'));
  assert.ok(lines[3].includes('1.2,Milestone,t2,KPR-01'));
  assert.ok(lines[3].endsWith(',No,t1;t0'));

  assert.equal(
    buildGanttCsvFilename(allTimeline, '2026-12-02'),
    'CEP-GANTT-SCHEDULE-ALL-2026-12-02.csv'
  );

  const activeCritical = buildProjectGanttTimeline({
    projects,
    tasks,
    activeProjectId: 'p1',
    scope: 'active_project',
    filter: 'critical',
    referenceDateIso: '2026-11-25',
  });
  assert.equal(
    buildGanttCsvFilename(activeCritical, '2026-12-02'),
    'CEP-GANTT-SCHEDULE-KPR-01-CRITICAL-2026-12-02.csv'
  );
  assert.equal(buildProjectGanttCsv(activeCritical).split('\n').length, 3);
});

