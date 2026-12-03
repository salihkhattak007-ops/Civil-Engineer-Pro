import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  DensityDataTable,
  PropertyGridRow,
  StatusPill,
  type PillTone,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import {
  CONCRETE_MIX_SPECS,
  CUFT_TO_M3,
  FT_TO_M,
  M3_TO_CUFT,
  calculateConcreteMix,
  formatCalculationScalarMap,
  type ConcreteGrade,
} from '../../engineering/calculators';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { CalculationRecord, UnitSystem } from '../../types/domain';

function calcStatusTone(status: CalculationRecord['status']): PillTone {
  if (status === 'Verified') return 'ok';
  if (status === 'Warning') return 'warn';
  return 'neutral';
}

function syncTone(syncState: CalculationRecord['syncState']): PillTone {
  if (syncState === 'synced') return 'ok';
  if (syncState === 'conflict') return 'err';
  return 'warn';
}

export function CivilEngineeringWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCalculation,
    deleteCalculation,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const unitSystem: UnitSystem = snapshot?.settings.unitSystem ?? 'SI';
  const isImperial = unitSystem === 'Imperial';

  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [calcTitle, setCalcTitle] = useState('Footing Pad Concrete Batch Takeoff');
  const [inputMode, setInputMode] = useState<'dimensions' | 'volume'>('dimensions');
  const [prevUnitSystem, setPrevUnitSystem] = useState<UnitSystem>(unitSystem);
  const [lengthInput, setLengthInput] = useState(() => (isImperial ? '16.4' : '5'));
  const [widthInput, setWidthInput] = useState(() => (isImperial ? '13.12' : '4'));
  const [depthInput, setDepthInput] = useState(() => (isImperial ? '1.64' : '0.5'));
  const [directVolumeInput, setDirectVolumeInput] = useState(() =>
    isImperial ? '353.15' : '10'
  );
  const [grade, setGrade] = useState<ConcreteGrade>('M25');
  const [waterCementRatio, setWaterCementRatio] = useState('0.45');
  const [wastagePct, setWastagePct] = useState('5');

  if (prevUnitSystem !== unitSystem) {
    setPrevUnitSystem(unitSystem);
    const convertLen = (raw: string) => {
      const v = Number(raw);
      if (!Number.isFinite(v) || v <= 0) return raw;
      const converted = unitSystem === 'Imperial' ? v / FT_TO_M : v * FT_TO_M;
      return String(Math.round(converted * 100) / 100);
    };
    const convertVol = (raw: string) => {
      const v = Number(raw);
      if (!Number.isFinite(v) || v <= 0) return raw;
      const converted = unitSystem === 'Imperial' ? v * M3_TO_CUFT : v * CUFT_TO_M3;
      return String(Math.round(converted * 100) / 100);
    };
    setLengthInput((prev) => convertLen(prev));
    setWidthInput((prev) => convertLen(prev));
    setDepthInput((prev) => convertLen(prev));
    setDirectVolumeInput((prev) => convertVol(prev));
  }

  const [selectedCalcId, setSelectedCalcId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err' | 'warn';
    text: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalculationRecord | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const evaluation = useMemo(
    () =>
      calculateConcreteMix({
        unitSystem,
        mode: inputMode,
        length: Number(lengthInput),
        width: Number(widthInput),
        depth: Number(depthInput),
        directVolume: Number(directVolumeInput),
        grade,
        waterCementRatio: Number(waterCementRatio),
        wastagePct: Number(wastagePct),
      }),
    [
      depthInput,
      directVolumeInput,
      grade,
      inputMode,
      lengthInput,
      unitSystem,
      wastagePct,
      waterCementRatio,
      widthInput,
    ]
  );

  const projectCalculations = useMemo(() => {
    const allCalculations = snapshot?.calculations ?? [];
    return allCalculations
      .filter((c) => !targetProjectId || c.projectId === targetProjectId)
      .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  }, [snapshot?.calculations, targetProjectId]);

  const selectedCalc = useMemo(() => {
    if (selectedCalcId) {
      const found = projectCalculations.find((c) => c.id === selectedCalcId);
      if (found) return found;
    }
    return projectCalculations[0] ?? null;
  }, [projectCalculations, selectedCalcId]);

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const handleSaveCalculation = async () => {
    setStatusMessage(null);
    if (!targetProjectId) {
      setStatusMessage({ tone: 'err', text: 'Select a target project before saving.' });
      return;
    }
    if (!evaluation.ok || !evaluation.result) {
      setStatusMessage({
        tone: 'err',
        text: evaluation.errors.join(' ') || 'Fix invalid concrete inputs before saving.',
      });
      return;
    }
    const r = evaluation.result;
    setSaving(true);
    try {
      const savedInputs: Record<string, string | number> = isImperial
        ? {
            unitSystem: 'Imperial',
            mode: inputMode,
            grade,
            ratio: r.ratioLabel,
            ...(inputMode === 'dimensions'
              ? {
                  lengthFt: Number(lengthInput),
                  widthFt: Number(widthInput),
                  depthFt: Number(depthInput),
                }
              : {}),
            wetVolumeCuFt: r.wetVolumeCuFt,
            wetVolumeCuYd: r.wetVolumeCuYd,
            waterCementRatio: Number(waterCementRatio),
            wastagePct: Number(wastagePct),
          }
        : {
            unitSystem: 'SI',
            mode: inputMode,
            grade,
            ratio: r.ratioLabel,
            ...(inputMode === 'dimensions'
              ? {
                  lengthM: Number(lengthInput),
                  widthM: Number(widthInput),
                  depthM: Number(depthInput),
                }
              : {}),
            wetVolumeM3: r.wetVolumeM3,
            waterCementRatio: Number(waterCementRatio),
            wastagePct: Number(wastagePct),
          };

      const savedResults: Record<string, string | number> = isImperial
        ? {
            dryVolumeCuFt: r.dryVolumeCuFt,
            dryVolumeCuYd: r.dryVolumeCuYd,
            cementBags94Lb: r.cementBags94LbRounded,
            cementLb: r.cementLb,
            sandCuFt: r.sandVolumeCuFt,
            aggregateCuFt: r.aggregateVolumeCuFt,
            waterGallons: r.waterGallons,
          }
        : {
            dryVolumeM3: r.dryVolumeM3,
            cementBags: r.cementBagsRounded,
            cementKg: r.cementKg,
            sandM3: r.sandVolumeM3,
            aggregateM3: r.aggregateVolumeM3,
            waterLiters: r.waterLiters,
          };

      const saved = await createCalculation({
        projectId: targetProjectId,
        module: 'Civil',
        title: calcTitle.trim() || `${grade} Concrete Mix Quantity Sheet`,
        code: isImperial ? `ACI 318 (${grade} / ${CONCRETE_MIX_SPECS[grade].strengthPsi} psi)` : `IS 456 / ACI 318 (${grade})`,
        inputs: savedInputs,
        results: savedResults,
        status: evaluation.warnings.length > 0 ? 'Warning' : 'Draft',
      });
      setSelectedCalcId(saved.id);
      setStatusMessage({
        tone: 'ok',
        text: `Saved '${saved.title}' locally in IndexedDB.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save calculation.',
      });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setStatusMessage(null);
    try {
      await deleteCalculation(target.id);
      if (selectedCalcId === target.id) setSelectedCalcId(null);
      setStatusMessage({
        tone: 'ok',
        text: `Deleted calculation '${target.title}'.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete calculation.',
      });
    }
  };

  const columns: TableColumn<CalculationRecord>[] = [
    {
      key: 'module',
      header: 'Discipline',
      render: (row) => <span className="text-[var(--cep-vector)] whitespace-nowrap">{row.module}</span>,
    },
    {
      key: 'title',
      header: 'Calculation Sheet',
      render: (row) => (
        <span className="font-sans text-[12px] font-medium text-[var(--cep-text)] truncate block max-w-[240px] lg:max-w-[300px]">
          {row.title}
        </span>
      ),
    },
    {
      key: 'code',
      header: 'Code / Standard',
      render: (row) => <span className="whitespace-nowrap">{row.code}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusPill tone={calcStatusTone(row.status)}>{row.status}</StatusPill>,
    },
    {
      key: 'sync',
      header: 'Sync',
      render: (row) => (
        <StatusPill tone={syncTone(row.syncState)}>
          {row.syncState === 'synced' ? 'Synced' : row.syncState === 'conflict' ? 'Conflict' : 'Pending'}
        </StatusPill>
      ),
    },
    {
      key: 'del',
      header: 'Del',
      align: 'right',
      render: (row) =>
        canSave ? (
          <button
            type="button"
            aria-label={`Delete calculation ${row.title}`}
            onClick={(e) => {
              e.stopPropagation();
              setDeleteTarget(row);
            }}
            className="p-1 rounded-[3px] border border-[var(--cep-border)] hover:border-[var(--cep-err)] text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        ) : (
          '—'
        ),
    },
  ];

  const r = evaluation.result;

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      {/* Header Ribbon */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              03 · CIVIL ENGINEERING
            </span>
            <StatusPill tone="vector">
              {isImperial ? 'Imperial (ft · cu ft · lb · gal)' : 'SI (m · m³ · kg · L)'}
            </StatusPill>
            <StatusPill tone="ok">Local IndexedDB Mode</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Deterministic Concrete Mix &amp; Material Takeoff Engine
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            {isImperial
              ? 'Compute dry volume (cu ft / cu yd), 94 lb cement bags, sand, coarse aggregate, and mixing water (US gal) with explicit assumptions.'
              : 'Compute dry volume, 50 kg cement bags, sand, coarse aggregate, and mixing water with explicit assumptions.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canSave || saving || !evaluation.ok}
            onClick={() => void handleSaveCalculation()}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Calculation to Project'}
          </CommandButton>
        </div>
      </section>

      {statusMessage ? (
        <div
          className={`flex items-center justify-between gap-2 border px-3 py-2 rounded-[4px] text-[12px] ${
            statusMessage.tone === 'err'
              ? 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
              : statusMessage.tone === 'warn'
              ? 'border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]'
              : 'border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            aria-label="Dismiss calculation status message"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Calculator Inputs + Live Material Outputs */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        {/* Left Inputs Card */}
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5 min-w-0">
              <Calculator className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0" />
              Mix Parameters &amp; Geometry
            </span>
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)] whitespace-nowrap shrink-0">
              {isImperial
                ? CONCRETE_MIX_SPECS[grade].imperialLabel
                : CONCRETE_MIX_SPECS[grade].label}
            </span>
          </div>

          <div>
            <label htmlFor="calc-project-select" className="block label-caps text-[var(--cep-text-muted)] mb-1">
              Target Project
            </label>
            <select
              id="calc-project-select"
              value={targetProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="calc-sheet-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">
              Calculation Title
            </label>
            <input
              id="calc-sheet-title"
              type="text"
              value={calcTitle}
              onChange={(e) => setCalcTitle(e.target.value)}
              className="w-full h-8 px-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="calc-grade" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Concrete Grade
              </label>
              <select
                id="calc-grade"
                value={grade}
                onChange={(e) => setGrade(e.target.value as ConcreteGrade)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                {(Object.keys(CONCRETE_MIX_SPECS) as ConcreteGrade[]).map((g) => (
                  <option key={g} value={g}>
                    {isImperial
                      ? CONCRETE_MIX_SPECS[g].imperialLabel
                      : CONCRETE_MIX_SPECS[g].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="calc-input-mode" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Volume Input Mode
              </label>
              <select
                id="calc-input-mode"
                value={inputMode}
                onChange={(e) => setInputMode(e.target.value as 'dimensions' | 'volume')}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="dimensions">
                  {isImperial ? 'Dimensions (L × W × D in ft)' : 'Dimensions (L × W × D in m)'}
                </option>
                <option value="volume">
                  {isImperial ? 'Direct Wet Volume (cu ft)' : 'Direct Wet Volume (m³)'}
                </option>
              </select>
            </div>
          </div>

          {inputMode === 'dimensions' ? (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="calc-length" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                  {isImperial ? 'Length (ft)' : 'Length (m)'}
                </label>
                <input
                  id="calc-length"
                  type="number"
                  step="any"
                  value={lengthInput}
                  onChange={(e) => setLengthInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
              <div>
                <label htmlFor="calc-width" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                  {isImperial ? 'Width (ft)' : 'Width (m)'}
                </label>
                <input
                  id="calc-width"
                  type="number"
                  step="any"
                  value={widthInput}
                  onChange={(e) => setWidthInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
              <div>
                <label htmlFor="calc-depth" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                  {isImperial ? 'Depth (ft)' : 'Depth (m)'}
                </label>
                <input
                  id="calc-depth"
                  type="number"
                  step="any"
                  value={depthInput}
                  onChange={(e) => setDepthInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="calc-direct-vol" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                {isImperial ? 'Wet Concrete Volume (cu ft)' : 'Wet Concrete Volume (m³)'}
              </label>
              <input
                id="calc-direct-vol"
                type="number"
                step="any"
                value={directVolumeInput}
                onChange={(e) => setDirectVolumeInput(e.target.value)}
                className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="calc-wc" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                w/c Ratio
              </label>
              <input
                id="calc-wc"
                type="number"
                step="0.01"
                value={waterCementRatio}
                onChange={(e) => setWaterCementRatio(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="calc-wastage" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Wastage (%)
              </label>
              <input
                id="calc-wastage"
                type="number"
                step="0.5"
                value={wastagePct}
                onChange={(e) => setWastagePct(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          <p className="text-[11px] text-[var(--cep-text-muted)]">
            Application: {CONCRETE_MIX_SPECS[grade].typicalUse}
          </p>
        </div>

        {/* Right Computed Quantities & Formula Trace */}
        <div className="lg:col-span-7 flex flex-col gap-3 min-w-0">
          {!evaluation.ok ? (
            <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] p-3 rounded-[4px] text-[12px] text-[var(--cep-err)]">
              {evaluation.errors.join(' ')}
            </div>
          ) : r ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {isImperial ? (
                  <>
                    <ResultTile
                      label="Wet Volume"
                      value={`${r.wetVolumeCuFt} cu ft`}
                      sub={`${r.wetVolumeCuYd.toFixed(2)} cu yd · Net`}
                    />
                    <ResultTile
                      label="Dry Volume"
                      value={`${r.dryVolumeCuFt} cu ft`}
                      sub={`${r.dryVolumeCuYd.toFixed(2)} cu yd · ×${r.dryFactor}`}
                      accent="vector"
                    />
                    <ResultTile
                      label="Cement (94 lb)"
                      value={`${r.cementBags94LbRounded} bags`}
                      sub={`${Math.round(r.cementLb).toLocaleString()} lb (${r.cementBags94LbExact})`}
                      accent="ok"
                    />
                    <ResultTile
                      label="Fine Agg (Sand)"
                      value={`${r.sandVolumeCuFt} cu ft`}
                      sub={`${r.sandLb.toLocaleString()} lb · ${r.sandShortTons} t`}
                    />
                    <ResultTile
                      label="Coarse Aggregate"
                      value={`${r.aggregateVolumeCuFt} cu ft`}
                      sub={`${r.aggregateLb.toLocaleString()} lb · ${r.aggregateShortTons} t`}
                    />
                    <ResultTile
                      label="Mixing Water"
                      value={`${r.waterGallons} gal`}
                      sub={`w/c ${waterCementRatio} · US gal`}
                    />
                  </>
                ) : (
                  <>
                    <ResultTile label="Wet Volume" value={`${r.wetVolumeM3} m³`} sub="Net Pour" />
                    <ResultTile
                      label="Dry Volume"
                      value={`${r.dryVolumeM3} m³`}
                      sub={`Factor ${r.dryFactor}`}
                      accent="vector"
                    />
                    <ResultTile
                      label="Cement (50 kg)"
                      value={`${r.cementBagsRounded} bags`}
                      sub={`${r.cementKg} kg (${r.cementBagsExact} exact)`}
                      accent="ok"
                    />
                    <ResultTile
                      label="Fine Agg (Sand)"
                      value={`${r.sandVolumeM3} m³`}
                      sub={`${r.sandKg.toLocaleString()} kg`}
                    />
                    <ResultTile
                      label="Coarse Aggregate"
                      value={`${r.aggregateVolumeM3} m³`}
                      sub={`${r.aggregateKg.toLocaleString()} kg`}
                    />
                    <ResultTile
                      label="Mixing Water"
                      value={`${r.waterLiters} L`}
                      sub={`w/c ${waterCementRatio}`}
                    />
                  </>
                )}
              </div>

              {evaluation.warnings.length > 0 ? (
                <div className="border border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] px-3 py-2 rounded-[4px] text-[12px] text-[var(--cep-warn)] space-y-1">
                  {evaluation.warnings.map((w) => (
                    <div key={w} className="flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2">
                <div className="label-caps text-[var(--cep-text-muted)]">
                  Deterministic Derivation &amp; Assumptions
                </div>
                <div className="space-y-1 font-mono-tech text-[11px] text-[var(--cep-text)]">
                  {evaluation.formulaSteps.map((step) => (
                    <div key={step}>{step}</div>
                  ))}
                </div>
                <div className="border-t border-[var(--cep-border-subtle)] pt-2 space-y-1 text-[11px] text-[var(--cep-text-muted)]">
                  {evaluation.assumptions.map((a) => (
                    <div key={a} className="flex items-start gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cep-ok)] shrink-0 mt-0.5" />
                      <span>{a}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </section>

      {/* Full-Width Saved Calculations Table + Bottom Inspector */}
      <section className="flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between">
          <h2 className="label-caps text-[var(--cep-text-secondary)]">
            Saved Project Calculations ({projectCalculations.length})
          </h2>
        </div>

        <div className="w-full min-w-0">
          <DensityDataTable
            columns={columns}
            rows={projectCalculations}
            selectedId={selectedCalc?.id ?? null}
            onSelectRow={(row) => setSelectedCalcId(row.id)}
            emptyTitle="No saved calculations for this project"
            emptyDescription="Run the deterministic concrete mix calculator above and click Save Calculation to Project."
          />
        </div>

        <aside className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 py-1.5">
            <span className="label-caps text-[var(--cep-text)]">
              Saved Calculation Sheet Inspector
            </span>
            {selectedCalc && canSave ? (
              <CommandButton
                variant="destructive"
                size="sm"
                onClick={() => setDeleteTarget(selectedCalc)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Calculation
              </CommandButton>
            ) : null}
          </div>
          {selectedCalc ? (
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--cep-border-subtle)]">
              <div>
                <PropertyGridRow label="Title" value={selectedCalc.title} wrap mono={false} />
                <PropertyGridRow label="Standard" value={selectedCalc.code} />
                <PropertyGridRow
                  label="Inputs (Map)"
                  value={formatCalculationScalarMap(selectedCalc.inputs, unitSystem)}
                  wrap
                />
              </div>
              <div>
                <PropertyGridRow label="Status" value={selectedCalc.status} />
                <PropertyGridRow
                  label="Results (Map)"
                  value={formatCalculationScalarMap(selectedCalc.results, unitSystem)}
                  wrap
                />
                <PropertyGridRow
                  label="Sync State"
                  value={`${selectedCalc.syncState.toUpperCase()} (v${selectedCalc.version})`}
                />
              </div>
            </div>
          ) : (
            <div className="p-4 text-[12px] text-[var(--cep-text-muted)]">
              Select a calculation sheet row to inspect saved input and output maps.
            </div>
          )}
        </aside>
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Calculation Sheet"
        description={
          deleteTarget
            ? `Delete saved calculation '${deleteTarget.title}'? This removes it from IndexedDB and queues cloud deletion.`
            : ''
        }
        confirmLabel="Delete Calculation"
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function ResultTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: 'vector' | 'ok';
}) {
  const color =
    accent === 'vector'
      ? 'text-[var(--cep-vector)]'
      : accent === 'ok'
      ? 'text-[var(--cep-ok)]'
      : 'text-[var(--cep-text)]';
  return (
    <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
      <div className="label-caps text-[var(--cep-text-muted)] truncate">{label}</div>
      <div className={`font-mono-tech text-[17px] font-semibold tabular-nums mt-0.5 ${color}`}>
        {value}
      </div>
      <div className="font-mono-tech text-[11px] text-[var(--cep-text-unit)] truncate">{sub}</div>
    </div>
  );
}
