import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Download,
  RotateCcw,
} from 'lucide-react';
import {
  buildGanttCsvFilename,
  buildProjectGanttCsv,
  buildProjectGanttTimeline,
  formatShortScheduleDate,
  type GanttMilestoneItem,
  type GanttProjectRow,
  type GanttScope,
  type GanttSemanticTone,
  type GanttStatusFilter,
} from '../../services/projectGanttSchedule';
import type { WorkspaceSnapshot } from '../../services/workspaceService';
import type { ModuleId, ProjectRecord } from '../../types/domain';

interface ProjectGanttChartCardProps {
  snapshot: WorkspaceSnapshot;
  activeProject: ProjectRecord | null;
  onSelectProject: (projectId: string) => void;
  onNavigateModule: (moduleId: ModuleId) => void;
}

type InspectedScheduleItem =
  | { kind: 'project'; project: GanttProjectRow }
  | { kind: 'milestone'; milestone: GanttMilestoneItem; projectName: string };

const FILTER_OPTIONS: Array<{ id: GanttStatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'critical', label: 'Critical' },
];

function toneCssVar(tone: GanttSemanticTone): string {
  switch (tone) {
    case 'ok':
      return 'var(--cep-ok)';
    case 'vector':
      return 'var(--cep-vector)';
    case 'warn':
      return 'var(--cep-warn)';
    case 'err':
      return 'var(--cep-err)';
    default:
      return 'var(--cep-text-muted)';
  }
}

function toneBgCssVar(tone: GanttSemanticTone): string {
  switch (tone) {
    case 'ok':
      return 'var(--cep-ok-bg)';
    case 'vector':
      return 'var(--cep-vector-bg)';
    case 'warn':
      return 'var(--cep-warn-bg)';
    case 'err':
      return 'var(--cep-err-bg)';
    default:
      return 'var(--cep-surface-elevated)';
  }
}

function resolveInspectedScheduleItem(
  timelineProjects: GanttProjectRow[],
  selectedItemKey: string | null
): InspectedScheduleItem | null {
  if (selectedItemKey) {
    for (const proj of timelineProjects) {
      if (selectedItemKey === `proj:${proj.projectId}`) {
        return { kind: 'project', project: proj };
      }
      for (const ms of proj.milestones) {
        if (selectedItemKey === `ms:${ms.id}`) {
          return { kind: 'milestone', milestone: ms, projectName: proj.name };
        }
      }
    }
  }

  const activeRow =
    timelineProjects.find((p) => p.isActive) ?? timelineProjects[0] ?? null;
  if (!activeRow) return null;
  const featuredMs =
    activeRow.milestones.find((m) => m.isCritical) ?? activeRow.milestones[0] ?? null;
  if (featuredMs) {
    return { kind: 'milestone', milestone: featuredMs, projectName: activeRow.name };
  }
  return { kind: 'project', project: activeRow };
}

export function ProjectGanttChartCard({
  snapshot,
  activeProject,
  onSelectProject,
  onNavigateModule,
}: ProjectGanttChartCardProps) {
  const [scope, setScope] = useState<GanttScope>('all_projects');
  const [filter, setFilter] = useState<GanttStatusFilter>('all');
  const [collapsedProjectIds, setCollapsedProjectIds] = useState<Record<string, boolean>>({});
  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);
  const [csvExportNotice, setCsvExportNotice] = useState<string | null>(null);

  const activeProjectId = activeProject?.id ?? null;
  const { projects: snapshotProjects, tasks: snapshotTasks } = snapshot;

  const timeline = useMemo(
    () =>
      buildProjectGanttTimeline({
        projects: snapshotProjects,
        tasks: snapshotTasks,
        activeProjectId,
        scope,
        filter,
      }),
    [snapshotProjects, snapshotTasks, activeProjectId, scope, filter]
  );

  const toggleProjectExpand = (projectId: string) => {
    setCollapsedProjectIds((prev) => ({
      ...prev,
      [projectId]: !prev[projectId],
    }));
  };

  const handleDownloadCsv = () => {
    if (timeline.projects.length === 0) return;
    const csv = buildProjectGanttCsv(timeline);
    const filename = buildGanttCsvFilename(timeline);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setCsvExportNotice(
      `Exported ${filename} (${timeline.totalProjects} ${
        timeline.totalProjects === 1 ? 'project' : 'projects'
      }, ${timeline.totalMilestones} ${
        timeline.totalMilestones === 1 ? 'milestone' : 'milestones'
      })`
    );
    window.setTimeout(() => setCsvExportNotice(null), 3500);
  };

  // Resolve inspected item from explicit click/hover or sensible default
  const inspectedItem = resolveInspectedScheduleItem(timeline.projects, selectedItemKey);

  return (
    <section
      data-testid="project-gantt-chart"
      aria-label="Project Schedule and Milestones Gantt Chart"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarRange className="h-4 w-4 text-[var(--cep-vector)] shrink-0" />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="font-display text-[13px] font-bold tracking-[-0.01em] text-[var(--cep-text)] whitespace-nowrap">
              Project Schedule &amp; Key Milestones
            </h2>
            <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)] whitespace-nowrap">
              Gantt · {timeline.totalProjects}{' '}
              {timeline.totalProjects === 1 ? 'project' : 'projects'} · {timeline.totalMilestones}{' '}
              {timeline.totalMilestones === 1 ? 'milestone' : 'milestones'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Scope Switcher */}
          <div
            role="group"
            aria-label="Gantt timeline scope"
            className="inline-flex items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={timeline.scope === 'all_projects'}
              onClick={() => setScope('all_projects')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                timeline.scope === 'all_projects'
                  ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              All Projects
            </button>
            <button
              type="button"
              disabled={!activeProject}
              aria-pressed={timeline.scope === 'active_project'}
              onClick={() => setScope('active_project')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                timeline.scope === 'active_project'
                  ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              Active Project
            </button>
          </div>

          {/* Filter Switcher */}
          <div
            role="group"
            aria-label="Filter Gantt schedule items"
            className="inline-flex items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-0.5"
          >
            {FILTER_OPTIONS.map((opt) => {
              const isSelected = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setFilter(opt.id)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                      : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="gantt-download-csv-btn"
            disabled={timeline.projects.length === 0}
            onClick={handleDownloadCsv}
            title="Download schedule and milestones as CSV for MS Project, Primavera P6, or Excel"
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download className="h-3 w-3" />
            Download CSV
          </button>

          <button
            type="button"
            onClick={() => onNavigateModule('projects')}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--cep-vector)] hover:underline whitespace-nowrap cursor-pointer"
          >
            Projects
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {csvExportNotice ? (
        <div
          role="status"
          data-testid="gantt-csv-export-status"
          className="px-3.5 py-1.5 border-b border-[var(--cep-ok-border)] bg-[var(--cep-ok-bg)] text-[11.5px] font-mono-tech text-[var(--cep-ok)]"
        >
          {csvExportNotice}
        </div>
      ) : null}

      {/* Hairline Schedule Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)]">
        <div className="px-3.5 py-2 border-b lg:border-b-0 border-r border-[var(--cep-border-subtle)] min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Schedule Horizon</div>
          <div className="mt-0.5 font-mono-tech text-[12.5px] font-semibold tabular-nums text-[var(--cep-text)] truncate">
            {formatShortScheduleDate(timeline.windowStartIso)} →{' '}
            {formatShortScheduleDate(timeline.windowEndIso)}
          </div>
          <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
            {timeline.totalWindowDays} days · {timeline.tickGranularity} scale
          </div>
        </div>

        <div className="px-3.5 py-2 border-b lg:border-b-0 lg:border-r border-[var(--cep-border-subtle)] min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Scheduled Projects</div>
          <div className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)]">
            {timeline.totalProjects}
          </div>
          <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
            Avg {timeline.avgScheduleProgressPct.toFixed(1)}% progress
          </div>
        </div>

        <div className="px-3.5 py-2 border-r border-[var(--cep-border-subtle)] min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Key Milestones</div>
          <div className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-vector)]">
            {timeline.totalMilestones}
          </div>
          <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
            {timeline.completedMilestones} completed
          </div>
        </div>

        <div className="px-3.5 py-2 min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Critical Path Items</div>
          <div
            className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums"
            style={{
              color:
                timeline.criticalMilestones > 0 ? 'var(--cep-err)' : 'var(--cep-ok)',
            }}
          >
            {timeline.criticalMilestones}
          </div>
          <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
            Today {formatShortScheduleDate(timeline.todayIso)}
          </div>
        </div>
      </div>

      {/* Gantt Body or Empty State */}
      {timeline.projects.length === 0 ? (
        <div
          data-testid="gantt-empty-state"
          className="px-4 py-8 text-center space-y-2"
        >
          <p className="text-[13px] font-medium text-[var(--cep-text)]">
            No project schedules match the current filter.
          </p>
          <p className="text-[11.5px] text-[var(--cep-text-muted)]">
            Reset to All Projects to view full project timelines and linked engineering milestones.
          </p>
          <button
            type="button"
            onClick={() => {
              setScope('all_projects');
              setFilter('all');
            }}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Schedule Filter
          </button>
        </div>
      ) : (
        <>
          {/* Legend Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-1.5 border-b border-[var(--cep-border-subtle)] bg-[var(--cep-surface)] text-[10.5px] text-[var(--cep-text-muted)]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] bg-[var(--cep-vector)]" />
                Active / In Progress
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] bg-[var(--cep-ok)]" />
                Completed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] bg-[var(--cep-err)]" />
                Critical / Delayed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2 w-2 rotate-45 bg-[var(--cep-vector)]"
                  aria-hidden="true"
                />
                Milestone Due Date
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-0 border-l border-dashed border-[var(--cep-warn)]" />
                Today
              </span>
            </div>
            <span className="font-mono-tech text-[10px] text-[var(--cep-text-unit)]">
              Click any project or milestone bar to inspect
            </span>
          </div>

          {/* Horizontally scrollable bounded Gantt container */}
          <div className="w-full overflow-x-auto">
            <div className="min-w-[660px]">
              {/* Timeline Axis Header */}
              <div className="flex border-b border-[var(--cep-border)] bg-[var(--cep-header-row)]">
                <div className="w-[180px] sm:w-[264px] shrink-0 border-r border-[var(--cep-border)] px-2.5 sm:px-3 py-1.5 flex items-center justify-between">
                  <span className="label-caps text-[var(--cep-text-muted)]">
                    Project / Milestone
                  </span>
                  <span className="label-caps text-[var(--cep-text-muted)]">Done</span>
                </div>
                <div className="flex-1 relative h-7 overflow-hidden">
                  {timeline.ticks.map((tick, idx) => {
                    const prevTick = idx > 0 ? timeline.ticks[idx - 1] : null;
                    const tooCloseToPrev = prevTick ? tick.leftPct - prevTick.leftPct < 8.5 : false;
                    const tooCloseToRightEdge = tick.leftPct > 91;
                    const coveredByToday =
                      timeline.todayPct !== null &&
                      Math.abs(tick.leftPct - timeline.todayPct) < 7.5;
                    const showLabel = !tooCloseToPrev && !tooCloseToRightEdge && !coveredByToday;

                    return (
                      <div
                        key={tick.key}
                        style={{ left: `${tick.leftPct}%` }}
                        className="absolute top-0 bottom-0 border-l border-[var(--cep-border-subtle)] pl-1.5 flex items-center"
                      >
                        {showLabel ? (
                          <span className="font-mono-tech text-[10px] tabular-nums whitespace-nowrap text-[var(--cep-text-muted)]">
                            {tick.label}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                  {timeline.todayPct !== null ? (
                    <div
                      data-testid="gantt-today-marker"
                      style={{ left: `${timeline.todayPct}%` }}
                      className="absolute top-0 bottom-0 border-l border-dashed border-[var(--cep-warn)] pointer-events-none z-20"
                    >
                      <span
                        className={`absolute top-1/2 -translate-y-1/2 bg-[var(--cep-header-row)] px-1 font-mono-tech text-[9.5px] font-semibold uppercase tracking-wider text-[var(--cep-warn)] whitespace-nowrap ${
                          timeline.todayPct > 86 ? 'right-1' : 'left-1'
                        }`}
                      >
                        Today
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Project & Milestone Rows */}
              <div className="divide-y divide-[var(--cep-border-subtle)]">
                {timeline.projects.map((project) => {
                  const isExpanded = !collapsedProjectIds[project.projectId];
                  const isProjectSelected =
                    selectedItemKey === `proj:${project.projectId}`;

                  return (
                    <React.Fragment key={project.projectId}>
                      {/* Project Summary Row */}
                      <div
                        data-testid={`gantt-project-row-${project.code}`}
                        className={`flex items-stretch transition-colors ${
                          isProjectSelected || project.isActive
                            ? 'bg-[var(--cep-vector-bg)]/45'
                            : 'bg-[var(--cep-surface)] hover:bg-[var(--cep-surface-alt)]'
                        }`}
                      >
                        {/* Left Project Label Cell */}
                        <div className="w-[180px] sm:w-[264px] shrink-0 border-r border-[var(--cep-border)] px-2 sm:px-2.5 py-2 flex items-center justify-between gap-1.5 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {project.milestones.length > 0 ? (
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} milestones for ${project.code}`}
                                onClick={() => toggleProjectExpand(project.projectId)}
                                className="p-0.5 rounded-[3px] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] hover:bg-[var(--cep-surface-elevated)] cursor-pointer shrink-0"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                            ) : (
                              <span className="w-4 shrink-0" />
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedItemKey(`proj:${project.projectId}`);
                                onSelectProject(project.projectId);
                              }}
                              className="text-left min-w-0 cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`font-mono-tech text-[11px] font-semibold whitespace-nowrap ${
                                    project.isActive
                                      ? 'text-[var(--cep-vector)]'
                                      : 'text-[var(--cep-text)]'
                                  }`}
                                >
                                  {project.code}
                                </span>
                                <span className="font-mono-tech text-[10px] text-[var(--cep-text-unit)] whitespace-nowrap">
                                  {project.milestones.length}M
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--cep-text-secondary)] truncate max-w-[105px] sm:max-w-[164px]">
                                {project.name}
                              </div>
                            </button>
                          </div>
                          <span className="font-mono-tech text-[11px] font-semibold tabular-nums text-[var(--cep-text)] shrink-0">
                            {project.progressPct.toFixed(0)}%
                          </span>
                        </div>

                        {/* Right Project Timeline Bar */}
                        <div className="flex-1 relative py-2 px-1">
                          {/* Background Gridlines */}
                          {timeline.ticks.map((tick) => (
                            <div
                              key={tick.key}
                              style={{ left: `${tick.leftPct}%` }}
                              className="absolute top-0 bottom-0 border-l border-[var(--cep-border-subtle)] pointer-events-none"
                            />
                          ))}
                          {timeline.todayPct !== null ? (
                            <div
                              style={{ left: `${timeline.todayPct}%` }}
                              className="absolute top-0 bottom-0 border-l border-dashed border-[var(--cep-warn)]/70 pointer-events-none z-10"
                            />
                          ) : null}

                          {/* Project Schedule Bar */}
                          <button
                            type="button"
                            data-testid="gantt-project-bar"
                            aria-label={`${project.code} ${project.name}: ${project.startDateIso} to ${project.endDateIso}, ${project.progressPct}% complete`}
                            onClick={() => {
                              setSelectedItemKey(`proj:${project.projectId}`);
                              onSelectProject(project.projectId);
                            }}
                            style={{
                              left: `${project.leftPct}%`,
                              width: `${project.widthPct}%`,
                              backgroundColor: toneBgCssVar(project.tone),
                              borderColor: toneCssVar(project.tone),
                            }}
                            className="absolute top-1/2 -translate-y-1/2 h-5 rounded-[3px] border overflow-hidden cursor-pointer group focus-visible:ring-2 focus-visible:ring-[var(--cep-vector)]"
                          >
                            {/* Progress fill inside project schedule bar */}
                            <span
                              style={{
                                width: `${project.progressPct}%`,
                                backgroundColor: toneCssVar(project.tone),
                              }}
                              className="block h-full opacity-80 group-hover:opacity-95 transition-opacity"
                            />
                          </button>

                          {/* Milestone Due Diamonds overlaid on Project Timeline */}
                          {project.milestones.map((ms) => (
                            <button
                              key={`diamond-${ms.id}`}
                              type="button"
                              data-testid="gantt-milestone-diamond"
                              aria-label={`Milestone ${ms.title} due ${ms.endDateIso}`}
                              title={`${ms.title} — Due ${ms.endDateIso} (${ms.progressPct}%)`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedItemKey(`ms:${ms.id}`);
                              }}
                              style={{
                                left: `${ms.markerPct}%`,
                                backgroundColor: toneCssVar(ms.tone),
                                borderColor: 'var(--cep-surface)',
                              }}
                              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-2.5 w-2.5 rotate-45 border z-20 cursor-pointer hover:scale-125 transition-transform"
                            />
                          ))}
                        </div>
                      </div>

                      {/* Nested Milestone Rows */}
                      {isExpanded
                        ? project.milestones.map((ms) => {
                            const isMsSelected = selectedItemKey === `ms:${ms.id}`;
                            const placeLabelLeft = ms.leftPct + ms.widthPct > 76;

                            return (
                              <div
                                key={ms.id}
                                data-testid={`gantt-milestone-row-${ms.id}`}
                                className={`flex items-stretch transition-colors ${
                                  isMsSelected
                                    ? 'bg-[var(--cep-surface-elevated)]'
                                    : 'bg-[var(--cep-surface-alt)]/55 hover:bg-[var(--cep-surface-alt)]'
                                }`}
                              >
                                {/* Left Milestone Label */}
                                <button
                                  type="button"
                                  onClick={() => setSelectedItemKey(`ms:${ms.id}`)}
                                  className="w-[180px] sm:w-[264px] shrink-0 border-r border-[var(--cep-border)] pl-5 sm:pl-7 pr-2 sm:pr-2.5 py-1.5 flex items-center justify-between gap-1.5 text-left cursor-pointer min-w-0"
                                >
                                  <div className="flex items-start gap-2 min-w-0">
                                    <span
                                      aria-hidden="true"
                                      style={{ backgroundColor: toneCssVar(ms.tone) }}
                                      className="mt-1.5 h-2 w-2 rotate-45 shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-medium text-[var(--cep-text)] truncate max-w-[100px] sm:max-w-[158px]">
                                        {ms.title}
                                      </div>
                                      <div className="text-[10px] text-[var(--cep-text-muted)] truncate max-w-[100px] sm:max-w-[158px]">
                                        {ms.discipline} · {ms.status}
                                      </div>
                                    </div>
                                  </div>
                                  <span className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-secondary)] shrink-0">
                                    {ms.durationDays}d
                                  </span>
                                </button>

                                {/* Right Milestone Gantt Bar */}
                                <div className="flex-1 relative py-1.5 px-1">
                                  {timeline.ticks.map((tick) => (
                                    <div
                                      key={tick.key}
                                      style={{ left: `${tick.leftPct}%` }}
                                      className="absolute top-0 bottom-0 border-l border-[var(--cep-border-subtle)] pointer-events-none"
                                    />
                                  ))}
                                  {timeline.todayPct !== null ? (
                                    <div
                                      style={{ left: `${timeline.todayPct}%` }}
                                      className="absolute top-0 bottom-0 border-l border-dashed border-[var(--cep-warn)]/70 pointer-events-none z-10"
                                    />
                                  ) : null}

                                  {/* Milestone Duration Bar */}
                                  <button
                                    type="button"
                                    data-testid="gantt-milestone-bar"
                                    aria-label={`Milestone ${ms.title}: ${ms.startDateIso} to ${ms.endDateIso}, ${ms.progressPct}% complete`}
                                    onClick={() => setSelectedItemKey(`ms:${ms.id}`)}
                                    style={{
                                      left: `${ms.leftPct}%`,
                                      width: `${ms.widthPct}%`,
                                      backgroundColor: toneBgCssVar(ms.tone),
                                      borderColor: toneCssVar(ms.tone),
                                    }}
                                    className="absolute top-1/2 -translate-y-1/2 h-3.5 rounded-[2px] border overflow-hidden cursor-pointer z-10"
                                  >
                                    <span
                                      style={{
                                        width: `${ms.progressPct}%`,
                                        backgroundColor: toneCssVar(ms.tone),
                                      }}
                                      className="block h-full opacity-90"
                                    />
                                  </button>

                                  {/* Inline Due Date & Progress Caption */}
                                  <span
                                    style={
                                      placeLabelLeft
                                        ? { right: `${Math.max(2, 100 - ms.leftPct + 1)}%` }
                                        : { left: `${Math.min(96, ms.leftPct + ms.widthPct + 1)}%` }
                                    }
                                    className="absolute top-1/2 -translate-y-1/2 font-mono-tech text-[10px] tabular-nums text-[var(--cep-text-muted)] whitespace-nowrap pointer-events-none"
                                  >
                                    {ms.progressPct.toFixed(0)}% · {formatShortScheduleDate(ms.endDateIso)}
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        : null}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Interactive Schedule Inspector Footer */}
          {inspectedItem ? (
            <div
              data-testid="gantt-schedule-inspector"
              className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3.5 py-2 text-[11.5px]"
            >
              {inspectedItem.kind === 'milestone' ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    <span className="font-mono-tech font-semibold text-[var(--cep-vector)] whitespace-nowrap">
                      {inspectedItem.milestone.projectCode}
                    </span>
                    <span className="font-medium text-[var(--cep-text)] truncate max-w-[280px] sm:max-w-[360px]">
                      {inspectedItem.milestone.title}
                    </span>
                    <span
                      className="font-mono-tech text-[11px] font-medium whitespace-nowrap"
                      style={{ color: toneCssVar(inspectedItem.milestone.tone) }}
                    >
                      {inspectedItem.milestone.status}
                      {inspectedItem.milestone.isCritical ? ' · Critical' : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-secondary)]">
                    <span>
                      {formatShortScheduleDate(inspectedItem.milestone.startDateIso)} →{' '}
                      {formatShortScheduleDate(inspectedItem.milestone.endDateIso)} (
                      {inspectedItem.milestone.durationDays}d)
                    </span>
                    <span>{inspectedItem.milestone.progressPct.toFixed(0)}% done</span>
                    <span className="text-[var(--cep-text-muted)]">
                      {inspectedItem.milestone.assignee}
                    </span>
                    {inspectedItem.milestone.predecessorIds.length > 0 ? (
                      <span className="text-[var(--cep-warn)]">
                        {inspectedItem.milestone.predecessorIds.length} dep
                      </span>
                    ) : null}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    <span className="font-mono-tech font-semibold text-[var(--cep-vector)] whitespace-nowrap">
                      {inspectedItem.project.code}
                    </span>
                    <span className="font-medium text-[var(--cep-text)] truncate max-w-[280px] sm:max-w-[360px]">
                      {inspectedItem.project.name}
                    </span>
                    <span
                      className="font-mono-tech text-[11px] font-medium whitespace-nowrap"
                      style={{ color: toneCssVar(inspectedItem.project.tone) }}
                    >
                      {inspectedItem.project.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-secondary)]">
                    <span>
                      {formatShortScheduleDate(inspectedItem.project.startDateIso)} →{' '}
                      {formatShortScheduleDate(inspectedItem.project.endDateIso)} (
                      {inspectedItem.project.durationDays}d)
                    </span>
                    <span>{inspectedItem.project.progressPct.toFixed(1)}% complete</span>
                    <button
                      type="button"
                      onClick={() => onNavigateModule('construction-management')}
                      className="text-[var(--cep-vector)] hover:underline cursor-pointer"
                    >
                      Open Schedule
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
