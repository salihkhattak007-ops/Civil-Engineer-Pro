import type { ProjectRecord, TaskRecord } from '../types/domain';

export type GanttScope = 'all_projects' | 'active_project';
export type GanttStatusFilter = 'all' | 'active' | 'critical';
export type GanttSemanticTone = 'vector' | 'ok' | 'warn' | 'err' | 'muted';

export interface GanttMilestoneItem {
  id: string;
  projectId: string;
  projectCode: string;
  title: string;
  discipline: string;
  assignee: string;
  status: TaskRecord['status'];
  priority: TaskRecord['priority'];
  progressPct: number;
  startDateIso: string;
  endDateIso: string;
  startMs: number;
  endMs: number;
  durationDays: number;
  predecessorIds: string[];
  leftPct: number;
  widthPct: number;
  markerPct: number;
  tone: GanttSemanticTone;
  isCritical: boolean;
}

export interface GanttProjectRow {
  projectId: string;
  code: string;
  name: string;
  status: ProjectRecord['status'];
  progressPct: number;
  startDateIso: string;
  endDateIso: string;
  startMs: number;
  endMs: number;
  durationDays: number;
  leftPct: number;
  widthPct: number;
  tone: GanttSemanticTone;
  isActive: boolean;
  milestones: GanttMilestoneItem[];
  completedMilestones: number;
  criticalMilestones: number;
}

export interface GanttTimeTick {
  key: string;
  label: string;
  dateIso: string;
  leftPct: number;
}

export interface ProjectGanttTimeline {
  scope: GanttScope;
  filter: GanttStatusFilter;
  windowStartIso: string;
  windowEndIso: string;
  windowStartMs: number;
  windowEndMs: number;
  totalWindowDays: number;
  todayIso: string;
  todayPct: number | null;
  tickGranularity: 'week' | 'month' | 'quarter';
  ticks: GanttTimeTick[];
  projects: GanttProjectRow[];
  totalProjects: number;
  totalMilestones: number;
  completedMilestones: number;
  criticalMilestones: number;
  avgScheduleProgressPct: number;
}

const MS_PER_DAY = 86_400_000;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseIsoDateUtc(iso: string | undefined | null): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  return Number.isFinite(ms) ? ms : null;
}

export function formatUtcDateIso(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShortScheduleDate(iso: string): string {
  const ms = parseIsoDateUtc(iso);
  if (ms === null) return iso || 'TBD';
  const d = new Date(ms);
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}, ${String(
    d.getUTCFullYear()
  ).slice(-2)}`;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function roundTo(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function projectTone(status: ProjectRecord['status']): GanttSemanticTone {
  switch (status) {
    case 'Completed':
      return 'ok';
    case 'Active':
      return 'vector';
    case 'On Hold':
      return 'warn';
    default:
      return 'muted';
  }
}

function milestoneTone(status: TaskRecord['status'], priority: TaskRecord['priority']): GanttSemanticTone {
  if (status === 'Completed') return 'ok';
  if (status === 'Delayed') return 'err';
  if (priority === 'Critical') return 'err';
  if (status === 'Review') return 'warn';
  if (status === 'In Progress') return 'vector';
  return 'muted';
}

function buildTimeTicks(windowStartMs: number, windowEndMs: number): {
  granularity: 'week' | 'month' | 'quarter';
  ticks: GanttTimeTick[];
} {
  const spanMs = Math.max(MS_PER_DAY, windowEndMs - windowStartMs);
  const totalDays = spanMs / MS_PER_DAY;

  const ticks: GanttTimeTick[] = [];

  if (totalDays <= 75) {
    // Weekly ticks aligned to Mondays or 7-day intervals from start
    let cursor = windowStartMs;
    while (cursor <= windowEndMs) {
      const d = new Date(cursor);
      const leftPct = roundTo(((cursor - windowStartMs) / spanMs) * 100, 2);
      ticks.push({
        key: `w-${cursor}`,
        label: `${SHORT_MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}`,
        dateIso: formatUtcDateIso(cursor),
        leftPct: clampPct(leftPct),
      });
      cursor += 7 * MS_PER_DAY;
    }
    return { granularity: 'week', ticks };
  }

  const startDate = new Date(windowStartMs);
  const year = startDate.getUTCFullYear();
  let month = startDate.getUTCMonth();

  if (totalDays <= 430) {
    // Monthly ticks
    let cursor = Date.UTC(year, month, 1);
    if (cursor < windowStartMs) {
      month += 1;
      cursor = Date.UTC(year, month, 1);
    }
    while (cursor <= windowEndMs) {
      const d = new Date(cursor);
      const leftPct = roundTo(((cursor - windowStartMs) / spanMs) * 100, 2);
      ticks.push({
        key: `m-${d.getUTCFullYear()}-${d.getUTCMonth()}`,
        label: `${SHORT_MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(-2)}`,
        dateIso: formatUtcDateIso(cursor),
        leftPct: clampPct(leftPct),
      });
      month += 1;
      cursor = Date.UTC(year, month, 1);
    }
    return { granularity: 'month', ticks };
  }

  // Quarterly ticks for multi-year portfolio schedules
  let quarterMonth = Math.floor(month / 3) * 3;
  let cursor = Date.UTC(year, quarterMonth, 1);
  if (cursor < windowStartMs) {
    quarterMonth += 3;
    cursor = Date.UTC(year, quarterMonth, 1);
  }
  while (cursor <= windowEndMs) {
    const d = new Date(cursor);
    const q = Math.floor(d.getUTCMonth() / 3) + 1;
    const leftPct = roundTo(((cursor - windowStartMs) / spanMs) * 100, 2);
    ticks.push({
      key: `q-${d.getUTCFullYear()}-${q}`,
      label: `Q${q} '${String(d.getUTCFullYear()).slice(-2)}`,
      dateIso: formatUtcDateIso(cursor),
      leftPct: clampPct(leftPct),
    });
    quarterMonth += 3;
    cursor = Date.UTC(year, quarterMonth, 1);
  }
  return { granularity: 'quarter', ticks };
}

export function buildProjectGanttTimeline(params: {
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  activeProjectId: string | null;
  scope?: GanttScope;
  filter?: GanttStatusFilter;
  referenceDateIso?: string;
}): ProjectGanttTimeline {
  const filter: GanttStatusFilter = params.filter ?? 'all';
  const nonArchived = params.projects.filter((p) => p.status !== 'Archived');
  const activeProj = params.activeProjectId
    ? nonArchived.find((p) => p.id === params.activeProjectId) ?? null
    : null;

  const effectiveScope: GanttScope =
    params.scope === 'active_project' && activeProj ? 'active_project' : 'all_projects';

  const todayMs =
    parseIsoDateUtc(params.referenceDateIso) ??
    parseIsoDateUtc(new Date().toISOString().slice(0, 10)) ??
    Date.UTC(2026, 10, 20);
  const todayIso = formatUtcDateIso(todayMs);

  let scopedProjects =
    effectiveScope === 'active_project' && activeProj ? [activeProj] : nonArchived;

  if (filter === 'active') {
    scopedProjects = scopedProjects.filter((p) => p.status === 'Active');
  }

  // First pass: resolve raw start/end timestamps for projects and their milestones
  interface RawMilestone {
    task: TaskRecord;
    projectCode: string;
    startMs: number;
    endMs: number;
    durationDays: number;
    isCritical: boolean;
  }

  interface RawProject {
    project: ProjectRecord;
    startMs: number;
    endMs: number;
    durationDays: number;
    milestones: RawMilestone[];
  }

  const rawProjects: RawProject[] = [];

  for (const project of scopedProjects) {
    const projectStart = parseIsoDateUtc(project.startDate) ?? todayMs - 30 * MS_PER_DAY;
    const rawProjectEnd = parseIsoDateUtc(project.completionDate) ?? projectStart + 180 * MS_PER_DAY;
    const projectEnd = Math.max(rawProjectEnd, projectStart + MS_PER_DAY);

    const linkedTasks = params.tasks
      .filter((t) => t.projectId === project.id)
      .sort((a, b) => {
        const dueCmp = (a.dueDate || '').localeCompare(b.dueDate || '');
        if (dueCmp !== 0) return dueCmp;
        return (a.startOffsetDays ?? 0) - (b.startOffsetDays ?? 0);
      });

    const rawMilestones: RawMilestone[] = [];
    for (const task of linkedTasks) {
      const durationDays = Math.max(1, Math.round(Number(task.durationDays) || 5));
      const dueMs =
        parseIsoDateUtc(task.dueDate) ??
        projectStart + ((Number(task.startOffsetDays) || 0) + durationDays) * MS_PER_DAY;
      const startMs = dueMs - durationDays * MS_PER_DAY;
      const isCritical = task.priority === 'Critical' || task.status === 'Delayed';

      if (filter === 'critical' && !isCritical) {
        continue;
      }

      rawMilestones.push({
        task,
        projectCode: project.code,
        startMs,
        endMs: Math.max(dueMs, startMs + MS_PER_DAY),
        durationDays,
        isCritical,
      });
    }

    if (filter === 'critical' && rawMilestones.length === 0) {
      continue;
    }

    rawProjects.push({
      project,
      startMs: projectStart,
      endMs: projectEnd,
      durationDays: Math.max(1, Math.round((projectEnd - projectStart) / MS_PER_DAY)),
      milestones: rawMilestones,
    });
  }

  // Sort projects chronologically by start date (active project first if same start)
  rawProjects.sort((a, b) => {
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    return a.project.code.localeCompare(b.project.code);
  });

  if (rawProjects.length === 0) {
    return {
      scope: effectiveScope,
      filter,
      windowStartIso: todayIso,
      windowEndIso: formatUtcDateIso(todayMs + 30 * MS_PER_DAY),
      windowStartMs: todayMs,
      windowEndMs: todayMs + 30 * MS_PER_DAY,
      totalWindowDays: 30,
      todayIso,
      todayPct: 0,
      tickGranularity: 'week',
      ticks: [],
      projects: [],
      totalProjects: 0,
      totalMilestones: 0,
      completedMilestones: 0,
      criticalMilestones: 0,
      avgScheduleProgressPct: 0,
    };
  }

  // Compute timeline window bounds:
  // In active_project scope when milestones exist, zoom tightly around milestones so individual
  // deliverable bars (5–14 days) are crisp and readable! Otherwise span full project schedules.
  let minMs = Infinity;
  let maxMs = -Infinity;

  const zoomToMilestones =
    effectiveScope === 'active_project' &&
    rawProjects.length === 1 &&
    rawProjects[0].milestones.length > 0;

  if (zoomToMilestones) {
    for (const m of rawProjects[0].milestones) {
      if (m.startMs < minMs) minMs = m.startMs;
      if (m.endMs > maxMs) maxMs = m.endMs;
    }
    const padDays = Math.max(3, Math.round(((maxMs - minMs) / MS_PER_DAY) * 0.1));
    minMs -= padDays * MS_PER_DAY;
    maxMs += padDays * MS_PER_DAY;
  } else {
    for (const rp of rawProjects) {
      if (rp.startMs < minMs) minMs = rp.startMs;
      if (rp.endMs > maxMs) maxMs = rp.endMs;
      for (const m of rp.milestones) {
        if (m.startMs < minMs) minMs = m.startMs;
        if (m.endMs > maxMs) maxMs = m.endMs;
      }
    }
    const padDays = Math.max(7, Math.round(((maxMs - minMs) / MS_PER_DAY) * 0.04));
    minMs -= padDays * MS_PER_DAY;
    maxMs += padDays * MS_PER_DAY;
  }

  const windowSpanMs = Math.max(MS_PER_DAY, maxMs - minMs);
  const totalWindowDays = Math.max(1, Math.round(windowSpanMs / MS_PER_DAY));
  const { granularity, ticks } = buildTimeTicks(minMs, maxMs);

  const todayPct =
    todayMs >= minMs && todayMs <= maxMs
      ? roundTo(((todayMs - minMs) / windowSpanMs) * 100, 2)
      : null;

  let totalMilestones = 0;
  let completedMilestones = 0;
  let criticalMilestones = 0;

  const projects: GanttProjectRow[] = rawProjects.map((rp) => {
    const rawLeft = ((rp.startMs - minMs) / windowSpanMs) * 100;
    const rawRight = ((rp.endMs - minMs) / windowSpanMs) * 100;
    const leftPct = roundTo(clampPct(rawLeft), 2);
    const rightPct = roundTo(clampPct(rawRight), 2);
    const widthPct = roundTo(Math.max(1.5, rightPct - leftPct), 2);

    const milestones: GanttMilestoneItem[] = rp.milestones.map((rm) => {
      const mLeft = roundTo(clampPct(((rm.startMs - minMs) / windowSpanMs) * 100), 2);
      const mRight = roundTo(clampPct(((rm.endMs - minMs) / windowSpanMs) * 100), 2);
      const mWidth = roundTo(Math.max(1.6, mRight - mLeft), 2);

      totalMilestones += 1;
      if (rm.task.status === 'Completed' || Number(rm.task.progress) >= 100) {
        completedMilestones += 1;
      }
      if (rm.isCritical) {
        criticalMilestones += 1;
      }

      return {
        id: rm.task.id,
        projectId: rp.project.id,
        projectCode: rp.project.code,
        title: rm.task.title,
        discipline: rm.task.discipline,
        assignee: rm.task.assignee,
        status: rm.task.status,
        priority: rm.task.priority,
        progressPct: roundTo(clampPct(Number(rm.task.progress)), 1),
        startDateIso: formatUtcDateIso(rm.startMs),
        endDateIso: formatUtcDateIso(rm.endMs),
        startMs: rm.startMs,
        endMs: rm.endMs,
        durationDays: rm.durationDays,
        predecessorIds: rm.task.predecessorIds ?? [],
        leftPct: mLeft,
        widthPct: mWidth,
        markerPct: mRight,
        tone: milestoneTone(rm.task.status, rm.task.priority),
        isCritical: rm.isCritical,
      };
    });

    const pCompleted = milestones.filter(
      (m) => m.status === 'Completed' || m.progressPct >= 100
    ).length;
    const pCritical = milestones.filter((m) => m.isCritical).length;

    return {
      projectId: rp.project.id,
      code: rp.project.code,
      name: rp.project.name,
      status: rp.project.status,
      progressPct: roundTo(clampPct(Number(rp.project.progress)), 1),
      startDateIso: formatUtcDateIso(rp.startMs),
      endDateIso: formatUtcDateIso(rp.endMs),
      startMs: rp.startMs,
      endMs: rp.endMs,
      durationDays: rp.durationDays,
      leftPct,
      widthPct,
      tone: projectTone(rp.project.status),
      isActive: params.activeProjectId === rp.project.id,
      milestones,
      completedMilestones: pCompleted,
      criticalMilestones: pCritical,
    };
  });

  const avgScheduleProgressPct =
    projects.length > 0
      ? roundTo(projects.reduce((sum, p) => sum + p.progressPct, 0) / projects.length, 1)
      : 0;

  return {
    scope: effectiveScope,
    filter,
    windowStartIso: formatUtcDateIso(minMs),
    windowEndIso: formatUtcDateIso(maxMs),
    windowStartMs: minMs,
    windowEndMs: maxMs,
    totalWindowDays,
    todayIso,
    todayPct,
    tickGranularity: granularity,
    ticks,
    projects,
    totalProjects: projects.length,
    totalMilestones,
    completedMilestones,
    criticalMilestones,
    avgScheduleProgressPct,
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildGanttCsvFilename(
  timeline: ProjectGanttTimeline,
  dateStamp?: string
): string {
  const stamp =
    dateStamp && /^\d{4}-\d{2}-\d{2}$/.test(dateStamp)
      ? dateStamp
      : new Date().toISOString().slice(0, 10);

  const scopeSegment =
    timeline.scope === 'active_project' && timeline.projects.length === 1
      ? timeline.projects[0].code
          .toUpperCase()
          .replace(/[^A-Z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'PROJECT'
      : 'ALL';

  const filterSegment =
    timeline.filter === 'all' ? '' : `-${timeline.filter.toUpperCase()}`;

  return `CEP-GANTT-SCHEDULE-${scopeSegment}${filterSegment}-${stamp}.csv`;
}

/**
 * Generates an RFC-4180 CSV schedule table structured for direct import into
 * external scheduling tools (Microsoft Project, Primavera P6, Smartsheet, Excel).
 */
export function buildProjectGanttCsv(timeline: ProjectGanttTimeline): string {
  const headers = [
    'WBS',
    'Row Type',
    'Task ID',
    'Project Code',
    'Project Name',
    'Task / Milestone Name',
    'Discipline',
    'Assignee',
    'Start Date',
    'Finish Date',
    'Duration (Days)',
    'Percent Complete (%)',
    'Status',
    'Priority',
    'Critical Path',
    'Predecessors',
  ];

  const rows: string[][] = [headers];

  timeline.projects.forEach((project, projectIdx) => {
    const projectWbs = String(projectIdx + 1);
    rows.push([
      projectWbs,
      'Project',
      project.projectId,
      project.code,
      project.name,
      project.name,
      'Project Summary',
      '',
      project.startDateIso,
      project.endDateIso,
      String(project.durationDays),
      project.progressPct.toFixed(1),
      project.status,
      project.criticalMilestones > 0 ? 'Critical' : 'Standard',
      project.criticalMilestones > 0 ? 'Yes' : 'No',
      '',
    ]);

    project.milestones.forEach((ms, msIdx) => {
      rows.push([
        `${projectWbs}.${msIdx + 1}`,
        'Milestone',
        ms.id,
        project.code,
        project.name,
        ms.title,
        ms.discipline,
        ms.assignee,
        ms.startDateIso,
        ms.endDateIso,
        String(ms.durationDays),
        ms.progressPct.toFixed(1),
        ms.status,
        ms.priority,
        ms.isCritical ? 'Yes' : 'No',
        ms.predecessorIds.join(';'),
      ]);
    });
  });

  return rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')).join('\n');
}

