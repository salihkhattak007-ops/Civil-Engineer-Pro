import test from 'node:test';
import assert from 'node:assert/strict';
import { solveCpmAndEvm, summarizeCpmProgress } from '../src/engineering/construction';
import type { TaskRecord } from '../src/types/domain';

function makeTask(overrides: Partial<TaskRecord> & { id: string; title: string }): TaskRecord {
  const now = '2026-04-01T00:00:00.000Z';
  return {
    id: overrides.id,
    projectId: 'proj-1',
    activityCode: overrides.activityCode,
    title: overrides.title,
    discipline: 'Civil Engineering',
    dueDate: '2026-05-01',
    status: overrides.status ?? 'Pending',
    priority: 'High',
    assignee: 'Lead Engineer',
    progress: overrides.progress ?? 0,
    startOffsetDays: overrides.startOffsetDays ?? 0,
    durationDays: overrides.durationDays ?? 5,
    predecessorIds: overrides.predecessorIds ?? [],
    plannedValue: overrides.plannedValue ?? 100_000,
    actualCost: overrides.actualCost ?? 0,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'synced',
  };
}

test('summarizeCpmProgress returns clean empty metrics for zero tasks', () => {
  const cpm = solveCpmAndEvm([]);
  const summary = summarizeCpmProgress(cpm);

  assert.equal(summary.totalActivities, 0);
  assert.equal(summary.criticalCount, 0);
  assert.equal(summary.nonCriticalCount, 0);
  assert.equal(summary.completedCount, 0);
  assert.equal(summary.overallCompletionPct, 0);
  assert.equal(summary.criticalPathCompletionPct, 0);
  assert.equal(summary.minDurationDays, 0);
  assert.equal(summary.avgDurationDays, 0);
  assert.equal(summary.maxDurationDays, 0);
  assert.equal(summary.criticalProgressSeries.length, 0);
  assert.equal(summary.durationBars.length, 0);
  assert.equal(summary.durationBuckets.length, 4);
  assert.ok(summary.durationBuckets.every((b) => b.totalCount === 0));
});

test('summarizeCpmProgress computes accurate counts, duration-weighted critical completion, sparkline series, and duration buckets', () => {
  const tasks: TaskRecord[] = [
    // Critical chain: t1 (10d, 100%) -> t2 (20d, 50%) -> t4 (25d, 0%) => critical total = 55d, earned = 10 + 10 + 0 = 20d (36.4%)
    makeTask({
      id: 't1',
      activityCode: 'A1010',
      title: 'Site Mobilization',
      durationDays: 10,
      progress: 100,
      status: 'Completed',
    }),
    makeTask({
      id: 't2',
      activityCode: 'A1020',
      title: 'Pile Cap Excavation',
      durationDays: 20,
      progress: 50,
      status: 'In Progress',
      predecessorIds: ['t1'],
    }),
    // Non-critical parallel task: t3 (4d, 25%, Delayed) with float
    makeTask({
      id: 't3',
      activityCode: 'A1030',
      title: 'Submittal Review',
      durationDays: 4,
      progress: 25,
      status: 'Delayed',
      predecessorIds: ['t1'],
    }),
    makeTask({
      id: 't4',
      activityCode: 'A1040',
      title: 'Superstructure Concrete',
      durationDays: 25,
      progress: 0,
      status: 'Pending',
      predecessorIds: ['t2'],
    }),
  ];

  const cpm = solveCpmAndEvm(tasks);
  const summary = summarizeCpmProgress(cpm);

  // Activity counts
  assert.equal(summary.totalActivities, 4);
  assert.equal(summary.criticalCount, 3);
  assert.equal(summary.nonCriticalCount, 1);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.inProgressCount, 1);
  assert.equal(summary.delayedCount, 1);
  assert.equal(summary.pendingCount, 1);
  assert.equal(
    summary.completedCount + summary.inProgressCount + summary.delayedCount + summary.pendingCount,
    summary.totalActivities
  );

  // Critical path completion: 20 / 55 = 36.3636... => 36.4%
  assert.equal(summary.criticalTotalDays, 55);
  assert.equal(summary.criticalCompletedDays, 20);
  assert.equal(summary.criticalPathCompletionPct, 36.4);

  // Overall weighted completion: (10 + 10 + 1 + 0) / (10 + 20 + 4 + 25) = 21 / 59 = 35.59... => 35.6%
  assert.equal(summary.totalDurationDays, 59);
  assert.equal(summary.overallCompletionPct, 35.6);
  assert.equal(summary.nonCriticalCompletionPct, 25);
  // Average unweighted progress: (100 + 50 + 25 + 0) / 4 = 43.75 => 43.8%
  assert.equal(summary.averageProgressPct, 43.8);

  // Duration stats
  assert.equal(summary.minDurationDays, 4);
  assert.equal(summary.maxDurationDays, 25);
  assert.equal(summary.avgDurationDays, 14.8);

  // Critical sparkline series is chronologically ordered along the critical path
  assert.equal(summary.criticalProgressSeries.length, 3);
  assert.deepEqual(
    summary.criticalProgressSeries.map((p) => p.activityCode),
    ['A1010', 'A1020', 'A1040']
  );
  assert.equal(summary.criticalProgressSeries[0].cumulativeEarnedDays, 10);
  assert.equal(summary.criticalProgressSeries[1].cumulativeEarnedDays, 20);
  assert.equal(summary.criticalProgressSeries[2].cumulativeProgressPct, 36.4);

  // Duration buckets: 1–5d (t3), 6–10d (t1), 11–20d (t2), 21+d (t4)
  assert.deepEqual(
    summary.durationBuckets.map((b) => ({
      label: b.label,
      total: b.totalCount,
      crit: b.criticalCount,
      nonCrit: b.nonCriticalCount,
    })),
    [
      { label: '1–5d', total: 1, crit: 0, nonCrit: 1 },
      { label: '6–10d', total: 1, crit: 1, nonCrit: 0 },
      { label: '11–20d', total: 1, crit: 1, nonCrit: 0 },
      { label: '21+d', total: 1, crit: 1, nonCrit: 0 },
    ]
  );
});

test('summarizeCpmProgress handles single critical task and clamps extreme progress values', () => {
  const tasks: TaskRecord[] = [
    makeTask({
      id: 'solo',
      activityCode: 'A1001',
      title: 'Commissioning',
      durationDays: 8,
      progress: 130, // clamps to 100
      status: 'In Progress',
    }),
  ];

  const cpm = solveCpmAndEvm(tasks);
  const summary = summarizeCpmProgress(cpm);

  assert.equal(summary.totalActivities, 1);
  assert.equal(summary.criticalCount, 1);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.criticalPathCompletionPct, 100);
  assert.equal(summary.overallCompletionPct, 100);
  assert.equal(summary.criticalProgressSeries.length, 1);
  assert.equal(summary.criticalProgressSeries[0].progress, 100);
});
