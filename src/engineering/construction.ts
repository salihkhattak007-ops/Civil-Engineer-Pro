import type { TaskRecord, TaskStatus } from '../types/domain';
import { splitActivityCodeAndName } from './cpmScheduleImport';

export interface CpmNode {
  task: TaskRecord;
  durationDays: number;
  es: number; // Early Start (day)
  ef: number; // Early Finish (day)
  ls: number; // Late Start (day)
  lf: number; // Late Finish (day)
  totalFloatDays: number;
  isCritical: boolean;
}

export interface EvmSummary {
  totalPlannedValue: number;
  earnedValue: number;
  actualCost: number;
  spi: number; // EV / PV
  cpi: number; // EV / AC
  scheduleVariance: number;
  costVariance: number;
  estimateAtCompletion: number;
}

export interface CpmScheduleResult {
  nodes: CpmNode[];
  projectDurationDays: number;
  criticalPathIds: string[];
  hasCycle: boolean;
  evm: EvmSummary;
}

export interface CpmCriticalSparkPoint {
  taskId: string;
  activityCode: string;
  title: string;
  durationDays: number;
  es: number;
  ef: number;
  progress: number;
  cumulativePlannedDays: number;
  cumulativeEarnedDays: number;
  cumulativeProgressPct: number;
}

export interface CpmDurationBarItem {
  taskId: string;
  activityCode: string;
  title: string;
  durationDays: number;
  progress: number;
  isCritical: boolean;
  status: TaskStatus;
  totalFloatDays: number;
}

export interface CpmDurationBucket {
  label: string;
  minDays: number;
  maxDays: number | null;
  totalCount: number;
  criticalCount: number;
  nonCriticalCount: number;
}

export interface CpmProgressSummary {
  totalActivities: number;
  criticalCount: number;
  nonCriticalCount: number;
  completedCount: number;
  inProgressCount: number;
  pendingCount: number;
  delayedCount: number;
  projectDurationDays: number;
  totalDurationDays: number;
  criticalTotalDays: number;
  criticalCompletedDays: number;
  overallCompletionPct: number;
  criticalPathCompletionPct: number;
  nonCriticalCompletionPct: number;
  averageProgressPct: number;
  minDurationDays: number;
  avgDurationDays: number;
  maxDurationDays: number;
  criticalProgressSeries: CpmCriticalSparkPoint[];
  durationBars: CpmDurationBarItem[];
  durationBuckets: CpmDurationBucket[];
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function clampProgress(val: number | undefined): number {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return 0;
  return Math.min(100, Math.max(0, num));
}

export function solveCpmAndEvm(tasks: TaskRecord[]): CpmScheduleResult {
  if (tasks.length === 0) {
    return {
      nodes: [],
      projectDurationDays: 0,
      criticalPathIds: [],
      hasCycle: false,
      evm: {
        totalPlannedValue: 0,
        earnedValue: 0,
        actualCost: 0,
        spi: 1,
        cpi: 1,
        scheduleVariance: 0,
        costVariance: 0,
        estimateAtCompletion: 0,
      },
    };
  }

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const t of tasks) {
    const validPreds = (t.predecessorIds ?? []).filter((pid) => pid !== t.id && byId.has(pid));
    inDegree.set(t.id, validPreds.length);
    for (const pid of validPreds) {
      const list = dependents.get(pid) ?? [];
      list.push(t.id);
      dependents.set(pid, list);
    }
  }

  // Kahn's topological sort
  const queue: string[] = [];
  for (const t of tasks) {
    if ((inDegree.get(t.id) ?? 0) === 0) queue.push(t.id);
  }
  const topo: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    topo.push(id);
    for (const nextId of dependents.get(id) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 0) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) queue.push(nextId);
    }
  }

  const hasCycle = topo.length < tasks.length;
  const order = hasCycle ? tasks.map((t) => t.id) : topo;

  const esMap = new Map<string, number>();
  const efMap = new Map<string, number>();
  const durMap = new Map<string, number>();

  for (const id of order) {
    const t = byId.get(id)!;
    const dur = Math.max(1, Math.trunc(Number(t.durationDays ?? 5) || 5));
    durMap.set(id, dur);
    const preds = (t.predecessorIds ?? []).filter((pid) => pid !== id && byId.has(pid));
    let es = Math.max(0, Math.trunc(Number(t.startOffsetDays ?? 0) || 0));
    for (const pid of preds) {
      es = Math.max(es, efMap.get(pid) ?? 0);
    }
    esMap.set(id, es);
    efMap.set(id, es + dur);
  }

  const projectDurationDays = Math.max(
    1,
    ...Array.from(efMap.values())
  );

  // Backward pass
  const lsMap = new Map<string, number>();
  const lfMap = new Map<string, number>();

  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const succs = dependents.get(id) ?? [];
    let lf = projectDurationDays;
    if (succs.length > 0) {
      lf = Math.min(...succs.map((sid) => lsMap.get(sid) ?? projectDurationDays));
    }
    const dur = durMap.get(id) ?? 1;
    lfMap.set(id, lf);
    lsMap.set(id, lf - dur);
  }

  const nodes: CpmNode[] = tasks.map((t) => {
    const dur = durMap.get(t.id) ?? 5;
    const es = esMap.get(t.id) ?? 0;
    const ef = efMap.get(t.id) ?? dur;
    const ls = lsMap.get(t.id) ?? 0;
    const lf = lfMap.get(t.id) ?? dur;
    const totalFloatDays = ls - es;
    return {
      task: t,
      durationDays: dur,
      es,
      ef,
      ls,
      lf,
      totalFloatDays,
      isCritical: totalFloatDays <= 0,
    };
  });

  // Sort by Early Start then Criticality
  nodes.sort((a, b) => a.es - b.es || Number(b.isCritical) - Number(a.isCritical));

  const criticalPathIds = nodes.filter((n) => n.isCritical).map((n) => n.task.id);

  // Earned Value Management (EVM)
  let totalPlannedValue = 0;
  let earnedValue = 0;
  let actualCost = 0;

  for (const t of tasks) {
    const pv = Math.max(0, Number(t.plannedValue ?? 0) || 0);
    const ac = Math.max(0, Number(t.actualCost ?? 0) || 0);
    const pct = clampProgress(t.progress) / 100;
    totalPlannedValue += pv;
    earnedValue += pv * pct;
    actualCost += ac;
  }

  const spi = totalPlannedValue > 0 ? earnedValue / totalPlannedValue : 1;
  const cpi = actualCost > 0 ? earnedValue / actualCost : 1;
  const estimateAtCompletion = cpi > 0 ? totalPlannedValue / cpi : totalPlannedValue;

  return {
    nodes,
    projectDurationDays,
    criticalPathIds,
    hasCycle,
    evm: {
      totalPlannedValue: Math.round(totalPlannedValue),
      earnedValue: Math.round(earnedValue),
      actualCost: Math.round(actualCost),
      spi: Math.round(spi * 100) / 100,
      cpi: Math.round(cpi * 100) / 100,
      scheduleVariance: Math.round(earnedValue - totalPlannedValue),
      costVariance: Math.round(earnedValue - actualCost),
      estimateAtCompletion: Math.round(estimateAtCompletion),
    },
  };
}

export function summarizeCpmProgress(cpm: CpmScheduleResult): CpmProgressSummary {
  const buckets: CpmDurationBucket[] = [
    { label: '1–5d', minDays: 1, maxDays: 5, totalCount: 0, criticalCount: 0, nonCriticalCount: 0 },
    { label: '6–10d', minDays: 6, maxDays: 10, totalCount: 0, criticalCount: 0, nonCriticalCount: 0 },
    { label: '11–20d', minDays: 11, maxDays: 20, totalCount: 0, criticalCount: 0, nonCriticalCount: 0 },
    { label: '21+d', minDays: 21, maxDays: null, totalCount: 0, criticalCount: 0, nonCriticalCount: 0 },
  ];

  const totalActivities = cpm.nodes.length;
  if (totalActivities === 0) {
    return {
      totalActivities: 0,
      criticalCount: 0,
      nonCriticalCount: 0,
      completedCount: 0,
      inProgressCount: 0,
      pendingCount: 0,
      delayedCount: 0,
      projectDurationDays: 0,
      totalDurationDays: 0,
      criticalTotalDays: 0,
      criticalCompletedDays: 0,
      overallCompletionPct: 0,
      criticalPathCompletionPct: 0,
      nonCriticalCompletionPct: 0,
      averageProgressPct: 0,
      minDurationDays: 0,
      avgDurationDays: 0,
      maxDurationDays: 0,
      criticalProgressSeries: [],
      durationBars: [],
      durationBuckets: buckets,
    };
  }

  let criticalCount = 0;
  let nonCriticalCount = 0;
  let completedCount = 0;
  let inProgressCount = 0;
  let pendingCount = 0;
  let delayedCount = 0;

  let totalDurationDays = 0;
  let totalEarnedDays = 0;
  let criticalTotalDays = 0;
  let criticalEarnedDays = 0;
  let nonCriticalTotalDays = 0;
  let nonCriticalEarnedDays = 0;
  let progressSum = 0;
  let minDurationDays = Infinity;
  let maxDurationDays = 0;

  const durationBars: CpmDurationBarItem[] = [];
  const criticalNodes: Array<{
    node: CpmNode;
    activityCode: string;
    activityName: string;
    progress: number;
  }> = [];

  cpm.nodes.forEach((node, idx) => {
    const progress = clampProgress(node.task.progress);
    const dur = Math.max(1, node.durationDays);
    const earned = dur * (progress / 100);
    const { activityCode, activityName } = splitActivityCodeAndName(
      node.task.activityCode,
      node.task.title,
      idx + 1
    );

    totalDurationDays += dur;
    totalEarnedDays += earned;
    progressSum += progress;
    if (dur < minDurationDays) minDurationDays = dur;
    if (dur > maxDurationDays) maxDurationDays = dur;

    if (node.isCritical) {
      criticalCount += 1;
      criticalTotalDays += dur;
      criticalEarnedDays += earned;
      criticalNodes.push({ node, activityCode, activityName, progress });
    } else {
      nonCriticalCount += 1;
      nonCriticalTotalDays += dur;
      nonCriticalEarnedDays += earned;
    }

    if (node.task.status === 'Completed' || progress >= 100) {
      completedCount += 1;
    } else if (node.task.status === 'Delayed') {
      delayedCount += 1;
    } else if (node.task.status === 'In Progress' || node.task.status === 'Review') {
      inProgressCount += 1;
    } else {
      pendingCount += 1;
    }

    const bucket = buckets.find(
      (b) => dur >= b.minDays && (b.maxDays === null || dur <= b.maxDays)
    );
    if (bucket) {
      bucket.totalCount += 1;
      if (node.isCritical) bucket.criticalCount += 1;
      else bucket.nonCriticalCount += 1;
    }

    durationBars.push({
      taskId: node.task.id,
      activityCode,
      title: activityName,
      durationDays: dur,
      progress: Math.round(progress),
      isCritical: node.isCritical,
      status: node.task.status,
      totalFloatDays: node.totalFloatDays,
    });
  });

  let cumulativePlanned = 0;
  let cumulativeEarned = 0;
  const criticalProgressSeries: CpmCriticalSparkPoint[] = criticalNodes.map(
    ({ node, activityCode, activityName, progress }) => {
      const dur = Math.max(1, node.durationDays);
      cumulativePlanned += dur;
      cumulativeEarned += dur * (progress / 100);
      const cumulativeProgressPct =
        criticalTotalDays > 0 ? round1((cumulativeEarned / criticalTotalDays) * 100) : 0;

      return {
        taskId: node.task.id,
        activityCode,
        title: activityName,
        durationDays: dur,
        es: node.es,
        ef: node.ef,
        progress: Math.round(progress),
        cumulativePlannedDays: cumulativePlanned,
        cumulativeEarnedDays: round1(cumulativeEarned),
        cumulativeProgressPct,
      };
    }
  );

  return {
    totalActivities,
    criticalCount,
    nonCriticalCount,
    completedCount,
    inProgressCount,
    pendingCount,
    delayedCount,
    projectDurationDays: cpm.projectDurationDays,
    totalDurationDays,
    criticalTotalDays,
    criticalCompletedDays: round1(criticalEarnedDays),
    overallCompletionPct: totalDurationDays > 0 ? round1((totalEarnedDays / totalDurationDays) * 100) : 0,
    criticalPathCompletionPct:
      criticalTotalDays > 0 ? round1((criticalEarnedDays / criticalTotalDays) * 100) : 0,
    nonCriticalCompletionPct:
      nonCriticalTotalDays > 0 ? round1((nonCriticalEarnedDays / nonCriticalTotalDays) * 100) : 0,
    averageProgressPct: round1(progressSum / totalActivities),
    minDurationDays: Number.isFinite(minDurationDays) ? minDurationDays : 0,
    avgDurationDays: round1(totalDurationDays / totalActivities),
    maxDurationDays,
    criticalProgressSeries,
    durationBars,
    durationBuckets: buckets,
  };
}
