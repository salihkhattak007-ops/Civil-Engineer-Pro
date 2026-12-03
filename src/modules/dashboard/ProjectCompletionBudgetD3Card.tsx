import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { ArrowUpRight, BarChart3, RotateCcw } from 'lucide-react';
import {
  buildCompletionTickValues,
  computeD3PortfolioSummary,
  type BudgetHealthStatus,
  type BudgetHealthTone,
  type D3BudgetDonutSlice,
  type D3PortfolioFilter,
  type D3PortfolioSort,
  type D3ProjectSummaryDatum,
} from '../../services/d3PortfolioSummary';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import type { WorkspaceSnapshot } from '../../services/workspaceService';
import type { ModuleId, ProjectRecord } from '../../types/domain';

interface ProjectCompletionBudgetD3CardProps {
  snapshot: WorkspaceSnapshot;
  activeProject: ProjectRecord | null;
  onSelectProject: (projectId: string) => void;
  onNavigateModule: (moduleId: ModuleId) => void;
}

const FILTER_OPTIONS: Array<{ id: D3PortfolioFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'at_risk', label: 'At Risk' },
  { id: 'completed', label: 'Completed' },
];

function toneToCssVar(tone: BudgetHealthTone | D3BudgetDonutSlice['tone']): string {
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

function truncateText(value: string, maxLen: number): string {
  const clean = value.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export function ProjectCompletionBudgetD3Card({
  snapshot,
  activeProject,
  onSelectProject,
  onNavigateModule,
}: ProjectCompletionBudgetD3CardProps) {
  const [filter, setFilter] = useState<D3PortfolioFilter>('all');
  const [sortBy, setSortBy] = useState<D3PortfolioSort>('completion');
  const [hoveredProjectId, setHoveredProjectId] = useState<string | null>(null);
  const [hoveredSliceKey, setHoveredSliceKey] = useState<D3BudgetDonutSlice['key'] | null>(null);

  const barContainerRef = useRef<HTMLDivElement | null>(null);
  const barSvgRef = useRef<SVGSVGElement | null>(null);
  const donutSvgRef = useRef<SVGSVGElement | null>(null);
  const [barContainerWidth, setBarContainerWidth] = useState<number>(560);

  const onSelectProjectRef = useRef(onSelectProject);
  useEffect(() => {
    onSelectProjectRef.current = onSelectProject;
  }, [onSelectProject]);

  const summary = useMemo(
    () =>
      computeD3PortfolioSummary({
        projects: snapshot.projects,
        tasks: snapshot.tasks,
        activeProjectId: activeProject?.id ?? null,
        currency: snapshot.settings.currency,
        filter,
        sortBy,
      }),
    [snapshot.projects, snapshot.tasks, activeProject?.id, snapshot.settings.currency, filter, sortBy]
  );

  // Measure responsive container width for the D3 completion bar chart
  useEffect(() => {
    const node = barContainerRef.current;
    if (!node) return;

    const updateWidth = () => {
      const measured = Math.floor(node.getBoundingClientRect().width);
      if (measured > 0) {
        setBarContainerWidth(Math.max(280, measured));
      }
    };

    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, [summary.filteredCount]);

  // Render D3 Project Completion & Budget Burn Horizontal Chart
  useEffect(() => {
    const svgEl = barSvgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const data = summary.projects;
    if (data.length === 0) return;

    const isCompact = barContainerWidth < 430;
    const margin = {
      top: 10,
      right: isCompact ? 68 : 88,
      bottom: 26,
      left: isCompact ? 112 : 168,
    };
    const rowHeight = 46;
    const innerWidth = Math.max(96, barContainerWidth - margin.left - margin.right);
    const innerHeight = Math.max(rowHeight, data.length * rowHeight);
    const totalHeight = margin.top + innerHeight + margin.bottom;

    svg
      .attr('width', barContainerWidth)
      .attr('height', totalHeight)
      .attr('viewBox', `0 0 ${barContainerWidth} ${totalHeight}`);

    const x = d3.scaleLinear().domain([0, 100]).range([0, innerWidth]);
    const y = d3
      .scaleBand<string>()
      .domain(data.map((d) => d.projectId))
      .range([0, innerHeight])
      .paddingInner(0.16)
      .paddingOuter(0.08);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const ticks = buildCompletionTickValues();

    // Vertical gridlines
    g.append('g')
      .attr('class', 'd3-gridlines')
      .selectAll('line')
      .data(ticks)
      .join('line')
      .attr('x1', (d) => x(d))
      .attr('x2', (d) => x(d))
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', (d) => (d === 100 ? 'var(--cep-border)' : 'var(--cep-border-subtle)'))
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', (d) => (d === 100 ? '3,3' : '2,3'));

    // Bottom percentage axis
    const xAxis = d3
      .axisBottom(x)
      .tickValues(ticks)
      .tickSize(4)
      .tickFormat((v) => `${Number(v)}%`);

    const axisG = g
      .append('g')
      .attr('class', 'd3-x-axis')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis);

    axisG.select('.domain').attr('stroke', 'var(--cep-border)');
    axisG.selectAll('.tick line').attr('stroke', 'var(--cep-border)');
    axisG
      .selectAll('.tick text')
      .attr('fill', 'var(--cep-text-muted)')
      .style('font-family', "'JetBrains Mono', ui-monospace, monospace")
      .style('font-size', '10px');

    // Project row groups
    const rows = g
      .selectAll<SVGGElement, D3ProjectSummaryDatum>('g.d3-project-row')
      .data(data, (d) => d.projectId)
      .join('g')
      .attr('class', 'd3-project-row')
      .attr('transform', (d) => `translate(0,${y(d.projectId) ?? 0})`)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr(
        'aria-label',
        (d) =>
          `${d.code} ${d.name}: ${d.completionPct.toFixed(1)}% complete, ${d.burnRatePct.toFixed(1)}% budget burned, ${d.budgetStatus}`
      )
      .style('cursor', 'pointer')
      .on('mouseenter', (_event, d) => {
        setHoveredProjectId(d.projectId);
      })
      .on('mouseleave', () => {
        setHoveredProjectId(null);
      })
      .on('focus', (_event, d) => {
        setHoveredProjectId(d.projectId);
      })
      .on('blur', () => {
        setHoveredProjectId(null);
      })
      .on('click', (_event, d) => {
        onSelectProjectRef.current(d.projectId);
      })
      .on('keydown', (event: KeyboardEvent, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelectProjectRef.current(d.projectId);
        }
      });

    const bandH = y.bandwidth();
    const completionBarY = Math.max(4, Math.floor((bandH - 20) / 2));
    const completionBarH = 11;
    const burnBarY = completionBarY + completionBarH + 4;
    const burnBarH = 4;

    // Interactive full-row highlight backdrop
    rows
      .append('rect')
      .attr('x', -margin.left + 2)
      .attr('y', -2)
      .attr('width', barContainerWidth - 4)
      .attr('height', bandH + 4)
      .attr('rx', 4)
      .attr('fill', (d) => {
        if (hoveredProjectId === d.projectId) return 'var(--cep-surface-elevated)';
        if (d.isActive) return 'var(--cep-vector-bg)';
        return 'transparent';
      })
      .attr('stroke', (d) => (d.isActive ? 'var(--cep-vector-border)' : 'transparent'))
      .attr('stroke-width', 1);

    // Status indicator square on left
    rows
      .append('rect')
      .attr('x', -margin.left + 8)
      .attr('y', completionBarY + 2)
      .attr('width', 6)
      .attr('height', 6)
      .attr('rx', 1)
      .attr('fill', (d) => toneToCssVar(d.budgetTone));

    // Project code label
    rows
      .append('text')
      .attr('x', -margin.left + 20)
      .attr('y', completionBarY + 9)
      .attr('fill', (d) => (d.isActive ? 'var(--cep-vector)' : 'var(--cep-text)'))
      .style('font-family', "'JetBrains Mono', ui-monospace, monospace")
      .style('font-size', '11px')
      .style('font-weight', '600')
      .text((d) => d.code);

    // Project name sub-label
    rows
      .append('text')
      .attr('x', -margin.left + 20)
      .attr('y', completionBarY + 22)
      .attr('fill', 'var(--cep-text-muted)')
      .style('font-family', "'DM Sans', system-ui, sans-serif")
      .style('font-size', '10.5px')
      .text((d) => truncateText(d.name, isCompact ? 13 : 22));

    // Track background for completion bar
    rows
      .append('rect')
      .attr('x', 0)
      .attr('y', completionBarY)
      .attr('width', innerWidth)
      .attr('height', completionBarH)
      .attr('rx', 2)
      .attr('fill', 'var(--cep-surface-elevated)');

    // Primary completion percentage bar
    rows
      .append('rect')
      .attr('class', 'd3-completion-bar')
      .attr('x', 0)
      .attr('y', completionBarY)
      .attr('width', (d) => Math.max(d.completionPct > 0 ? 3 : 0, x(d.completionPct)))
      .attr('height', completionBarH)
      .attr('rx', 2)
      .attr('fill', (d) => toneToCssVar(d.budgetTone));

    // Track background for budget burn sub-bar
    rows
      .append('rect')
      .attr('x', 0)
      .attr('y', burnBarY)
      .attr('width', innerWidth)
      .attr('height', burnBarH)
      .attr('rx', 1.5)
      .attr('fill', 'var(--cep-border-subtle)');

    // Secondary budget burn rate bar
    rows
      .append('rect')
      .attr('class', 'd3-burn-bar')
      .attr('x', 0)
      .attr('y', burnBarY)
      .attr('width', (d) => Math.max(d.burnBarPct > 0 ? 2 : 0, x(d.burnBarPct)))
      .attr('height', burnBarH)
      .attr('rx', 1.5)
      .attr('fill', (d) =>
        d.burnRatePct > 100
          ? 'var(--cep-err)'
          : d.burnRatePct >= 90
          ? 'var(--cep-warn)'
          : 'var(--cep-text-secondary)'
      )
      .attr('opacity', 0.85);

    // Over-budget cap marker dot when burn > 100%
    rows
      .filter((d) => d.burnRatePct > 100)
      .append('circle')
      .attr('cx', innerWidth)
      .attr('cy', burnBarY + burnBarH / 2)
      .attr('r', 3)
      .attr('fill', 'var(--cep-err)');

    // Right-hand completion % readout
    rows
      .append('text')
      .attr('x', innerWidth + margin.right - 6)
      .attr('y', completionBarY + 9)
      .attr('text-anchor', 'end')
      .attr('fill', 'var(--cep-text)')
      .style('font-family', "'JetBrains Mono', ui-monospace, monospace")
      .style('font-size', '11.5px')
      .style('font-weight', '600')
      .text((d) => `${d.completionPct.toFixed(0)}%`);

    // Right-hand burn % readout
    rows
      .append('text')
      .attr('x', innerWidth + margin.right - 6)
      .attr('y', completionBarY + 22)
      .attr('text-anchor', 'end')
      .attr('fill', (d) =>
        d.burnRatePct > 100
          ? 'var(--cep-err)'
          : d.burnRatePct >= 90
          ? 'var(--cep-warn)'
          : 'var(--cep-text-muted)'
      )
      .style('font-family', "'JetBrains Mono', ui-monospace, monospace")
      .style('font-size', '10px')
      .text((d) => `${d.burnRatePct.toFixed(0)}% burn`);
  }, [summary.projects, barContainerWidth, hoveredProjectId]);

  // Render D3 Portfolio Budget Status Donut Chart
  useEffect(() => {
    const svgEl = donutSvgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const size = 168;
    const radius = size / 2;
    const innerRadius = radius - 23;
    const outerRadius = radius - 7;

    svg.attr('width', size).attr('height', size).attr('viewBox', `0 0 ${size} ${size}`);

    const g = svg.append('g').attr('transform', `translate(${radius},${radius})`);

    // Subtle track ring
    g.append('circle')
      .attr('r', (innerRadius + outerRadius) / 2)
      .attr('fill', 'none')
      .attr('stroke', 'var(--cep-surface-elevated)')
      .attr('stroke-width', outerRadius - innerRadius);

    if (summary.donutSlices.length > 0) {
      const pie = d3
        .pie<D3BudgetDonutSlice>()
        .value((d) => d.amount)
        .sort(null)
        .padAngle(0.025);

      const arc = d3
        .arc<d3.PieArcDatum<D3BudgetDonutSlice>>()
        .innerRadius(innerRadius)
        .outerRadius(outerRadius)
        .cornerRadius(2.5);

      const activeArc = d3
        .arc<d3.PieArcDatum<D3BudgetDonutSlice>>()
        .innerRadius(innerRadius - 1)
        .outerRadius(outerRadius + 4)
        .cornerRadius(3);

      const arcs = pie(summary.donutSlices);

      g.selectAll<SVGPathElement, d3.PieArcDatum<D3BudgetDonutSlice>>('path.d3-budget-arc')
        .data(arcs, (d) => d.data.key)
        .join('path')
        .attr('class', 'd3-budget-arc')
        .attr('d', (d) => (hoveredSliceKey === d.data.key ? activeArc(d) : arc(d)) ?? '')
        .attr('fill', (d) => toneToCssVar(d.data.tone))
        .attr('opacity', (d) =>
          hoveredSliceKey && hoveredSliceKey !== d.data.key ? 0.55 : 0.95
        )
        .style('cursor', 'pointer')
        .on('mouseenter', (_event, d) => setHoveredSliceKey(d.data.key))
        .on('mouseleave', () => setHoveredSliceKey(null));
    }

    // Center readout: Portfolio Burn Rate % & Total Budget
    const activeSlice = hoveredSliceKey
      ? summary.donutSlices.find((s) => s.key === hoveredSliceKey) ?? null
      : null;

    g.append('text')
      .attr('y', -6)
      .attr('text-anchor', 'middle')
      .attr('fill', activeSlice ? toneToCssVar(activeSlice.tone) : 'var(--cep-text)')
      .style('font-family', "'JetBrains Mono', ui-monospace, monospace")
      .style('font-size', '20px')
      .style('font-weight', '700')
      .text(
        activeSlice
          ? `${activeSlice.pct.toFixed(1)}%`
          : `${summary.portfolioBurnRatePct.toFixed(1)}%`
      );

    g.append('text')
      .attr('y', 10)
      .attr('text-anchor', 'middle')
      .attr('fill', 'var(--cep-text-muted)')
      .style('font-family', "'DM Sans', system-ui, sans-serif")
      .style('font-size', '9px')
      .style('font-weight', '600')
      .style('letter-spacing', '0.06em')
      .text(activeSlice ? activeSlice.label.toUpperCase() : 'BUDGET BURNED');

    g.append('text')
      .attr('y', 25)
      .attr('text-anchor', 'middle')
      .attr('fill', 'var(--cep-text-secondary)')
      .style('font-family', "'JetBrains Mono', ui-monospace, monospace")
      .style('font-size', '10px')
      .text(
        activeSlice
          ? formatCompactCurrency(activeSlice.amount, summary.currency)
          : formatCompactCurrency(summary.totalBudget, summary.currency)
      );
  }, [summary.donutSlices, summary.portfolioBurnRatePct, summary.totalBudget, summary.currency, hoveredSliceKey]);

  const inspectedProject: D3ProjectSummaryDatum | null =
    (hoveredProjectId
      ? summary.projects.find((p) => p.projectId === hoveredProjectId)
      : null) ??
    summary.projects.find((p) => p.isActive) ??
    summary.projects[0] ??
    null;

  const statusOrder: BudgetHealthStatus[] = ['Under Budget', 'On Track', 'At Risk', 'Over Budget'];

  return (
    <section
      data-testid="d3-portfolio-summary-card"
      aria-label="Project Completion and Budget Status D3 Summary"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="h-4 w-4 text-[var(--cep-vector)] shrink-0" />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="font-display text-[13px] font-bold tracking-[-0.01em] text-[var(--cep-text)] whitespace-nowrap">
              Project Completion &amp; Budget Status
            </h2>
            <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)] whitespace-nowrap">
              D3 · {summary.filteredCount}/{summary.totalPortfolioCount}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Segmented Filter */}
          <div
            role="group"
            aria-label="Filter projects in D3 summary"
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

          {/* Sort Select */}
          <select
            aria-label="Sort D3 projects by"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as D3PortfolioSort)}
            className="h-6 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-1.5 text-[11px] font-medium text-[var(--cep-text-secondary)] cursor-pointer"
          >
            <option value="completion">Sort: Completion</option>
            <option value="burn">Sort: Burn %</option>
            <option value="budget">Sort: Budget</option>
          </select>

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

      {/* Flat Hairline KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)]">
        <div className="px-3.5 py-2.5 border-b lg:border-b-0 border-r border-[var(--cep-border-subtle)] min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Avg Completion</div>
          <div className="mt-1 flex flex-col gap-0.5 min-w-0">
            <span className="font-mono-tech text-[16px] sm:text-[17px] leading-tight font-bold tabular-nums text-[var(--cep-text)] whitespace-nowrap">
              {summary.avgCompletionPct.toFixed(1)}%
            </span>
            <span className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)] whitespace-nowrap">
              Weighted {summary.weightedCompletionPct.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="px-3.5 py-2.5 border-b lg:border-b-0 lg:border-r border-[var(--cep-border-subtle)] min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Approved Budget</div>
          <div className="mt-1 flex flex-col gap-0.5 min-w-0">
            <span className="font-mono-tech text-[16px] sm:text-[17px] leading-tight font-bold tabular-nums text-[var(--cep-text)] whitespace-nowrap">
              {formatCompactCurrency(summary.totalBudget, summary.currency)}
            </span>
            <span className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)] whitespace-nowrap">
              {summary.filteredCount} {summary.filteredCount === 1 ? 'project' : 'projects'} in scope
            </span>
          </div>
        </div>

        <div className="px-3.5 py-2.5 border-r border-[var(--cep-border-subtle)] min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Actual Spend</div>
          <div className="mt-1 flex flex-col gap-0.5 min-w-0">
            <span className="font-mono-tech text-[16px] sm:text-[17px] leading-tight font-bold tabular-nums text-[var(--cep-text)] whitespace-nowrap">
              {formatCompactCurrency(summary.totalActualSpend, summary.currency)}
            </span>
            <span
              className="font-mono-tech text-[10.5px] tabular-nums font-medium whitespace-nowrap"
              style={{
                color:
                  summary.portfolioBurnRatePct > 100
                    ? 'var(--cep-err)'
                    : summary.portfolioBurnRatePct >= 90
                    ? 'var(--cep-warn)'
                    : 'var(--cep-vector)',
              }}
            >
              {summary.portfolioBurnRatePct.toFixed(1)}% burned
            </span>
          </div>
        </div>

        <div className="px-3.5 py-2.5 min-w-0">
          <div className="label-caps text-[var(--cep-text-muted)]">Budget Status</div>
          <div className="mt-1 flex flex-col gap-0.5 min-w-0">
            <span
              className="font-display text-[15px] sm:text-[16px] leading-tight font-bold whitespace-nowrap"
              style={{ color: toneToCssVar(summary.portfolioBudgetTone) }}
            >
              {summary.portfolioBudgetStatus}
            </span>
            <span className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)] whitespace-nowrap truncate">
              {summary.totalOverrun > 0
                ? `+${formatCompactCurrency(summary.totalOverrun, summary.currency)} over`
                : `${formatCompactCurrency(summary.totalRemainingBudget, summary.currency)} left`}
            </span>
          </div>
        </div>
      </div>

      {/* Main Split Content: D3 Completion Bars (Left) + D3 Budget Donut (Right) */}
      {summary.filteredCount === 0 ? (
        <div
          data-testid="d3-portfolio-empty-state"
          className="px-4 py-8 text-center space-y-2"
        >
          <p className="text-[13px] font-medium text-[var(--cep-text)]">
            {summary.totalPortfolioCount > 0
              ? 'No projects match the selected status filter.'
              : 'No engineering projects recorded yet.'}
          </p>
          <p className="text-[11.5px] text-[var(--cep-text-muted)]">
            {summary.totalPortfolioCount > 0
              ? 'Switch back to All to inspect completion percentages and budget burn across your portfolio.'
              : 'Create a project to populate D3 completion and budget visualizations.'}
          </p>
          {summary.totalPortfolioCount > 0 ? (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Show All Projects
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left 7 Cols: D3 Project Completion & Budget Burn Bar Chart */}
          <div className="lg:col-span-7 p-3.5 lg:border-r border-b lg:border-b-0 border-[var(--cep-border-subtle)] flex flex-col justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="label-caps text-[var(--cep-text-secondary)]">
                  Completion % vs. Budget Burn by Project
                </span>
                <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[var(--cep-text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-[1px] bg-[var(--cep-ok)]" />
                    Under Budget
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-[1px] bg-[var(--cep-vector)]" />
                    On Track
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-[1px] bg-[var(--cep-warn)]" />
                    At Risk
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-[1px] bg-[var(--cep-err)]" />
                    Over
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-[3px] w-3 rounded-[1px] bg-[var(--cep-text-secondary)]" />
                    Burn Bar
                  </span>
                </div>
              </div>

              <div ref={barContainerRef} className="w-full overflow-hidden">
                <svg
                  ref={barSvgRef}
                  data-testid="d3-completion-svg"
                  role="img"
                  aria-label="D3 project completion percentages and budget burn bar chart"
                  className="block w-full select-none"
                />
              </div>
            </div>

            {/* Interactive Focused/Selected Project Readout Bar */}
            {inspectedProject ? (
              <div
                data-testid="d3-project-inspector"
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cep-border-subtle)] pt-2.5 text-[11.5px]"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                  <span className="font-mono-tech font-semibold text-[var(--cep-vector)]">
                    {inspectedProject.code}
                  </span>
                  <span className="text-[var(--cep-text)] font-medium truncate max-w-[200px] sm:max-w-[260px]">
                    {inspectedProject.name}
                  </span>
                  <span
                    className="font-mono-tech text-[11px] font-medium"
                    style={{ color: toneToCssVar(inspectedProject.budgetTone) }}
                  >
                    {inspectedProject.budgetStatus}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-secondary)]">
                  <span>
                    Spend {formatCompactCurrency(inspectedProject.actualSpend, summary.currency)} /{' '}
                    {formatCompactCurrency(inspectedProject.budget, summary.currency)}
                  </span>
                  <span
                    style={{
                      color:
                        inspectedProject.variance >= 0 ? 'var(--cep-ok)' : 'var(--cep-err)',
                    }}
                  >
                    Var {inspectedProject.variance >= 0 ? '+' : '-'}
                    {formatCompactCurrency(Math.abs(inspectedProject.variance), summary.currency)}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {/* Right 5 Cols: D3 Budget Status Donut & Health Distribution */}
          <div className="lg:col-span-5 p-3.5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="label-caps text-[var(--cep-text-secondary)]">
                Portfolio Budget Allocation
              </span>
              <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-muted)]">
                {summary.currency}
              </span>
            </div>

            <div className="flex flex-col items-center gap-3">
              <div className="shrink-0">
                <svg
                  ref={donutSvgRef}
                  data-testid="d3-budget-donut-svg"
                  role="img"
                  aria-label="D3 portfolio budget status donut chart"
                  className="block select-none"
                />
              </div>

              {/* Donut Slice Breakdown Rows */}
              <div className="w-full space-y-1.5 min-w-0">
                {summary.donutSlices.map((slice) => {
                  const isHovered = hoveredSliceKey === slice.key;
                  return (
                    <button
                      key={slice.key}
                      type="button"
                      onMouseEnter={() => setHoveredSliceKey(slice.key)}
                      onMouseLeave={() => setHoveredSliceKey(null)}
                      onFocus={() => setHoveredSliceKey(slice.key)}
                      onBlur={() => setHoveredSliceKey(null)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[4px] text-left transition-colors cursor-pointer ${
                        isHovered
                          ? 'bg-[var(--cep-surface-elevated)]'
                          : 'bg-[var(--cep-surface-alt)] hover:bg-[var(--cep-surface-elevated)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-[1px] shrink-0"
                          style={{ backgroundColor: toneToCssVar(slice.tone) }}
                        />
                        <span className="text-[11.5px] font-medium text-[var(--cep-text-secondary)] truncate">
                          {slice.label}
                        </span>
                      </span>
                      <span className="font-mono-tech text-[11px] tabular-nums text-[var(--cep-text)] shrink-0 whitespace-nowrap">
                        {formatCompactCurrency(slice.amount, summary.currency)}{' '}
                        <span className="text-[var(--cep-text-muted)]">
                          ({slice.pct.toFixed(0)}%)
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Budget Health Count Matrix */}
            <div className="grid grid-cols-4 border-t border-[var(--cep-border-subtle)] pt-2.5 gap-1">
              {statusOrder.map((status) => {
                const count = summary.statusCounts[status];
                const tone: BudgetHealthTone =
                  status === 'Under Budget'
                    ? 'ok'
                    : status === 'On Track'
                    ? 'vector'
                    : status === 'At Risk'
                    ? 'warn'
                    : 'err';
                return (
                  <div key={status} className="min-w-0">
                    <div
                      className="font-mono-tech text-[15px] font-bold tabular-nums leading-tight"
                      style={{ color: count > 0 ? toneToCssVar(tone) : 'var(--cep-text-muted)' }}
                    >
                      {count}
                    </div>
                    <div className="text-[10px] leading-tight text-[var(--cep-text-muted)] truncate mt-0.5">
                      {status}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
