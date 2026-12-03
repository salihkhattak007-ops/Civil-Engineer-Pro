import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, BarChart3, TrendingUp } from 'lucide-react';
import { CommandButton } from '../../components/ui/TechnicalPrimitives';
import {
  computeDashboardAnalytics,
  type AnalyticsScope,
  type BurnCurvePoint,
  type MilestoneChartPoint,
  type ProjectBurnPoint,
} from '../../services/dashboardAnalytics';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import type { WorkspaceSnapshot } from '../../services/workspaceService';
import type { ModuleId, ProjectRecord, TaskRecord } from '../../types/domain';

interface ProjectAnalyticsVisualizationProps {
  snapshot: WorkspaceSnapshot;
  activeProject: ProjectRecord | null;
  onNavigateModule: (moduleId: ModuleId) => void;
}

type BurnViewMode = 'curve' | 'by_project';

function formatAxisCurrency(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(0)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(0)}K`;
  return String(Math.round(value));
}

function milestoneBarColor(status: TaskRecord['status']): string {
  if (status === 'Completed') return 'var(--cep-ok)';
  if (status === 'Delayed') return 'var(--cep-err)';
  if (status === 'Review') return 'var(--cep-warn)';
  if (status === 'In Progress') return 'var(--cep-vector)';
  return 'var(--cep-text-unit)';
}

interface BurnTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: BurnCurvePoint }>;
  currency: string;
}

function BurnCurveTooltip({ active, payload, currency }: BurnTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] px-3 py-2 text-[11.5px] max-w-[260px]"
      style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
    >
      <p className="font-mono-tech text-[10.5px] text-[var(--cep-vector)]">{pt.label}</p>
      <p className="font-medium text-[var(--cep-text)] mt-0.5 leading-snug">
        {pt.milestoneTitle}
      </p>
      <div className="mt-2 space-y-1 border-t border-[var(--cep-border-subtle)] pt-1.5 font-mono-tech tabular-nums text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-text-muted)]">Planned (PV)</span>
          <span className="text-[var(--cep-text-secondary)]">
            {formatCompactCurrency(pt.cumulativePlanned, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-ok)]">Earned (EV)</span>
          <span className="text-[var(--cep-ok)] font-medium">
            {formatCompactCurrency(pt.cumulativeEarned, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-warn)]">Actual Burn (AC)</span>
          <span className="text-[var(--cep-warn)] font-medium">
            {formatCompactCurrency(pt.cumulativeActual, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-[var(--cep-border-subtle)] pt-1">
          <span className="text-[var(--cep-text-muted)]">Budget Burned</span>
          <span className="text-[var(--cep-text)] font-semibold">{pt.burnPctOfBudget}%</span>
        </div>
      </div>
    </div>
  );
}

interface ProjectBurnTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ProjectBurnPoint }>;
  currency: string;
}

function ProjectBurnTooltip({ active, payload, currency }: ProjectBurnTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] px-3 py-2 text-[11.5px] max-w-[270px]"
      style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
    >
      <p className="font-mono-tech text-[10.5px] text-[var(--cep-vector)]">
        {pt.code} · {pt.status}
      </p>
      <p className="font-medium text-[var(--cep-text)] mt-0.5 leading-snug">{pt.name}</p>
      <div className="mt-2 space-y-1 border-t border-[var(--cep-border-subtle)] pt-1.5 font-mono-tech tabular-nums text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-text-muted)]">Approved Budget</span>
          <span className="text-[var(--cep-text-secondary)]">
            {formatCompactCurrency(pt.budget, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-ok)]">Earned Value</span>
          <span className="text-[var(--cep-ok)]">
            {formatCompactCurrency(pt.earnedValue, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-warn)]">Actual Spend</span>
          <span className="text-[var(--cep-warn)] font-medium">
            {formatCompactCurrency(pt.actualSpend, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-[var(--cep-border-subtle)] pt-1">
          <span className="text-[var(--cep-text-muted)]">Burn Rate / Progress</span>
          <span className="text-[var(--cep-text)] font-semibold">
            {pt.burnRatePct}% / {pt.progressPct}%
          </span>
        </div>
      </div>
    </div>
  );
}

interface MilestoneTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: MilestoneChartPoint }>;
  currency: string;
}

function MilestoneTooltip({ active, payload, currency }: MilestoneTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] px-3 py-2 text-[11.5px] max-w-[280px]"
      style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
    >
      <p className="font-mono-tech text-[10.5px] text-[var(--cep-vector)]">
        {pt.projectCode} · Due {pt.dueDate}
      </p>
      <p className="font-medium text-[var(--cep-text)] mt-0.5 leading-snug">{pt.fullTitle}</p>
      <p className="text-[11px] text-[var(--cep-text-muted)] mt-0.5">
        {pt.discipline} · {pt.status} · {pt.priority}
      </p>
      <div className="mt-2 space-y-1 border-t border-[var(--cep-border-subtle)] pt-1.5 font-mono-tech tabular-nums text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-text-muted)]">Completion</span>
          <span className="text-[var(--cep-text)] font-semibold">{pt.progressPct}%</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-text-muted)]">Planned Value</span>
          <span className="text-[var(--cep-text-secondary)]">
            {formatCompactCurrency(pt.plannedValue, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--cep-warn)]">Actual Cost</span>
          <span className="text-[var(--cep-warn)]">
            {formatCompactCurrency(pt.actualCost, currency)} ({pt.costUtilizationPct}%)
          </span>
        </div>
      </div>
    </div>
  );
}

export function ProjectAnalyticsVisualization({
  snapshot,
  activeProject,
  onNavigateModule,
}: ProjectAnalyticsVisualizationProps) {
  const [scope, setScope] = useState<AnalyticsScope>(
    activeProject ? 'active_project' : 'all_projects'
  );
  const [burnView, setBurnView] = useState<BurnViewMode>('curve');

  const analytics = useMemo(
    () =>
      computeDashboardAnalytics({
        scope,
        activeProjectId: activeProject?.id ?? null,
        projects: snapshot.projects,
        tasks: snapshot.tasks,
        currency: snapshot.settings.currency,
      }),
    [scope, activeProject?.id, snapshot.projects, snapshot.tasks, snapshot.settings.currency]
  );

  const cpiTone =
    analytics.cpi === null
      ? 'text-[var(--cep-text-muted)]'
      : analytics.cpi >= 1
      ? 'text-[var(--cep-ok)]'
      : analytics.cpi >= 0.9
      ? 'text-[var(--cep-warn)]'
      : 'text-[var(--cep-err)]';

  const burnTone =
    analytics.burnRatePct > 90
      ? 'text-[var(--cep-err)]'
      : analytics.burnRatePct > 70
      ? 'text-[var(--cep-warn)]'
      : 'text-[var(--cep-vector)]';

  return (
    <section
      aria-label="Project Milestones and Budget Burn Analytics"
      data-testid="dashboard-analytics-viz"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-3 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <TrendingUp className="h-4 w-4 text-[var(--cep-vector)] shrink-0" aria-hidden="true" />
          <h2 className="font-display text-[13.5px] font-semibold text-[var(--cep-text)] whitespace-nowrap shrink-0">
            Milestones &amp; Budget Burn Rates
          </h2>
          <span className="hidden lg:inline text-[var(--cep-text-muted)] text-[11px] shrink-0" aria-hidden="true">
            ·
          </span>
          <span
            className="hidden lg:inline text-[11.5px] text-[var(--cep-text-muted)] truncate min-w-0"
            title={analytics.scopeLabel}
          >
            {analytics.scopeLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Scope Segmented Switch */}
          <div
            role="group"
            aria-label="Analytics scope"
            className="inline-flex items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] p-0.5"
          >
            <button
              type="button"
              disabled={!activeProject}
              aria-pressed={analytics.scope === 'active_project'}
              onClick={() => setScope('active_project')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-[3px] whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                analytics.scope === 'active_project'
                  ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)]'
              }`}
            >
              Active Project
            </button>
            <button
              type="button"
              aria-pressed={analytics.scope === 'all_projects'}
              onClick={() => setScope('all_projects')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-[3px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                analytics.scope === 'all_projects'
                  ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)]'
              }`}
            >
              All Projects
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigateModule('construction-management')}
            className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--cep-vector)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Schedule</span>
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {analytics.projectBurns.length === 0 ? (
        <div className="px-4 py-10 text-center space-y-2">
          <p className="text-[13px] font-medium text-[var(--cep-text)]">
            No project budget or milestone data available
          </p>
          <p className="text-[12px] text-[var(--cep-text-muted)] max-w-md mx-auto">
            Add engineering projects and schedule milestones to visualize cumulative budget burn
            rates, Earned Value (PV/EV/AC), and milestone progress.
          </p>
          <div className="pt-1">
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={() => onNavigateModule('construction-management')}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Open Schedule &amp; EVM
            </CommandButton>
          </div>
        </div>
      ) : (
        <>
          {/* Flat Hairline-Divided Quantitative Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[var(--cep-border-subtle)] border-b border-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)]">
            <div className="px-3.5 py-2.5">
              <p className="label-caps text-[var(--cep-text-muted)]">Budget Burn Rate</p>
              <p
                className={`font-display text-[18px] font-semibold tabular-nums mt-0.5 ${burnTone}`}
              >
                {analytics.burnRatePct.toFixed(1)}%
              </p>
              <p className="font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-muted)] truncate">
                {formatCompactCurrency(analytics.totalActualSpend, analytics.currency)} of{' '}
                {formatCompactCurrency(analytics.totalBudget, analytics.currency)}
              </p>
            </div>

            <div className="px-3.5 py-2.5">
              <p className="label-caps text-[var(--cep-text-muted)]">Earned vs Actual (CPI)</p>
              <p className={`font-display text-[18px] font-semibold tabular-nums mt-0.5 ${cpiTone}`}>
                {analytics.cpi !== null ? analytics.cpi.toFixed(2) : 'N/A'}
              </p>
              <p className="font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-muted)] truncate">
                {analytics.costVariance >= 0 ? 'Under' : 'Over'} by{' '}
                {formatCompactCurrency(Math.abs(analytics.costVariance), analytics.currency)}
              </p>
            </div>

            <div className="px-3.5 py-2.5">
              <p className="label-caps text-[var(--cep-text-muted)]">Schedule Index (SPI)</p>
              <p className="font-display text-[18px] font-semibold tabular-nums text-[var(--cep-text)] mt-0.5">
                {analytics.spi !== null ? analytics.spi.toFixed(2) : 'N/A'}
              </p>
              <p className="font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-muted)] truncate">
                EV {formatCompactCurrency(analytics.totalEarnedValue, analytics.currency)} / PV{' '}
                {formatCompactCurrency(analytics.totalPlannedValue, analytics.currency)}
              </p>
            </div>

            <div className="px-3.5 py-2.5">
              <p className="label-caps text-[var(--cep-text-muted)]">Milestones Progress</p>
              <p className="font-display text-[18px] font-semibold tabular-nums text-[var(--cep-text)] mt-0.5">
                {analytics.milestoneStats.avgCompletionPct.toFixed(1)}%
              </p>
              <p className="text-[11px] text-[var(--cep-text-muted)] truncate">
                {analytics.milestoneStats.completed} done · {analytics.milestoneStats.inProgress}{' '}
                active · {analytics.milestoneStats.pending + analytics.milestoneStats.review} open
              </p>
            </div>
          </div>

          {/* 2-Column Side-by-Side Recharts Viewports */}
          <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[var(--cep-border-subtle)]">
            {/* Left Panel (7 cols): Budget Burn Rate S-Curve / Project Burn Comparison */}
            <div className="xl:col-span-7 p-4 flex flex-col gap-3 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="text-[13px] font-semibold text-[var(--cep-text)] truncate">
                    {burnView === 'curve'
                      ? 'Cumulative Budget Burn (S-Curve)'
                      : 'Project Budget vs. Actual Spend'}
                  </h3>
                  <p className="text-[11.5px] text-[var(--cep-text-muted)] truncate">
                    {burnView === 'curve'
                      ? `Planned (PV), Earned (EV), and Actual Spend (AC) · ${analytics.currency}`
                      : `Approved budget cap vs. earned value and burn · ${analytics.currency}`}
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Budget burn chart view"
                  className="inline-flex items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] p-0.5 shrink-0"
                >
                  <button
                    type="button"
                    aria-pressed={burnView === 'curve'}
                    onClick={() => setBurnView('curve')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap cursor-pointer transition-colors ${
                      burnView === 'curve'
                        ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                        : 'text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)]'
                    }`}
                  >
                    Burn S-Curve
                  </button>
                  <button
                    type="button"
                    aria-pressed={burnView === 'by_project'}
                    onClick={() => setBurnView('by_project')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap cursor-pointer transition-colors ${
                      burnView === 'by_project'
                        ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                        : 'text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)]'
                    }`}
                  >
                    By Project
                  </button>
                </div>
              </div>

              <div className="h-[250px] w-full min-w-0" data-testid="budget-burn-chart">
                <ResponsiveContainer width="100%" height="100%">
                  {burnView === 'curve' ? (
                    <ComposedChart
                      data={analytics.burnCurve}
                      margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                    >
                      <defs>
                        <linearGradient id="cepPlannedGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--cep-vector)" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="var(--cep-vector)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="var(--cep-border-subtle)"
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: 'var(--cep-text-muted)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--cep-border)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatAxisCurrency}
                        tick={{ fill: 'var(--cep-text-muted)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={50}
                      />
                      <Tooltip
                        content={<BurnCurveTooltip currency={analytics.currency} />}
                        cursor={{ stroke: 'var(--cep-border)', strokeDasharray: '3 3' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="cumulativePlanned"
                        name="Planned (PV)"
                        stroke="var(--cep-vector)"
                        strokeWidth={2}
                        fill="url(#cepPlannedGrad)"
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="cumulativeEarned"
                        name="Earned (EV)"
                        stroke="var(--cep-ok)"
                        strokeWidth={2}
                        dot={{ r: 3, fill: 'var(--cep-ok)', strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="cumulativeActual"
                        name="Actual Burn (AC)"
                        stroke="var(--cep-warn)"
                        strokeWidth={2.25}
                        strokeDasharray="5 3"
                        dot={{ r: 3.5, fill: 'var(--cep-warn)', strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  ) : (
                    <BarChart
                      data={analytics.projectBurns}
                      margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                      barGap={4}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="var(--cep-border-subtle)"
                      />
                      <XAxis
                        dataKey="shortName"
                        tick={{ fill: 'var(--cep-text-muted)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--cep-border)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatAxisCurrency}
                        tick={{ fill: 'var(--cep-text-muted)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={50}
                      />
                      <Tooltip
                        content={<ProjectBurnTooltip currency={analytics.currency} />}
                        cursor={{ fill: 'var(--cep-surface-elevated)', opacity: 0.45 }}
                      />
                      <Bar
                        dataKey="budget"
                        name="Approved Budget"
                        fill="var(--cep-vector)"
                        fillOpacity={0.38}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={32}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="earnedValue"
                        name="Earned Value"
                        fill="var(--cep-ok)"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={32}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="actualSpend"
                        name="Actual Burn"
                        fill="var(--cep-warn)"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={32}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>

              {/* Clean Flat Chart Legend */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--cep-text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-3 rounded-[2px]"
                    style={{
                      backgroundColor: 'var(--cep-vector)',
                      opacity: burnView === 'by_project' ? 0.45 : 1,
                    }}
                    aria-hidden="true"
                  />
                  {burnView === 'curve' ? 'Planned Value (PV)' : 'Approved Budget'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-3 rounded-[2px]"
                    style={{ backgroundColor: 'var(--cep-ok)' }}
                    aria-hidden="true"
                  />
                  Earned Value (EV)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-3 rounded-[2px]"
                    style={{ backgroundColor: 'var(--cep-warn)' }}
                    aria-hidden="true"
                  />
                  Actual Burn (AC)
                </span>
              </div>
            </div>

            {/* Right Panel (5 cols): Project Milestones Completion Chart */}
            <div className="xl:col-span-5 p-4 flex flex-col gap-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-[var(--cep-text)]">
                    Project Milestones Progress
                  </h3>
                  <p className="text-[11.5px] text-[var(--cep-text-muted)]">
                    Scheduled deliverables completion (%) ordered by due date
                  </p>
                </div>
                <span className="font-mono-tech text-[11px] text-[var(--cep-text-unit)] shrink-0">
                  {analytics.milestones.length} item{analytics.milestones.length === 1 ? '' : 's'}
                </span>
              </div>

              {analytics.milestones.length === 0 ? (
                <div className="h-[250px] flex flex-col items-center justify-center text-center border border-dashed border-[var(--cep-border)] rounded-[5px] px-4">
                  <p className="text-[12.5px] font-medium text-[var(--cep-text)]">
                    No milestones logged for this project
                  </p>
                  <p className="text-[11.5px] text-[var(--cep-text-muted)] mt-1">
                    Add schedule deliverables in Construction Management to track progress here.
                  </p>
                </div>
              ) : (
                <div className="h-[250px] w-full min-w-0" data-testid="milestones-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.milestones}
                      layout="vertical"
                      margin={{ top: 4, right: 18, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        horizontal={false}
                        stroke="var(--cep-border-subtle)"
                      />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fill: 'var(--cep-text-muted)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--cep-border)' }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="label"
                        width={142}
                        tick={{ fill: 'var(--cep-text-secondary)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        content={<MilestoneTooltip currency={analytics.currency} />}
                        cursor={{ fill: 'var(--cep-surface-elevated)', opacity: 0.45 }}
                      />
                      <Bar
                        dataKey="progressPct"
                        name="Completion %"
                        radius={[0, 3, 3, 0]}
                        barSize={18}
                        isAnimationActive={false}
                      >
                        {analytics.milestones.map((m) => (
                          <Cell key={m.taskId} fill={milestoneBarColor(m.status)} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* Status Legend */}
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-[var(--cep-text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: 'var(--cep-ok)' }}
                    aria-hidden="true"
                  />
                  Completed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: 'var(--cep-vector)' }}
                    aria-hidden="true"
                  />
                  In Progress
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: 'var(--cep-warn)' }}
                    aria-hidden="true"
                  />
                  Review
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: 'var(--cep-text-unit)' }}
                    aria-hidden="true"
                  />
                  Pending
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: 'var(--cep-err)' }}
                    aria-hidden="true"
                  />
                  Delayed
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
