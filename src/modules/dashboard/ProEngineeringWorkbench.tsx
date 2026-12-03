import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BookmarkPlus,
  Calculator,
  Check,
  Copy,
  Download,
  Layers,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { AnalyticsScope } from '../../services/dashboardAnalytics';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import {
  buildEngineeringRiskRegister,
  buildPortfolioEvmCsv,
  computeConcreteRebarTakeoff,
  computeEvmForecast,
  CONCRETE_GRADE_SPECS,
  type ConcreteGradeId,
  type EvmForecastMethod,
  type EvmRiskLevel,
  type RiskSeverity,
  type StructuralElementPreset,
} from '../../services/proEngineeringControls';
import type { WorkspaceSnapshot } from '../../services/workspaceService';
import type { CalculationRecord, ModuleId, ProjectRecord, UnitSystem } from '../../types/domain';
import { BarBendingSchedulePanel } from './BarBendingSchedulePanel';
import { BeamSfdBmdPanel } from './BeamSfdBmdPanel';

type ProTabId = 'evm' | 'concrete' | 'bbs' | 'beam' | 'risks';

interface ProEngineeringWorkbenchProps {
  snapshot: WorkspaceSnapshot;
  activeProject: ProjectRecord | null;
  unitSystem: UnitSystem;
  onNavigateModule: (moduleId: ModuleId) => void;
  onSaveCalculation: (input: {
    projectId: string;
    module: CalculationRecord['module'];
    title: string;
    code: string;
    inputs: Record<string, number | string>;
    results: Record<string, number | string>;
    status: CalculationRecord['status'];
  }) => Promise<CalculationRecord>;
}

const ELEMENT_PRESETS: Array<{
  id: StructuralElementPreset;
  label: string;
  si: { l: string; w: string; d: string; count: string; rebarPct: string };
  imperial: { l: string; w: string; d: string; count: string; rebarPct: string };
}> = [
  {
    id: 'slab_footing',
    label: 'Footing / Slab',
    si: { l: '6', w: '4', d: '0.5', count: '1', rebarPct: '0.9' },
    imperial: { l: '20', w: '12', d: '1.5', count: '1', rebarPct: '0.9' },
  },
  {
    id: 'column',
    label: 'RCC Column',
    si: { l: '0.6', w: '0.6', d: '4.2', count: '4', rebarPct: '2.4' },
    imperial: { l: '2', w: '2', d: '14', count: '4', rebarPct: '2.4' },
  },
  {
    id: 'beam',
    label: 'Tie / Deck Beam',
    si: { l: '8', w: '0.45', d: '0.75', count: '2', rebarPct: '1.6' },
    imperial: { l: '26', w: '1.5', d: '2.5', count: '2', rebarPct: '1.6' },
  },
];

function riskLevelColor(level: EvmRiskLevel): string {
  if (level === 'Critical') return 'var(--cep-err)';
  if (level === 'Watch') return 'var(--cep-warn)';
  return 'var(--cep-ok)';
}

function severityColor(severity: RiskSeverity): string {
  if (severity === 'Critical') return 'var(--cep-err)';
  if (severity === 'High') return 'var(--cep-warn)';
  return 'var(--cep-vector)';
}

function parsePositiveFloat(raw: string): number {
  const num = Number(raw.replace(/,/g, '').trim());
  return Number.isFinite(num) ? num : NaN;
}

export function ProEngineeringWorkbench({
  snapshot,
  activeProject,
  unitSystem,
  onNavigateModule,
  onSaveCalculation,
}: ProEngineeringWorkbenchProps) {
  const [activeTab, setActiveTab] = useState<ProTabId>('evm');

  // EVM Forecast & What-If Simulator State
  const [evmScope, setEvmScope] = useState<AnalyticsScope>('all_projects');
  const [evmMethod, setEvmMethod] = useState<EvmForecastMethod>('cpi');
  const [escalationPct, setEscalationPct] = useState<number>(5);
  const [contingencyPct, setContingencyPct] = useState<number>(5);
  const [includePendingVos, setIncludePendingVos] = useState<boolean>(true);
  const [csvExportNotice, setCsvExportNotice] = useState<string | null>(null);

  // Concrete & Rebar Field Estimator State
  const [elementType, setElementType] = useState<StructuralElementPreset>('slab_footing');
  const [lengthRaw, setLengthRaw] = useState<string>(unitSystem === 'Imperial' ? '20' : '6');
  const [widthRaw, setWidthRaw] = useState<string>(unitSystem === 'Imperial' ? '12' : '4');
  const [depthRaw, setDepthRaw] = useState<string>(unitSystem === 'Imperial' ? '1.5' : '0.5');
  const [countRaw, setCountRaw] = useState<string>('1');
  const [grade, setGrade] = useState<ConcreteGradeId>('M25');
  const [rebarPctRaw, setRebarPctRaw] = useState<string>('0.9');
  const [wastagePctRaw, setWastagePctRaw] = useState<string>('5');
  const [copiedTakeoff, setCopiedTakeoff] = useState(false);
  const [savingCalc, setSavingCalc] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const activeProjectId = activeProject?.id ?? null;
  const { projects, tasks, contractRecords, boqItems, qaqcRecords, settings } = snapshot;
  const currency = settings.currency;

  const evm = useMemo(
    () =>
      computeEvmForecast({
        scope: evmScope,
        activeProjectId,
        projects,
        tasks,
        contractRecords,
        currency,
        method: evmMethod,
        materialEscalationPct: escalationPct,
        contingencyReservePct: contingencyPct,
        includePendingVos,
      }),
    [
      evmScope,
      activeProjectId,
      projects,
      tasks,
      contractRecords,
      currency,
      evmMethod,
      escalationPct,
      contingencyPct,
      includePendingVos,
    ]
  );

  const takeoff = useMemo(
    () =>
      computeConcreteRebarTakeoff({
        elementType,
        unitSystem,
        length: parsePositiveFloat(lengthRaw),
        width: parsePositiveFloat(widthRaw),
        depth: parsePositiveFloat(depthRaw),
        count: parsePositiveFloat(countRaw),
        grade,
        rebarPct: parsePositiveFloat(rebarPctRaw),
        wastagePct: parsePositiveFloat(wastagePctRaw),
      }),
    [elementType, unitSystem, lengthRaw, widthRaw, depthRaw, countRaw, grade, rebarPctRaw, wastagePctRaw]
  );

  const riskSummary = useMemo(
    () =>
      buildEngineeringRiskRegister({
        projects,
        boqItems,
        contractRecords,
        tasks,
        qaqcRecords,
        currency,
      }),
    [projects, boqItems, contractRecords, tasks, qaqcRecords, currency]
  );

  const handleExportCsv = () => {
    const csv = buildPortfolioEvmCsv({ projects, tasks, currency });
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `CEP-PORTFOLIO-EVM-${stamp}.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setCsvExportNotice(`Exported ${filename}`);
    window.setTimeout(() => setCsvExportNotice(null), 3000);
  };

  const handleSelectElementPreset = (presetId: StructuralElementPreset) => {
    const preset = ELEMENT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const defaults = unitSystem === 'Imperial' ? preset.imperial : preset.si;
    setElementType(presetId);
    setLengthRaw(defaults.l);
    setWidthRaw(defaults.w);
    setDepthRaw(defaults.d);
    setCountRaw(defaults.count);
    setRebarPctRaw(defaults.rebarPct);
    setSaveFeedback(null);
  };

  const handleCopyTakeoff = async () => {
    if (!takeoff.valid) return;
    const dimUnit = unitSystem === 'Imperial' ? 'ft' : 'm';
    const text = `${takeoff.gradeSpec.id} Takeoff (${lengthRaw}×${widthRaw}×${depthRaw} ${dimUnit} ×${countRaw}): Wet ${takeoff.wetVolumeM3} m³ | Cement ${takeoff.cementBags50Kg} bags (50kg) | Sand ${takeoff.sandM3} m³ | Agg ${takeoff.aggregateM3} m³ | Water ${takeoff.waterLiters} L | Rebar ${takeoff.rebarKg} kg (${takeoff.rebarTonnes} MT)`;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      }
      setCopiedTakeoff(true);
      window.setTimeout(() => setCopiedTakeoff(false), 1800);
    } catch {
      setCopiedTakeoff(false);
    }
  };

  const handleSaveTakeoffToLog = async () => {
    if (!takeoff.valid) return;
    const targetProject = activeProject ?? projects.find((p) => p.status !== 'Archived') ?? null;
    if (!targetProject) return;

    setSavingCalc(true);
    setSaveFeedback(null);
    try {
      const dimUnit = unitSystem === 'Imperial' ? 'ft' : 'm';
      const presetLabel =
        ELEMENT_PRESETS.find((p) => p.id === elementType)?.label ?? 'Structural Element';
      await onSaveCalculation({
        projectId: targetProject.id,
        module: 'Civil',
        title: `${presetLabel} Concrete & Rebar Takeoff (${takeoff.gradeSpec.id})`,
        code: `${targetProject.designCode} · ${takeoff.gradeSpec.id}`,
        inputs: {
          dimensions: `${lengthRaw} × ${widthRaw} × ${depthRaw} ${dimUnit}`,
          count: Math.round(parsePositiveFloat(countRaw)),
          grade: takeoff.gradeSpec.id,
          rebarPct: `${rebarPctRaw}%`,
          wastagePct: `${wastagePctRaw}%`,
        },
        results: {
          wetVolumeM3: `${takeoff.wetVolumeM3} m³`,
          cementBags50Kg: `${takeoff.cementBags50Kg} bags`,
          sandM3: `${takeoff.sandM3} m³`,
          aggregateM3: `${takeoff.aggregateM3} m³`,
          rebarTonnes: `${takeoff.rebarTonnes} MT (${takeoff.rebarKg} kg)`,
        },
        status: 'Verified',
      });
      setSaveFeedback(`Saved to ${targetProject.code} Calculations Log`);
    } catch (err) {
      setSaveFeedback(err instanceof Error ? err.message : 'Failed to save takeoff.');
    } finally {
      setSavingCalc(false);
    }
  };

  // Visual gauge scaling for BAC vs. Projected EAC
  const gaugeMax = Math.max(evm.bac, evm.simulatedEac, 1);
  const bacBarPct = Math.min(100, (evm.bac / gaugeMax) * 100);
  const acBarPct = Math.min(100, (evm.ac / gaugeMax) * 100);
  const eacBarPct = Math.min(100, (evm.simulatedEac / gaugeMax) * 100);
  const dimLabel = unitSystem === 'Imperial' ? 'ft' : 'm';

  return (
    <section
      data-testid="pro-engineering-workbench"
      aria-label="Pro Engineering Controls Workbench"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      {/* Header Bar with 3 Pro Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <TrendingUp className="h-4 w-4 text-[var(--cep-vector)] shrink-0" />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="font-display text-[13px] font-bold tracking-[-0.01em] text-[var(--cep-text)] whitespace-nowrap">
              Pro Engineering Controls
            </h2>
            <span className="hidden xl:inline font-mono-tech text-[11px] text-[var(--cep-text-muted)] whitespace-nowrap">
              EVM · BBS · Beam SFD/BMD · Risk Audit
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Pro Engineering Controls tabs"
            className="inline-flex flex-wrap items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'evm'}
              onClick={() => setActiveTab('evm')}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'evm'
                  ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              <TrendingUp className="h-3 w-3" />
              EVM Forecast
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'concrete'}
              onClick={() => setActiveTab('concrete')}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'concrete'
                  ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              <Calculator className="h-3 w-3" />
              Concrete &amp; Rebar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bbs'}
              onClick={() => setActiveTab('bbs')}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'bbs'
                  ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              <Layers className="h-3 w-3" />
              Bar Bending (BBS)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'beam'}
              onClick={() => setActiveTab('beam')}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'beam'
                  ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              <Activity className="h-3 w-3" />
              Beam SFD/BMD
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'risks'}
              onClick={() => setActiveTab('risks')}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'risks'
                  ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              <ShieldAlert className="h-3 w-3" />
              Risk Register ({riskSummary.items.length})
            </button>
          </div>

          <button
            type="button"
            data-testid="export-portfolio-csv-btn"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 py-1 text-[11px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] whitespace-nowrap transition-colors cursor-pointer"
          >
            <Download className="h-3 w-3" />
            Export CSV
          </button>
        </div>
      </div>

      {csvExportNotice ? (
        <div
          role="status"
          className="px-3.5 py-1.5 border-b border-[var(--cep-ok-border)] bg-[var(--cep-ok-bg)] text-[11.5px] font-mono-tech text-[var(--cep-ok)]"
        >
          {csvExportNotice}
        </div>
      ) : null}

      {/* TAB 1: EVM FORECAST & WHAT-IF SIMULATOR */}
      {activeTab === 'evm' ? (
        <div data-testid="pro-evm-panel">
          {/* Hairline KPI Forecast Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)]">
            <div className="px-3.5 py-2.5 border-b lg:border-b-0 border-r border-[var(--cep-border-subtle)] min-w-0">
              <div className="label-caps text-[var(--cep-text-muted)]">Budget (BAC)</div>
              <div className="mt-1 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)] whitespace-nowrap">
                {formatCompactCurrency(evm.bac, evm.currency)}
              </div>
              <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
                AC {formatCompactCurrency(evm.ac, evm.currency)}
              </div>
            </div>

            <div className="px-3.5 py-2.5 border-b lg:border-b-0 lg:border-r border-[var(--cep-border-subtle)] min-w-0">
              <div className="label-caps text-[var(--cep-text-muted)]">Projected EAC</div>
              <div
                data-testid="evm-simulated-eac"
                className="mt-1 font-mono-tech text-[15px] font-bold tabular-nums whitespace-nowrap"
                style={{ color: riskLevelColor(evm.riskLevel) }}
              >
                {formatCompactCurrency(evm.simulatedEac, evm.currency)}
              </div>
              <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
                {evm.projectedUtilizationPct.toFixed(1)}% of BAC
              </div>
            </div>

            <div className="px-3.5 py-2.5 border-b sm:border-b-0 border-r border-[var(--cep-border-subtle)] min-w-0">
              <div className="label-caps text-[var(--cep-text-muted)]">Est. To Complete</div>
              <div className="mt-1 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)] whitespace-nowrap">
                {formatCompactCurrency(evm.etc, evm.currency)}
              </div>
              <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)] whitespace-nowrap">
                Remaining funds
              </div>
            </div>

            <div className="px-3.5 py-2.5 border-b sm:border-b-0 lg:border-r border-[var(--cep-border-subtle)] min-w-0">
              <div className="label-caps text-[var(--cep-text-muted)]">Variance (VAC)</div>
              <div
                data-testid="evm-vac-value"
                className="mt-1 font-mono-tech text-[15px] font-bold tabular-nums whitespace-nowrap"
                style={{ color: evm.vac >= 0 ? 'var(--cep-ok)' : 'var(--cep-err)' }}
              >
                {evm.vac >= 0 ? '+' : '-'}
                {formatCompactCurrency(Math.abs(evm.vac), evm.currency)}
              </div>
              <div className="font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
                {evm.vac >= 0 ? 'Projected savings' : 'Projected overrun'}
              </div>
            </div>

            <div className="px-3.5 py-2.5 col-span-2 lg:col-span-1 min-w-0">
              <div className="label-caps text-[var(--cep-text-muted)]">Indices (CPI / TCPI)</div>
              <div className="mt-1 flex items-baseline gap-2 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)]">
                <span>{evm.cpi.toFixed(2)}</span>
                <span className="text-[11px] font-normal text-[var(--cep-text-muted)]">/</span>
                <span
                  style={{
                    color:
                      evm.tcpi !== null && evm.tcpi > 1.05
                        ? 'var(--cep-warn)'
                        : 'var(--cep-vector)',
                  }}
                >
                  {evm.tcpi !== null ? evm.tcpi.toFixed(2) : '—'}
                </span>
              </div>
              <div
                className="font-mono-tech text-[10.5px] font-medium"
                style={{ color: riskLevelColor(evm.riskLevel) }}
              >
                {evm.riskLevel} · SPI {evm.spi.toFixed(2)}
              </div>
            </div>
          </div>

          {/* Interactive Controls + Visual BAC vs EAC Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left 6 Cols: What-If Simulation Parameters */}
            <div className="lg:col-span-6 p-3.5 lg:border-r border-b lg:border-b-0 border-[var(--cep-border-subtle)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="EVM Forecast scope"
                  className="inline-flex items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={evm.scope === 'all_projects'}
                    onClick={() => setEvmScope('all_projects')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap cursor-pointer ${
                      evm.scope === 'all_projects'
                        ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                        : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                    }`}
                  >
                    All Projects
                  </button>
                  <button
                    type="button"
                    disabled={!activeProject}
                    aria-pressed={evm.scope === 'active_project'}
                    onClick={() => setEvmScope('active_project')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                      evm.scope === 'active_project'
                        ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                        : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                    }`}
                  >
                    Active Project
                  </button>
                </div>

                <select
                  aria-label="EAC forecasting formula"
                  value={evmMethod}
                  onChange={(e) => setEvmMethod(e.target.value as EvmForecastMethod)}
                  className="h-6 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2 text-[11px] font-medium text-[var(--cep-text-secondary)] cursor-pointer"
                >
                  <option value="cpi">Formula: Typical (BAC / CPI)</option>
                  <option value="composite">Formula: Composite (CPI × SPI)</option>
                  <option value="atypical">Formula: Atypical (AC + BAC − EV)</option>
                </select>
              </div>

              {/* Material Escalation Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11.5px]">
                  <label htmlFor="evm-escalation-slider" className="text-[var(--cep-text-secondary)]">
                    Material &amp; Rate Escalation (What-If)
                  </label>
                  <span className="font-mono-tech font-semibold tabular-nums text-[var(--cep-vector)]">
                    {escalationPct > 0 ? `+${escalationPct}%` : `${escalationPct}%`} (
                    {evm.escalationImpact >= 0 ? '+' : '-'}
                    {formatCompactCurrency(Math.abs(evm.escalationImpact), evm.currency)})
                  </span>
                </div>
                <input
                  id="evm-escalation-slider"
                  data-testid="evm-escalation-slider"
                  type="range"
                  min={-10}
                  max={30}
                  step={1}
                  value={escalationPct}
                  onChange={(e) => setEscalationPct(Number(e.target.value))}
                  className="w-full accent-[var(--cep-vector)] cursor-pointer"
                />
              </div>

              {/* Contingency Reserve Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11.5px]">
                  <label htmlFor="evm-contingency-slider" className="text-[var(--cep-text-secondary)]">
                    Management Contingency Reserve
                  </label>
                  <span className="font-mono-tech font-semibold tabular-nums text-[var(--cep-text)]">
                    {contingencyPct}% (+{formatCompactCurrency(evm.contingencyAmount, evm.currency)})
                  </span>
                </div>
                <input
                  id="evm-contingency-slider"
                  data-testid="evm-contingency-slider"
                  type="range"
                  min={0}
                  max={20}
                  step={1}
                  value={contingencyPct}
                  onChange={(e) => setContingencyPct(Number(e.target.value))}
                  className="w-full accent-[var(--cep-vector)] cursor-pointer"
                />
              </div>

              {/* Include Pending Variation Orders Checkbox + Reset */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-[11.5px] text-[var(--cep-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="evm-include-vos-checkbox"
                    checked={includePendingVos}
                    onChange={(e) => setIncludePendingVos(e.target.checked)}
                    className="rounded border-[var(--cep-border)] accent-[var(--cep-vector)] cursor-pointer"
                  />
                  <span>
                    Include {evm.pendingVosCount} pending VO(s) (
                    <span className="font-mono-tech tabular-nums text-[var(--cep-warn)]">
                      +{formatCompactCurrency(evm.pendingVosAmount, evm.currency)}
                    </span>
                    )
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setEvmMethod('cpi');
                    setEscalationPct(0);
                    setContingencyPct(0);
                    setIncludePendingVos(false);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Baseline
                </button>
              </div>
            </div>

            {/* Right 6 Cols: Visual BAC vs. Projected EAC Exposure Breakdown */}
            <div className="lg:col-span-6 p-3.5 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-caps text-[var(--cep-text-secondary)]">
                    Approved Cap vs. Simulated Finish ({evm.scopeLabel})
                  </span>
                  <span
                    className="font-mono-tech text-[11px] font-semibold"
                    style={{ color: riskLevelColor(evm.riskLevel) }}
                  >
                    {evm.riskLevel}
                  </span>
                </div>

                {/* Bar 1: Approved Budget (BAC) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--cep-text-muted)]">Approved Budget (BAC)</span>
                    <span className="font-mono-tech font-medium tabular-nums text-[var(--cep-text)]">
                      {formatCompactCurrency(evm.bac, evm.currency)}
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-[2px] bg-[var(--cep-surface-elevated)] overflow-hidden">
                    <div
                      style={{ width: `${bacBarPct}%` }}
                      className="h-full bg-[var(--cep-text-muted)]/60 rounded-[2px]"
                    />
                  </div>
                </div>

                {/* Bar 2: Actual Cost to Date (AC) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--cep-text-muted)]">Actual Spend to Date (AC)</span>
                    <span className="font-mono-tech font-medium tabular-nums text-[var(--cep-vector)]">
                      {formatCompactCurrency(evm.ac, evm.currency)}
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-[2px] bg-[var(--cep-surface-elevated)] overflow-hidden">
                    <div
                      style={{ width: `${Math.max(evm.ac > 0 ? 2 : 0, acBarPct)}%` }}
                      className="h-full bg-[var(--cep-vector)] rounded-[2px]"
                    />
                  </div>
                </div>

                {/* Bar 3: Simulated EAC */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--cep-text-secondary)] font-medium">
                      Simulated Estimate at Completion (EAC)
                    </span>
                    <span
                      className="font-mono-tech font-bold tabular-nums"
                      style={{ color: riskLevelColor(evm.riskLevel) }}
                    >
                      {formatCompactCurrency(evm.simulatedEac, evm.currency)}
                    </span>
                  </div>
                  <div className="h-3.5 w-full rounded-[2px] bg-[var(--cep-surface-elevated)] overflow-hidden">
                    <div
                      style={{
                        width: `${eacBarPct}%`,
                        backgroundColor: riskLevelColor(evm.riskLevel),
                      }}
                      className="h-full rounded-[2px]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cep-border-subtle)] pt-2.5 text-[11px] font-mono-tech tabular-nums text-[var(--cep-text-muted)]">
                <span>Base EAC {formatCompactCurrency(evm.baseEac, evm.currency)}</span>
                <span>
                  VO +{formatCompactCurrency(evm.voImpact, evm.currency)} · Contingency +
                  {formatCompactCurrency(evm.contingencyAmount, evm.currency)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 2: CONCRETE MIX & REBAR FIELD ESTIMATOR */}
      {activeTab === 'concrete' ? (
        <div data-testid="pro-concrete-panel" className="p-3.5 space-y-3.5">
          {/* Element Presets + Grade Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Structural element presets">
              {ELEMENT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={elementType === preset.id}
                  onClick={() => handleSelectElementPreset(preset.id)}
                  className={`px-2.5 py-1 rounded-[4px] border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    elementType === preset.id
                      ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                      : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Concrete mix grade"
                data-testid="takeoff-grade-select"
                value={grade}
                onChange={(e) => setGrade(e.target.value as ConcreteGradeId)}
                className="h-7 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2 font-mono-tech text-[11px] text-[var(--cep-text)] cursor-pointer"
              >
                {(Object.keys(CONCRETE_GRADE_SPECS) as ConcreteGradeId[]).map((g) => (
                  <option key={g} value={g}>
                    {CONCRETE_GRADE_SPECS[g].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Numeric Dimensions Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)]">Length ({dimLabel})</span>
              <input
                data-testid="takeoff-length"
                type="text"
                inputMode="decimal"
                value={lengthRaw}
                onChange={(e) => setLengthRaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1.5 font-mono-tech text-[13px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)]">Width ({dimLabel})</span>
              <input
                data-testid="takeoff-width"
                type="text"
                inputMode="decimal"
                value={widthRaw}
                onChange={(e) => setWidthRaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1.5 font-mono-tech text-[13px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)]">Depth / Ht ({dimLabel})</span>
              <input
                data-testid="takeoff-depth"
                type="text"
                inputMode="decimal"
                value={depthRaw}
                onChange={(e) => setDepthRaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1.5 font-mono-tech text-[13px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)]">Count (Nos)</span>
              <input
                data-testid="takeoff-count"
                type="text"
                inputMode="numeric"
                value={countRaw}
                onChange={(e) => setCountRaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1.5 font-mono-tech text-[13px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)]">Steel Ratio (%)</span>
              <input
                data-testid="takeoff-rebar-pct"
                type="text"
                inputMode="decimal"
                value={rebarPctRaw}
                onChange={(e) => setRebarPctRaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1.5 font-mono-tech text-[13px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)]">Wastage (%)</span>
              <input
                data-testid="takeoff-wastage-pct"
                type="text"
                inputMode="decimal"
                value={wastagePctRaw}
                onChange={(e) => setWastagePctRaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1.5 font-mono-tech text-[13px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
          </div>

          {/* Validation Error or Live Takeoff Output Matrix */}
          {!takeoff.valid ? (
            <p role="alert" className="text-[12px] font-medium text-[var(--cep-err)]">
              {takeoff.error}
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-[var(--cep-border)] rounded-[4px] bg-[var(--cep-surface-alt)] overflow-hidden">
              <div className="px-3 py-2 border-r border-b lg:border-b-0 border-[var(--cep-border-subtle)]">
                <div className="label-caps text-[var(--cep-text-muted)]">Wet Volume</div>
                <div
                  data-testid="takeoff-wet-volume"
                  className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-vector)]"
                >
                  {takeoff.wetVolumeM3} m³
                </div>
                <div className="font-mono-tech text-[10px] tabular-nums text-[var(--cep-text-muted)]">
                  {takeoff.wetVolumeFt3} ft³ · Dry {takeoff.dryVolumeM3}
                </div>
              </div>

              <div className="px-3 py-2 sm:border-r border-b lg:border-b-0 border-[var(--cep-border-subtle)]">
                <div className="label-caps text-[var(--cep-text-muted)]">Cement (50 kg)</div>
                <div
                  data-testid="takeoff-cement-bags"
                  className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)]"
                >
                  {takeoff.cementBags50Kg} bags
                </div>
                <div className="font-mono-tech text-[10px] tabular-nums text-[var(--cep-text-muted)]">
                  {takeoff.cementKg.toLocaleString('en-US')} kg · {takeoff.gradeSpec.ratioLabel}
                </div>
              </div>

              <div className="px-3 py-2 border-r border-b lg:border-b-0 border-[var(--cep-border-subtle)]">
                <div className="label-caps text-[var(--cep-text-muted)]">Fine Sand</div>
                <div className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)]">
                  {takeoff.sandM3} m³
                </div>
                <div className="font-mono-tech text-[10px] tabular-nums text-[var(--cep-text-muted)]">
                  {takeoff.sandTonnes} MT
                </div>
              </div>

              <div className="px-3 py-2 lg:border-r border-b sm:border-b-0 border-[var(--cep-border-subtle)]">
                <div className="label-caps text-[var(--cep-text-muted)]">Coarse Agg.</div>
                <div className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)]">
                  {takeoff.aggregateM3} m³
                </div>
                <div className="font-mono-tech text-[10px] tabular-nums text-[var(--cep-text-muted)]">
                  {takeoff.aggregateTonnes} MT
                </div>
              </div>

              <div className="px-3 py-2 border-r border-[var(--cep-border-subtle)]">
                <div className="label-caps text-[var(--cep-text-muted)]">Mix Water</div>
                <div className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-text)]">
                  {takeoff.waterLiters.toLocaleString('en-US')} L
                </div>
                <div className="font-mono-tech text-[10px] tabular-nums text-[var(--cep-text-muted)]">
                  w/c {takeoff.gradeSpec.waterCementRatio}
                </div>
              </div>

              <div className="px-3 py-2">
                <div className="label-caps text-[var(--cep-text-muted)]">Rebar Steel</div>
                <div
                  data-testid="takeoff-rebar-kg"
                  className="mt-0.5 font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-ok)]"
                >
                  {takeoff.rebarKg.toLocaleString('en-US')} kg
                </div>
                <div className="font-mono-tech text-[10px] tabular-nums text-[var(--cep-text-muted)]">
                  {takeoff.rebarTonnes} MT ({takeoff.steelRateKgPerM3} kg/m³)
                </div>
              </div>
            </div>
          )}

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-[11px] text-[var(--cep-text-muted)]">
              {saveFeedback ? (
                <span data-testid="takeoff-save-status" className="font-mono-tech text-[var(--cep-ok)]">
                  {saveFeedback}
                </span>
              ) : (
                <span>
                  Dry volume factor 1.54 · Steel 7,850 kg/m³ · Persists directly to IndexedDB project log
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!takeoff.valid}
                onClick={() => void handleCopyTakeoff()}
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] disabled:opacity-40 cursor-pointer"
              >
                {copiedTakeoff ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--cep-ok)]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Takeoff
                  </>
                )}
              </button>
              <button
                type="button"
                data-testid="save-takeoff-btn"
                disabled={!takeoff.valid || savingCalc || (!activeProject && projects.length === 0)}
                onClick={() => void handleSaveTakeoffToLog()}
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] disabled:opacity-40 cursor-pointer"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {savingCalc ? 'Saving…' : 'Save to Project Log'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: BAR BENDING SCHEDULE (BBS) */}
      {activeTab === 'bbs' ? (
        <BarBendingSchedulePanel
          targetProject={activeProject ?? projects.find((p) => p.status !== 'Archived') ?? null}
          onSaveCalculation={onSaveCalculation}
        />
      ) : null}

      {/* TAB 4: STRUCTURAL BEAM SFD / BMD / DEFLECTION */}
      {activeTab === 'beam' ? (
        <BeamSfdBmdPanel
          targetProject={activeProject ?? projects.find((p) => p.status !== 'Archived') ?? null}
          onSaveCalculation={onSaveCalculation}
        />
      ) : null}

      {/* TAB 5: CROSS-MODULE ENGINEERING RISK & COMPLIANCE REGISTER */}
      {activeTab === 'risks' ? (
        <div data-testid="pro-risks-panel">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)] text-[11.5px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tech tabular-nums">
              <span className="text-[var(--cep-err)] font-semibold">
                {riskSummary.criticalCount} Critical
              </span>
              <span className="text-[var(--cep-warn)] font-semibold">
                {riskSummary.highCount} High
              </span>
              <span className="text-[var(--cep-vector)] font-semibold">
                {riskSummary.mediumCount} Medium
              </span>
            </div>
            <span className="font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-secondary)]">
              Identified Commercial Exposure:{' '}
              <strong className="text-[var(--cep-text)]">
                {formatCompactCurrency(riskSummary.totalFinancialExposure, riskSummary.currency)}
              </strong>
            </span>
          </div>

          {riskSummary.items.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12.5px] text-[var(--cep-ok)]">
              All BOQ rates, Variation Orders, Critical Path milestones, and QA/QC hold points are clear.
            </div>
          ) : (
            <div className="divide-y divide-[var(--cep-border-subtle)]">
              {riskSummary.items.map((item) => (
                <div
                  key={item.id}
                  data-testid={`risk-row-${item.id}`}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 hover:bg-[var(--cep-surface-alt)] transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <AlertTriangle
                      className="h-4 w-4 mt-0.5 shrink-0"
                      style={{ color: severityColor(item.severity) }}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span
                          className="font-mono-tech text-[10.5px] font-bold uppercase tracking-wider"
                          style={{ color: severityColor(item.severity) }}
                        >
                          {item.severity}
                        </span>
                        <span className="text-[10.5px] text-[var(--cep-text-muted)]">
                          · {item.category}
                        </span>
                      </div>
                      <p className="text-[12.5px] font-medium text-[var(--cep-text)] mt-0.5">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-[var(--cep-text-muted)]">{item.detail}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {item.exposureAmount > 0 ? (
                      <div className="text-right">
                        <div className="text-[10px] text-[var(--cep-text-muted)]">Exposure</div>
                        <div className="font-mono-tech text-[12px] font-semibold tabular-nums text-[var(--cep-text)]">
                          {formatCompactCurrency(item.exposureAmount, riskSummary.currency)}
                        </div>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onNavigateModule(item.targetModule)}
                      className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1 text-[11px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] whitespace-nowrap cursor-pointer"
                    >
                      {item.actionLabel}
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
