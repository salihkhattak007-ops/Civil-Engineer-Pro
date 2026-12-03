import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Layers,
  Plus,
  XCircle,
} from 'lucide-react';
import { CommandButton } from '../../components/ui/TechnicalPrimitives';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import {
  computeProjectStatusSummary,
  type EngineeringModuleHealth,
  type ProjectSummaryScope,
} from '../../services/projectStatusSummary';
import type { WorkspaceSnapshot } from '../../services/workspaceService';
import type { ModuleId, ProjectRecord } from '../../types/domain';

interface ProjectStatusSummaryWidgetProps {
  snapshot: WorkspaceSnapshot;
  activeProject: ProjectRecord | null;
  onNavigateModule: (moduleId: ModuleId) => void;
  canCreateProject?: boolean;
  onNewProject?: () => void;
}

const HEALTH_TEXT_CLASS: Record<EngineeringModuleHealth, string> = {
  critical: 'text-[var(--cep-err)]',
  attention: 'text-[var(--cep-warn)]',
  in_progress: 'text-[var(--cep-vector)]',
  nominal: 'text-[var(--cep-ok)]',
  idle: 'text-[var(--cep-text-muted)]',
};

function HealthStatusText({
  health,
  label,
}: {
  health: EngineeringModuleHealth;
  label: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[12px] font-medium tabular-nums whitespace-nowrap ${HEALTH_TEXT_CLASS[health]}`}
    >
      {health === 'critical' ? (
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : health === 'attention' ? (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : health === 'nominal' ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : health === 'in_progress' ? (
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{label}</span>
    </span>
  );
}

export function ProjectStatusSummaryWidget({
  snapshot,
  activeProject,
  onNavigateModule,
  canCreateProject = false,
  onNewProject,
}: ProjectStatusSummaryWidgetProps) {
  const [scope, setScope] = useState<ProjectSummaryScope>(
    activeProject ? 'active_project' : 'active_portfolio'
  );

  const effectiveScope: ProjectSummaryScope =
    scope === 'active_project' && !activeProject ? 'active_portfolio' : scope;

  const summary = useMemo(
    () =>
      computeProjectStatusSummary({
        scope: effectiveScope,
        activeProjectId: activeProject?.id ?? null,
        currency: snapshot.settings.currency,
        projects: snapshot.projects,
        boqItems: snapshot.boqItems,
        rateAnalyses: snapshot.rateAnalyses,
        mrsRates: snapshot.mrsRates,
        measurementSheets: snapshot.measurementSheets,
        calculations: snapshot.calculations,
        tasks: snapshot.tasks,
        qaqcRecords: snapshot.qaqcRecords,
        surveyPoints: snapshot.surveyPoints,
        gisLayers: snapshot.gisLayers,
        studioScenes: snapshot.studioScenes,
        cadRecords: snapshot.cadRecords,
        contractRecords: snapshot.contractRecords,
        documents: snapshot.documents,
      }),
    [effectiveScope, activeProject?.id, snapshot]
  );

  const clampedProgress = Math.max(0, Math.min(100, summary.overallProgress));

  return (
    <section
      aria-label="Project Status Summary"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      {/* Header Bar: Title + Scope Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 text-[var(--cep-vector)] shrink-0" aria-hidden="true" />
          <h2 className="font-display text-[13.5px] font-semibold text-[var(--cep-text)] whitespace-nowrap">
            Project Status Summary
          </h2>
          <span className="text-[var(--cep-text-muted)] text-[11px]" aria-hidden="true">
            ·
          </span>
          <HealthStatusText
            health={summary.overallHealth}
            label={summary.overallHealthLabel}
          />
        </div>

        <div
          role="group"
          aria-label="Summary scope selector"
          className="inline-flex items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] p-0.5 shrink-0"
        >
          <button
            type="button"
            disabled={!activeProject}
            aria-pressed={effectiveScope === 'active_project'}
            onClick={() => setScope('active_project')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-[3px] whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              effectiveScope === 'active_project'
                ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                : 'text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)]'
            }`}
          >
            Active Project
          </button>
          <button
            type="button"
            aria-pressed={effectiveScope === 'active_portfolio'}
            onClick={() => setScope('active_portfolio')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-[3px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              effectiveScope === 'active_portfolio'
                ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                : 'text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)]'
            }`}
          >
            All Active ({summary.activeProjectsCount})
          </button>
        </div>
      </div>

      {summary.includedProjects.length === 0 ? (
        <div className="px-4 py-7 flex flex-col items-center justify-center text-center gap-2">
          <p className="text-[13px] font-medium text-[var(--cep-text)]">
            No active engineering projects to aggregate
          </p>
          <p className="text-[12px] text-[var(--cep-text-muted)] max-w-md">
            Create a project or switch a project status to Active to see rolled-up BOQ, schedule,
            design calculation, QA/QC, spatial, and CAD coordination metrics here.
          </p>
          {canCreateProject && onNewProject ? (
            <div className="mt-1">
              <CommandButton variant="primary" size="sm" onClick={onNewProject}>
                <Plus className="h-3.5 w-3.5" />
                New Project
              </CommandButton>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {/* Scope Context & Progress Strip */}
          <div className="px-3 py-2 border-b border-[var(--cep-border-subtle)] flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
            <div className="flex-1 min-w-0 space-y-0.5">
              <p className="font-display text-[13.5px] font-semibold text-[var(--cep-text)] truncate" title={summary.scopeTitle}>
                {summary.scopeTitle}
              </p>
              <p className="text-[11.5px] text-[var(--cep-text-muted)] truncate" title={summary.scopeSubtitle}>
                {summary.scopeSubtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 shrink-0">
              <div className="min-w-[116px]">
                <div className="flex items-center justify-between text-[11px] mb-1 gap-2">
                  <span className="text-[var(--cep-text-muted)]">Progress</span>
                  <span className="font-mono-tech font-semibold tabular-nums text-[var(--cep-text)]">
                    {summary.overallProgress.toFixed(1)}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Overall engineering progress"
                  aria-valuenow={clampedProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 w-full rounded-[2px] bg-[var(--cep-canvas)] overflow-hidden border border-[var(--cep-border-subtle)]"
                >
                  <div
                    className="h-full bg-[var(--cep-vector)] transition-opacity duration-150"
                    style={{ width: `${clampedProgress}%` }}
                  />
                </div>
              </div>

              <div className="text-right">
                <p className="text-[11px] text-[var(--cep-text-muted)]">Contract / Certified BOQ</p>
                <p className="font-mono-tech text-[12px] font-semibold tabular-nums text-[var(--cep-text)] whitespace-nowrap">
                  {formatCompactCurrency(summary.totalContractAmount, summary.currency)}
                  <span className="text-[var(--cep-text-muted)] mx-1" aria-hidden="true">
                    /
                  </span>
                  <span
                    className={
                      summary.certifiedBoqAmount > 0
                        ? 'text-[var(--cep-ok)]'
                        : 'text-[var(--cep-warn)]'
                    }
                  >
                    {formatCompactCurrency(summary.certifiedBoqAmount, summary.currency)}
                  </span>
                </p>
              </div>

              <div className="text-right">
                <p className="text-[11px] text-[var(--cep-text-muted)]">Active Modules</p>
                <p className="font-mono-tech text-[12px] font-semibold tabular-nums text-[var(--cep-text)] whitespace-nowrap">
                  {summary.activeModulesCount}/{summary.modules.length}
                  <span className="text-[var(--cep-text-muted)] font-normal ml-1">
                    ({summary.totalEngineeringRecords})
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* High-Density Active Engineering Modules Rollup Table */}
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="h-7 bg-[var(--cep-header-row)]/60 border-b border-[var(--cep-border-subtle)]">
                  <th className="label-caps px-2.5 py-1 text-[var(--cep-text-muted)] whitespace-nowrap">
                    Engineering Module
                  </th>
                  <th className="label-caps px-2.5 py-1 text-[var(--cep-text-muted)] whitespace-nowrap">
                    Status
                  </th>
                  <th className="label-caps px-2.5 py-1 text-[var(--cep-text-muted)] whitespace-nowrap">
                    Key Output
                  </th>
                  <th className="label-caps px-2.5 py-1 text-[var(--cep-text-muted)] whitespace-nowrap">
                    Breakdown
                  </th>
                  <th className="label-caps px-2 py-1 text-right text-[var(--cep-text-muted)] whitespace-nowrap">
                    Recs
                  </th>
                  <th className="label-caps px-2.5 py-1 text-right text-[var(--cep-text-muted)] whitespace-nowrap">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cep-border-subtle)]">
                {summary.modules.map((mod, idx) => (
                  <tr
                    key={mod.id}
                    className={`h-8 transition-colors hover:bg-[var(--cep-surface-elevated)] ${
                      idx % 2 === 0 ? 'bg-[var(--cep-surface)]' : 'bg-[var(--cep-surface-alt)]'
                    }`}
                  >
                    <td className="px-2.5 py-1 whitespace-nowrap">
                      <span className="text-[12.5px] font-medium text-[var(--cep-text)]">
                        {mod.moduleName}
                      </span>
                    </td>
                    <td className="px-2.5 py-1 whitespace-nowrap">
                      <HealthStatusText health={mod.health} label={mod.statusLabel} />
                    </td>
                    <td className="px-2.5 py-1 text-[12px] font-medium tabular-nums text-[var(--cep-text)] whitespace-nowrap">
                      {mod.primaryMetric}
                    </td>
                    <td
                      className="px-2.5 py-1 text-[11.5px] text-[var(--cep-text-secondary)] max-w-[165px] 2xl:max-w-[260px] truncate"
                      title={mod.secondaryMetric}
                    >
                      {mod.secondaryMetric}
                    </td>
                    <td className="px-2 py-1 text-right font-mono-tech text-[12px] tabular-nums text-[var(--cep-text-secondary)] whitespace-nowrap">
                      {mod.recordCount}
                    </td>
                    <td className="px-2.5 py-1 text-right whitespace-nowrap">
                      <button
                        type="button"
                        aria-label={`Open ${mod.moduleName} module`}
                        onClick={() => onNavigateModule(mod.moduleId)}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-medium rounded-[3px] border border-[var(--cep-border)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Focused Attention Strip (shown only when real blockers/review items exist) */}
          {summary.actionItems.length > 0 ? (
            <div className="px-3 py-2 border-t border-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)] flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="text-[11px] font-semibold text-[var(--cep-text-secondary)] whitespace-nowrap">
                Attention Items:
              </span>
              {summary.actionItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigateModule(item.moduleId)}
                  className="inline-flex items-center gap-1.5 text-[11px] text-left hover:underline cursor-pointer"
                >
                  <span
                    className={
                      item.severity === 'critical'
                        ? 'font-semibold text-[var(--cep-err)]'
                        : 'font-semibold text-[var(--cep-warn)]'
                    }
                  >
                    {item.label}:
                  </span>
                  <span className="text-[var(--cep-text-secondary)]">{item.detail}</span>
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
