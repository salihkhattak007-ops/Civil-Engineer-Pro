import React, { useMemo, useState } from 'react';
import { Activity, BarChart3, Layers, TrendingUp } from 'lucide-react';
import type { CpmProgressSummary } from '../../engineering/construction';

interface CpmProgressSummaryPanelProps {
  summary: CpmProgressSummary;
}

type DistributionMode = 'activities' | 'buckets';

const SPARK_WIDTH = 264;
const SPARK_HEIGHT = 76;
const SPARK_PAD_X = 12;
const SPARK_PAD_TOP = 10;
const SPARK_PAD_BOTTOM = 16;

const BAR_WIDTH = 360;
const BAR_HEIGHT = 136;
const BAR_PAD_LEFT = 28;
const BAR_PAD_RIGHT = 8;
const BAR_PAD_TOP = 18;
const BAR_PAD_BOTTOM = 22;

function formatShare(count: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((count / total) * 100)}%`;
}

function truncateCode(code: string, maxLen = 7): string {
  if (code.length <= maxLen) return code;
  return `${code.slice(0, maxLen - 1)}…`;
}

export function CpmProgressSummaryPanel({ summary }: CpmProgressSummaryPanelProps) {
  const [distributionMode, setDistributionMode] = useState<DistributionMode>('activities');
  const [activeBarTaskId, setActiveBarTaskId] = useState<string | null>(null);
  const [activeSparkTaskId, setActiveSparkTaskId] = useState<string | null>(null);

  const visibleBars = useMemo(() => {
    // Keep per-activity bar labels crisp even on very large imported schedules
    if (summary.durationBars.length <= 16) return summary.durationBars;
    return summary.durationBars.slice(0, 16);
  }, [summary.durationBars]);

  const sparkGeometry = useMemo(() => {
    const pts = summary.criticalProgressSeries;
    const plotW = SPARK_WIDTH - SPARK_PAD_X * 2;
    const plotH = SPARK_HEIGHT - SPARK_PAD_TOP - SPARK_PAD_BOTTOM;
    const baseY = SPARK_PAD_TOP + plotH;

    if (pts.length === 0) {
      return {
        points: [] as Array<{
          x: number;
          y: number;
          cumY: number;
          item: CpmProgressSummary['criticalProgressSeries'][number];
        }>,
        linePath: '',
        areaPath: '',
        cumulativePath: '',
        baseY,
      };
    }

    const mapped = pts.map((item, idx) => {
      const ratio = pts.length === 1 ? 0.5 : idx / (pts.length - 1);
      const x = SPARK_PAD_X + ratio * plotW;
      const y = baseY - (item.progress / 100) * plotH;
      const cumY = baseY - (item.cumulativeProgressPct / 100) * plotH;
      return { x, y, cumY, item };
    });

    if (mapped.length === 1) {
      const only = mapped[0];
      const xStart = SPARK_PAD_X;
      const xEnd = SPARK_WIDTH - SPARK_PAD_X;
      return {
        points: mapped,
        linePath: `M ${xStart} ${only.y} L ${xEnd} ${only.y}`,
        areaPath: `M ${xStart} ${baseY} L ${xStart} ${only.y} L ${xEnd} ${only.y} L ${xEnd} ${baseY} Z`,
        cumulativePath: `M ${xStart} ${baseY} L ${xEnd} ${only.cumY}`,
        baseY,
      };
    }

    const linePath = mapped
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${mapped[mapped.length - 1].x.toFixed(1)} ${baseY.toFixed(
      1
    )} L ${mapped[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`;
    const cumulativePath = mapped
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.cumY.toFixed(1)}`)
      .join(' ');

    return { points: mapped, linePath, areaPath, cumulativePath, baseY };
  }, [summary.criticalProgressSeries]);

  const activeSparkPoint = useMemo(() => {
    if (!activeSparkTaskId) return null;
    return (
      summary.criticalProgressSeries.find((p) => p.taskId === activeSparkTaskId) ?? null
    );
  }, [activeSparkTaskId, summary.criticalProgressSeries]);

  const activeBarItem = useMemo(() => {
    if (!activeBarTaskId) return null;
    return summary.durationBars.find((b) => b.taskId === activeBarTaskId) ?? null;
  }, [activeBarTaskId, summary.durationBars]);

  const maxBarDuration = useMemo(() => {
    return Math.max(1, ...visibleBars.map((b) => b.durationDays));
  }, [visibleBars]);

  const maxBucketCount = useMemo(() => {
    return Math.max(1, ...summary.durationBuckets.map((b) => b.totalCount));
  }, [summary.durationBuckets]);

  if (summary.totalActivities === 0) {
    return (
      <section
        aria-label="CPM Progress Summary"
        data-testid="cpm-progress-summary"
        className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)]">
          <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            Critical Path Progress &amp; Duration Summary
          </span>
          <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)] tabular-nums">
            0 activities
          </span>
        </div>
        <div className="px-4 py-4 text-[12px] text-[var(--cep-text-muted)] flex items-center justify-between gap-3">
          <span>
            Add CPM activities or import a schedule to visualize critical path progress,
            activity completion counts, and duration distribution.
          </span>
          <span className="font-mono-tech text-[11px] text-[var(--cep-text-secondary)] shrink-0 tabular-nums">
            0.0% complete
          </span>
        </div>
      </section>
    );
  }

  const criticalColor =
    summary.criticalPathCompletionPct >= 100
      ? 'text-[var(--cep-ok)]'
      : 'text-[var(--cep-warn)]';

  const criticalBarFill =
    summary.criticalPathCompletionPct >= 100
      ? 'bg-[var(--cep-ok)]'
      : 'bg-[var(--cep-warn)]';

  const statusRows = [
    {
      label: 'Completed',
      count: summary.completedCount,
      color: '#10B981',
      textClass: 'text-[var(--cep-ok)]',
    },
    {
      label: 'In Progress',
      count: summary.inProgressCount,
      color: '#00B4D8',
      textClass: 'text-[var(--cep-vector)]',
    },
    {
      label: 'Pending',
      count: summary.pendingCount,
      color: '#64748B',
      textClass: 'text-[var(--cep-text-secondary)]',
    },
    {
      label: 'Delayed',
      count: summary.delayedCount,
      color: '#EF4444',
      textClass: 'text-[var(--cep-err)]',
    },
  ];

  const barPlotW = BAR_WIDTH - BAR_PAD_LEFT - BAR_PAD_RIGHT;
  const barPlotH = BAR_HEIGHT - BAR_PAD_TOP - BAR_PAD_BOTTOM;
  const barBaseY = BAR_PAD_TOP + barPlotH;

  return (
    <section
      aria-label="CPM Progress Summary"
      data-testid="cpm-progress-summary"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden min-w-0"
    >
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)]">
        <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
          <Activity className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
          Critical Path Progress &amp; Duration Summary
        </span>
        <div className="flex flex-wrap items-center gap-3 font-mono-tech text-[10.5px] text-[var(--cep-text-muted)] tabular-nums">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-[1px] bg-[#F59E0B]" />
            Critical ({summary.criticalCount})
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-[1px] bg-[#00B4D8]" />
            Standard ({summary.nonCriticalCount})
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-[1px] bg-[#10B981]" />
            Completed ({summary.completedCount})
          </span>
          <span className="text-[var(--cep-text-secondary)]">
            Span: {summary.projectDurationDays}d
          </span>
        </div>
      </div>

      {/* 3-Column Single-Elevation Summary Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--cep-border)]">
        {/* Column 1: Critical Path Progress + Sparkline */}
        <div className="lg:col-span-4 p-3 flex flex-col justify-between gap-2.5 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1">
                <TrendingUp className="h-3 w-3 text-[var(--cep-warn)]" />
                Critical Path Progress
              </div>
              <div
                data-testid="cpm-critical-completion-pct"
                className={`font-mono-tech text-[22px] leading-tight font-semibold tabular-nums mt-0.5 ${criticalColor}`}
              >
                {summary.criticalPathCompletionPct.toFixed(1)}%
              </div>
            </div>
            <div className="text-right font-mono-tech tabular-nums shrink-0">
              <div className="text-[11px] font-medium text-[var(--cep-text)] whitespace-nowrap">
                {summary.criticalCompletedDays} / {summary.criticalTotalDays}d
              </div>
              <div className="text-[10px] text-[var(--cep-text-muted)] whitespace-nowrap">
                earned days
              </div>
            </div>
          </div>

          {/* Dual Progress Comparison Tracks */}
          <div className="space-y-1.5">
            <div>
              <div className="flex items-center justify-between text-[10.5px] font-mono-tech tabular-nums mb-0.5">
                <span className="text-[var(--cep-text-secondary)]">Critical Chain</span>
                <span className={criticalColor}>
                  {summary.criticalPathCompletionPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-[2px] bg-[var(--cep-canvas)] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${criticalBarFill}`}
                  style={{ width: `${Math.min(100, summary.criticalPathCompletionPct)}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[10.5px] font-mono-tech tabular-nums mb-0.5">
                <span className="text-[var(--cep-text-secondary)]">Overall Weighted</span>
                <span
                  data-testid="cpm-overall-completion-pct"
                  className="text-[var(--cep-vector)]"
                >
                  {summary.overallCompletionPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-[2px] bg-[var(--cep-canvas)] overflow-hidden">
                <div
                  className="h-full bg-[var(--cep-vector)] transition-all duration-300"
                  style={{ width: `${Math.min(100, summary.overallCompletionPct)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Critical Path Progress Sparkline */}
          <div className="border-t border-[var(--cep-border-subtle)] pt-2">
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tech text-[var(--cep-text-muted)] mb-1">
              <span className="whitespace-nowrap">CRITICAL SPARKLINE</span>
              <span className="text-[#10B981] whitespace-nowrap">-- cum. earned</span>
            </div>
            <svg
              viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
              className="w-full h-[76px] block overflow-visible"
              role="img"
              aria-label={`Critical path progress sparkline across ${summary.criticalProgressSeries.length} critical activities`}
            >
              <defs>
                <linearGradient id="cpm-spark-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* 0%, 50%, 100% Reference Lines */}
              {[0, 50, 100].map((pct) => {
                const y =
                  SPARK_PAD_TOP +
                  (1 - pct / 100) * (SPARK_HEIGHT - SPARK_PAD_TOP - SPARK_PAD_BOTTOM);
                return (
                  <g key={pct}>
                    <line
                      x1={SPARK_PAD_X}
                      y1={y}
                      x2={SPARK_WIDTH - SPARK_PAD_X}
                      y2={y}
                      stroke="var(--cep-border-subtle)"
                      strokeWidth="0.75"
                      strokeDasharray={pct === 0 ? undefined : '2 3'}
                    />
                  </g>
                );
              })}

              {sparkGeometry.areaPath ? (
                <path d={sparkGeometry.areaPath} fill="url(#cpm-spark-fill)" />
              ) : null}

              {sparkGeometry.cumulativePath ? (
                <path
                  d={sparkGeometry.cumulativePath}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="1.25"
                  strokeDasharray="3 2"
                  opacity="0.85"
                />
              ) : null}

              {sparkGeometry.linePath ? (
                <path
                  d={sparkGeometry.linePath}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : null}

              {sparkGeometry.points.map(({ x, y, item }) => {
                const isActive = activeSparkTaskId === item.taskId;
                const nodeFill = item.progress >= 100 ? '#10B981' : '#F59E0B';
                return (
                  <g
                    key={item.taskId}
                    tabIndex={0}
                    role="button"
                    aria-label={`${item.activityCode} ${item.title}: ${item.progress}% complete, ${item.durationDays} days`}
                    className="cursor-pointer outline-none"
                    onMouseEnter={() => setActiveSparkTaskId(item.taskId)}
                    onMouseLeave={() => setActiveSparkTaskId(null)}
                    onFocus={() => setActiveSparkTaskId(item.taskId)}
                    onBlur={() => setActiveSparkTaskId(null)}
                  >
                    <circle cx={x} cy={y} r={9} fill="transparent" />
                    <circle
                      cx={x}
                      cy={y}
                      r={isActive ? 4.4 : 3}
                      fill={nodeFill}
                      stroke="var(--cep-surface)"
                      strokeWidth="1.4"
                    />
                    {sparkGeometry.points.length <= 8 ? (
                      <text
                        x={x}
                        y={SPARK_HEIGHT - 3}
                        textAnchor="middle"
                        fill={isActive ? 'var(--cep-text)' : 'var(--cep-text-muted)'}
                        fontSize="8.5"
                        fontFamily="var(--font-mono-tech, monospace)"
                      >
                        {truncateCode(item.activityCode, 6)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
            <div className="min-h-[18px] leading-snug mt-0.5 font-mono-tech text-[10px] text-[var(--cep-text-secondary)] truncate tabular-nums">
              {activeSparkPoint ? (
                <span>
                  <span className="text-[var(--cep-warn)] font-semibold">
                    {activeSparkPoint.activityCode}
                  </span>{' '}
                  · {activeSparkPoint.title} · {activeSparkPoint.durationDays}d ·{' '}
                  {activeSparkPoint.progress}% (cum {activeSparkPoint.cumulativeProgressPct}%)
                </span>
              ) : (
                <span className="text-[var(--cep-text-muted)]">
                  {summary.criticalProgressSeries.length} critical nodes · hover point to
                  inspect
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Column 2: Total Activity Counts & Status Breakdown */}
        <div className="lg:col-span-3 p-3 flex flex-col justify-between gap-2.5 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1">
                <Layers className="h-3 w-3 text-[var(--cep-vector)]" />
                Activity Counts
              </div>
              <div
                data-testid="cpm-total-activities"
                className="font-mono-tech text-[22px] leading-tight font-semibold text-[var(--cep-text)] tabular-nums mt-0.5"
              >
                {summary.totalActivities}
              </div>
            </div>
            <div className="text-right font-mono-tech tabular-nums">
              <div className="text-[11px] font-medium text-[var(--cep-warn)]">
                {summary.criticalCount} critical
              </div>
              <div className="text-[10px] text-[var(--cep-text-muted)]">
                {summary.nonCriticalCount} with float
              </div>
            </div>
          </div>

          {/* Stacked Status Composition Bar */}
          <div>
            <div className="flex h-2 w-full rounded-[2px] overflow-hidden bg-[var(--cep-canvas)]">
              {statusRows.map((row) =>
                row.count > 0 ? (
                  <div
                    key={row.label}
                    title={`${row.label}: ${row.count} (${formatShare(
                      row.count,
                      summary.totalActivities
                    )})`}
                    style={{
                      width: `${(row.count / summary.totalActivities) * 100}%`,
                      backgroundColor: row.color,
                    }}
                  />
                ) : null
              )}
            </div>
          </div>

          {/* Clean Tabular Breakdown List */}
          <div className="divide-y divide-[var(--cep-border-subtle)] border-t border-b border-[var(--cep-border-subtle)]">
            {statusRows.map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between py-1 text-[11.5px]"
              >
                <span className="flex items-center gap-1.5 text-[var(--cep-text-secondary)]">
                  <span
                    className="inline-block h-2 w-2 rounded-[1px] shrink-0"
                    style={{ backgroundColor: row.color }}
                  />
                  {row.label}
                </span>
                <span className="font-mono-tech tabular-nums flex items-center gap-2">
                  <span className={`font-semibold ${row.textClass}`}>{row.count}</span>
                  <span className="text-[10px] text-[var(--cep-text-muted)] w-8 text-right">
                    {formatShare(row.count, summary.totalActivities)}
                  </span>
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between font-mono-tech text-[10.5px] text-[var(--cep-text-muted)] tabular-nums">
            <span>Mean Progress</span>
            <span className="text-[var(--cep-text)] font-medium">
              {summary.averageProgressPct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Column 3: Duration Distribution Bar Chart */}
        <div className="lg:col-span-5 p-3 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1">
                <BarChart3 className="h-3 w-3 text-[var(--cep-vector)]" />
                Duration Distribution
              </div>
              <div className="font-mono-tech text-[11px] text-[var(--cep-text-secondary)] tabular-nums mt-0.5">
                Min <span className="text-[var(--cep-text)] font-semibold">{summary.minDurationDays}d</span>
                {' · '}Avg <span className="text-[var(--cep-text)] font-semibold">{summary.avgDurationDays}d</span>
                {' · '}Max <span className="text-[var(--cep-text)] font-semibold">{summary.maxDurationDays}d</span>
              </div>
            </div>

            {/* Segmented Mode Toggle */}
            <div
              role="group"
              aria-label="Duration chart mode"
              className="inline-flex border border-[var(--cep-border)] rounded-[4px] overflow-hidden bg-[var(--cep-canvas)] text-[10px] font-mono-tech"
            >
              <button
                type="button"
                onClick={() => setDistributionMode('activities')}
                className={`px-2 py-1 cursor-pointer transition-colors ${
                  distributionMode === 'activities'
                    ? 'bg-[var(--cep-surface-alt)] text-[var(--cep-vector)] font-semibold'
                    : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                }`}
              >
                Activities
              </button>
              <button
                type="button"
                onClick={() => setDistributionMode('buckets')}
                className={`px-2 py-1 border-l border-[var(--cep-border)] cursor-pointer transition-colors ${
                  distributionMode === 'buckets'
                    ? 'bg-[var(--cep-surface-alt)] text-[var(--cep-vector)] font-semibold'
                    : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                }`}
              >
                Buckets
              </button>
            </div>
          </div>

          {distributionMode === 'activities' ? (
            <div className="min-w-0">
              <svg
                viewBox={`0 0 ${BAR_WIDTH} ${BAR_HEIGHT}`}
                className="w-full h-[136px] block"
                role="img"
                aria-label={`Duration distribution bar chart for ${visibleBars.length} activities`}
              >
                {/* Y-axis reference ticks */}
                {[0, 0.5, 1].map((frac) => {
                  const y = barBaseY - frac * barPlotH;
                  const val = Math.round(maxBarDuration * frac);
                  return (
                    <g key={frac}>
                      <line
                        x1={BAR_PAD_LEFT}
                        y1={y}
                        x2={BAR_WIDTH - BAR_PAD_RIGHT}
                        y2={y}
                        stroke="var(--cep-border-subtle)"
                        strokeWidth="0.75"
                        strokeDasharray={frac === 0 ? undefined : '2 3'}
                      />
                      <text
                        x={BAR_PAD_LEFT - 4}
                        y={y + 3}
                        textAnchor="end"
                        fill="var(--cep-text-muted)"
                        fontSize="8.5"
                        fontFamily="var(--font-mono-tech, monospace)"
                      >
                        {val}d
                      </text>
                    </g>
                  );
                })}

                {/* Per-Activity Duration Bars with Earned Progress Fill */}
                {visibleBars.map((bar, idx) => {
                  const slotW = barPlotW / Math.max(1, visibleBars.length);
                  const barW = Math.max(10, Math.min(34, slotW * 0.64));
                  const x = BAR_PAD_LEFT + idx * slotW + (slotW - barW) / 2;
                  const h = Math.max(4, (bar.durationDays / maxBarDuration) * barPlotH);
                  const y = barBaseY - h;
                  const fillH = Math.max(0, (h * bar.progress) / 100);
                  const fillY = barBaseY - fillH;
                  const isActive = activeBarTaskId === bar.taskId;

                  const baseColor = bar.isCritical ? '#F59E0B' : '#00B4D8';
                  const progressColor =
                    bar.progress >= 100 ? '#10B981' : bar.isCritical ? '#F59E0B' : '#00B4D8';

                  return (
                    <g
                      key={bar.taskId}
                      tabIndex={0}
                      role="button"
                      aria-label={`${bar.activityCode} ${bar.title}: ${bar.durationDays} days, ${bar.progress}% complete, ${bar.isCritical ? 'critical path' : 'standard'}`}
                      className="cursor-pointer outline-none"
                      onMouseEnter={() => setActiveBarTaskId(bar.taskId)}
                      onMouseLeave={() => setActiveBarTaskId(null)}
                      onFocus={() => setActiveBarTaskId(bar.taskId)}
                      onBlur={() => setActiveBarTaskId(null)}
                    >
                      {/* Planned duration shell */}
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={h}
                        rx="2"
                        fill={baseColor}
                        fillOpacity={isActive ? 0.34 : 0.2}
                        stroke={baseColor}
                        strokeWidth={isActive ? 1.4 : 0.9}
                      />
                      {/* Completed portion */}
                      {fillH > 0 ? (
                        <rect
                          x={x + 0.75}
                          y={fillY}
                          width={Math.max(1, barW - 1.5)}
                          height={Math.max(1, fillH - 0.5)}
                          rx="1.2"
                          fill={progressColor}
                          fillOpacity={isActive ? 0.95 : 0.8}
                        />
                      ) : null}
                      {/* Duration value above bar */}
                      <text
                        x={x + barW / 2}
                        y={Math.max(10, y - 3)}
                        textAnchor="middle"
                        fill={isActive ? 'var(--cep-text)' : 'var(--cep-text-secondary)'}
                        fontSize="8.5"
                        fontWeight={isActive ? '700' : '500'}
                        fontFamily="var(--font-mono-tech, monospace)"
                      >
                        {bar.durationDays}d
                      </text>
                      {/* Code label below axis */}
                      <text
                        x={x + barW / 2}
                        y={BAR_HEIGHT - 4}
                        textAnchor="middle"
                        fill={bar.isCritical ? '#F59E0B' : 'var(--cep-text-muted)'}
                        fontSize="8"
                        fontFamily="var(--font-mono-tech, monospace)"
                      >
                        {truncateCode(bar.activityCode, visibleBars.length > 10 ? 5 : 7)}
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="min-h-[18px] leading-snug mt-0.5 font-mono-tech text-[10px] text-[var(--cep-text-secondary)] truncate tabular-nums">
                {activeBarItem ? (
                  <span>
                    <span
                      className={
                        activeBarItem.isCritical
                          ? 'text-[var(--cep-warn)] font-semibold'
                          : 'text-[var(--cep-vector)] font-semibold'
                      }
                    >
                      {activeBarItem.activityCode}
                    </span>{' '}
                    · {activeBarItem.title} · {activeBarItem.durationDays}d ·{' '}
                    {activeBarItem.progress}% ·{' '}
                    {activeBarItem.isCritical
                      ? 'Critical'
                      : `Float +${activeBarItem.totalFloatDays}d`}
                  </span>
                ) : (
                  <span className="text-[var(--cep-text-muted)]">
                    Solid fill = completed % · hover any bar to inspect
                    {summary.durationBars.length > visibleBars.length
                      ? ` (${visibleBars.length} of ${summary.durationBars.length})`
                      : ''}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <svg
                viewBox={`0 0 ${BAR_WIDTH} ${BAR_HEIGHT}`}
                className="w-full h-[136px] block"
                role="img"
                aria-label="Activity duration histogram by day range"
              >
                {[0, 0.5, 1].map((frac) => {
                  const y = barBaseY - frac * barPlotH;
                  const val = Math.round(maxBucketCount * frac);
                  return (
                    <g key={frac}>
                      <line
                        x1={BAR_PAD_LEFT}
                        y1={y}
                        x2={BAR_WIDTH - BAR_PAD_RIGHT}
                        y2={y}
                        stroke="var(--cep-border-subtle)"
                        strokeWidth="0.75"
                        strokeDasharray={frac === 0 ? undefined : '2 3'}
                      />
                      <text
                        x={BAR_PAD_LEFT - 4}
                        y={y + 3}
                        textAnchor="end"
                        fill="var(--cep-text-muted)"
                        fontSize="8.5"
                        fontFamily="var(--font-mono-tech, monospace)"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {summary.durationBuckets.map((bucket, idx) => {
                  const slotW = barPlotW / summary.durationBuckets.length;
                  const barW = Math.min(48, slotW * 0.52);
                  const x = BAR_PAD_LEFT + idx * slotW + (slotW - barW) / 2;
                  const totalH =
                    bucket.totalCount > 0
                      ? Math.max(4, (bucket.totalCount / maxBucketCount) * barPlotH)
                      : 0;
                  const critH =
                    bucket.totalCount > 0 ? (bucket.criticalCount / bucket.totalCount) * totalH : 0;
                  const nonCritH = Math.max(0, totalH - critH);

                  return (
                    <g key={bucket.label}>
                      {nonCritH > 0 ? (
                        <rect
                          x={x}
                          y={barBaseY - totalH}
                          width={barW}
                          height={nonCritH}
                          rx="1.5"
                          fill="#00B4D8"
                          fillOpacity="0.8"
                        />
                      ) : null}
                      {critH > 0 ? (
                        <rect
                          x={x}
                          y={barBaseY - critH}
                          width={barW}
                          height={critH}
                          rx="1.5"
                          fill="#F59E0B"
                          fillOpacity="0.9"
                        />
                      ) : null}
                      <text
                        x={x + barW / 2}
                        y={Math.max(10, barBaseY - totalH - 4)}
                        textAnchor="middle"
                        fill="var(--cep-text-secondary)"
                        fontSize="9"
                        fontFamily="var(--font-mono-tech, monospace)"
                      >
                        {bucket.totalCount}
                      </text>
                      <text
                        x={x + barW / 2}
                        y={BAR_HEIGHT - 4}
                        textAnchor="middle"
                        fill="var(--cep-text-muted)"
                        fontSize="9"
                        fontFamily="var(--font-mono-tech, monospace)"
                      >
                        {bucket.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div className="min-h-[18px] leading-snug mt-0.5 font-mono-tech text-[10px] text-[var(--cep-text-muted)] truncate tabular-nums">
                Stacked buckets: Critical (amber) · Standard (cyan)
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
