import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Ruler,
  Save,
  X,
} from 'lucide-react';
import {
  CommandButton,
  DensityDataTable,
  PropertyGridRow,
  StatusPill,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import {
  analyzeSimplySupportedRccBeam,
  type BbsRow,
} from '../../engineering/structural';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { DesignCode } from '../../types/domain';

export function StructuralEngineeringWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCalculation,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [title, setTitle] = useState('Main Frame Girder B-104 Flexure & Shear Design');
  const [designCode, setDesignCode] = useState<DesignCode>('ACI 318');
  const [spanM, setSpanM] = useState('7.5');
  const [widthMm, setWidthMm] = useState('350');
  const [depthMm, setDepthMm] = useState('650');
  const [coverMm, setCoverMm] = useState('40');
  const [fcMPa, setFcMPa] = useState('28');
  const [fyMPa, setFyMPa] = useState('420');
  const [deadLoad, setDeadLoad] = useState('24');
  const [liveLoad, setLiveLoad] = useState('18');
  const [mainBarDiaMm, setMainBarDiaMm] = useState('20');
  const [stirrupDiaMm, setStirrupDiaMm] = useState('10');

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err' | 'warn';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const analysis = useMemo(
    () =>
      analyzeSimplySupportedRccBeam({
        designCode,
        spanM: Number(spanM),
        widthMm: Number(widthMm),
        depthMm: Number(depthMm),
        coverMm: Number(coverMm),
        fcMPa: Number(fcMPa),
        fyMPa: Number(fyMPa),
        deadLoadKnPerM: Number(deadLoad),
        liveLoadKnPerM: Number(liveLoad),
        mainBarDiaMm: Number(mainBarDiaMm),
        stirrupDiaMm: Number(stirrupDiaMm),
      }),
    [coverMm, deadLoad, depthMm, designCode, fcMPa, fyMPa, liveLoad, mainBarDiaMm, spanM, stirrupDiaMm, widthMm]
  );

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const handleSave = async () => {
    setStatusMessage(null);
    if (!targetProjectId) {
      setStatusMessage({ tone: 'err', text: 'Select a target project before saving.' });
      return;
    }
    if (!analysis.ok) {
      setStatusMessage({ tone: 'err', text: analysis.errors.join(' ') });
      return;
    }
    setSaving(true);
    try {
      const saved = await createCalculation({
        projectId: targetProjectId,
        module: 'Structural',
        title: title.trim() || 'RCC Beam Design Calculation',
        code: designCode,
        inputs: {
          spanM: Number(spanM),
          sectionMm: `${widthMm}x${depthMm}`,
          fcMPa: Number(fcMPa),
          fyMPa: Number(fyMPa),
          wuKnPerM: analysis.factoredLoadKnPerM,
          edition: analysis.designBasis.edition,
        },
        results: {
          MuMaxKnm: analysis.maxMomentKnm,
          VuMaxKn: analysis.maxShearKn,
          resistanceLabel: analysis.designBasis.resistanceMomentLabel,
          phiMnKnm: analysis.phiMnKnm,
          neutralAxisRatio: analysis.designBasis.neutralAxisRatio,
          rebarProvided: `${analysis.barCount}Ø${mainBarDiaMm}`,
          stirrups: `Ø${stirrupDiaMm}@${analysis.stirrupSpacingMm}mm`,
          totalSteelKg: analysis.totalSteelKg,
          status: analysis.status,
        },
        status: analysis.status === 'PASS' ? 'Verified' : 'Warning',
      });
      setStatusMessage({
        tone: 'ok',
        text: `Saved structural sheet '${saved.title}' locally in IndexedDB.`,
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

  const bbsRows = analysis.bbs.map((row) => ({ ...row, id: row.mark }));

  const bbsColumns: TableColumn<BbsRow & { id: string }>[] = [
    { key: 'mark', header: 'Mark', render: (r) => <span className="text-[var(--cep-vector)]">{r.mark}</span> },
    { key: 'member', header: 'Bar Description', render: (r) => <span className="font-sans text-[12px]">{r.member}</span> },
    { key: 'dia', header: 'Dia (mm)', align: 'right', render: (r) => `Ø${r.barDiaMm}` },
    { key: 'count', header: 'Qty', align: 'right', render: (r) => r.count },
    { key: 'cut', header: 'Cut Len (m)', align: 'right', render: (r) => r.cutLengthM.toFixed(2) },
    { key: 'totLen', header: 'Total Len (m)', align: 'right', render: (r) => r.totalLengthM.toFixed(2) },
    { key: 'wt', header: 'Weight (kg)', align: 'right', render: (r) => r.totalWeightKg.toFixed(1) },
  ];

  // SVG paths for SFD & BMD
  const samples = analysis.diagramSamples;
  const maxV = Math.max(1, ...samples.map((s) => Math.abs(s.shearKn)));
  const maxM = Math.max(1, ...samples.map((s) => Math.abs(s.momentKnm)));
  const sfdPts = samples
    .map((s, i) => {
      const x = 32 + (i / 20) * 536;
      const y = 65 - (s.shearKn / maxV) * 45;
      return `${x},${y}`;
    })
    .join(' ');
  const bmdPts = samples
    .map((s, i) => {
      const x = 32 + (i / 20) * 536;
      const y = 140 + (s.momentKnm / maxM) * 65;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              07 · STRUCTURAL ENGINEERING
            </span>
            <StatusPill tone={analysis.status === 'PASS' ? 'ok' : 'err'}>
              {analysis.status === 'PASS' ? 'Design PASS' : 'Section Inadequate'}
            </StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Multi-Code RCC Member Design, SFD/BMD &amp; Bar Bending Schedule
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Singly reinforced flexural &amp; shear solver with live force diagrams and automated rebar tonnage schedule. For PE sign-off verification only.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canSave || saving || !analysis.ok}
            onClick={() => void handleSave()}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Calculation'}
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
            aria-label="Dismiss structural status message"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <Ruler className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              Beam Geometry, Loads &amp; Code
            </span>
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">{designCode}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="str-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Project
              </label>
              <select
                id="str-project"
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
              <label htmlFor="str-code" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Design Standard
              </label>
              <select
                id="str-code"
                value={designCode}
                onChange={(e) => setDesignCode(e.target.value as DesignCode)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="ACI 318">ACI 318-19 (1.2D + 1.6L)</option>
                <option value="Eurocode 2">EN 1992-1-1:2004 Eurocode 2 (1.35G + 1.5Q)</option>
                <option value="Pakistan Building Code">Pakistan Building Code (PBC-21 / ACI 318)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="str-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">
              Member Designation
            </label>
            <input
              id="str-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="str-span" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Span L (m)
              </label>
              <input
                id="str-span"
                type="number"
                step="0.1"
                value={spanM}
                onChange={(e) => setSpanM(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="str-b" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Width b (mm)
              </label>
              <input
                id="str-b"
                type="number"
                step="25"
                value={widthMm}
                onChange={(e) => setWidthMm(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="str-h" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Depth h (mm)
              </label>
              <input
                id="str-h"
                type="number"
                step="25"
                value={depthMm}
                onChange={(e) => setDepthMm(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="str-fc" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                {designCode === 'Eurocode 2' ? 'fck cyl (MPa)' : "f'c (MPa)"}
              </label>
              <input
                id="str-fc"
                type="number"
                step="1"
                value={fcMPa}
                onChange={(e) => setFcMPa(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="str-fy" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                fy (MPa)
              </label>
              <input
                id="str-fy"
                type="number"
                step="10"
                value={fyMPa}
                onChange={(e) => setFyMPa(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="str-cover" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Cover (mm)
              </label>
              <input
                id="str-cover"
                type="number"
                step="5"
                value={coverMm}
                onChange={(e) => setCoverMm(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label htmlFor="str-dl" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Dead (kN/m)
              </label>
              <input
                id="str-dl"
                type="number"
                step="0.5"
                value={deadLoad}
                onChange={(e) => setDeadLoad(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="str-ll" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Live (kN/m)
              </label>
              <input
                id="str-ll"
                type="number"
                step="0.5"
                value={liveLoad}
                onChange={(e) => setLiveLoad(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="str-bar" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Main Bar
              </label>
              <select
                id="str-bar"
                value={mainBarDiaMm}
                onChange={(e) => setMainBarDiaMm(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                {[12, 16, 20, 25, 28, 32].map((d) => (
                  <option key={d} value={d}>
                    Ø{d} mm
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="str-stirrup" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Stirrup
              </label>
              <select
                id="str-stirrup"
                value={stirrupDiaMm}
                onChange={(e) => setStirrupDiaMm(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                {[8, 10, 12].map((d) => (
                  <option key={d} value={d}>
                    Ø{d} mm
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Right SFD/BMD Plot + Structural Capacity */}
        <div className="lg:col-span-7 flex flex-col gap-3 min-w-0">
          {!analysis.ok ? (
            <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] p-3 rounded-[4px] text-[12px] text-[var(--cep-err)]">
              {analysis.errors.join(' ')}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">
                    {designCode === 'Eurocode 2' ? 'Factored MEd' : 'Factored Mu'}
                  </div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-vector)] tabular-nums">
                    {analysis.maxMomentKnm} kN·m
                  </div>
                  <div className="font-mono-tech text-[10px] text-[var(--cep-text-muted)]">
                    {analysis.designBasis.resistanceMomentLabel} = {analysis.phiMnKnm} kN·m
                  </div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">
                    {designCode === 'Eurocode 2' ? 'Factored VEd' : 'Factored Vu'}
                  </div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-warn)] tabular-nums">
                    {analysis.maxShearKn} kN
                  </div>
                  <div className="font-mono-tech text-[10px] text-[var(--cep-text-muted)]">
                    {analysis.designBasis.concreteShearLabel} = {analysis.phiVcKn} kN · Cap {analysis.designBasis.shearCapacityKn} kN
                  </div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Tension Rebar</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-ok)] tabular-nums">
                    {analysis.barCount}-Ø{mainBarDiaMm}
                  </div>
                  <div className="font-mono-tech text-[10px] text-[var(--cep-text-muted)]">
                    Ast = {analysis.providedAstMm2} mm²
                  </div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Stirrup / Steel</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-text)] tabular-nums">
                    Ø{stirrupDiaMm}@{analysis.stirrupSpacingMm}
                  </div>
                  <div className="font-mono-tech text-[10px] text-[var(--cep-text-muted)]">
                    Total {analysis.totalSteelKg} kg
                  </div>
                </div>
              </div>

              {analysis.warnings.length > 0 ? (
                <div className="border border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] px-3 py-2 rounded-[4px] text-[12px] text-[var(--cep-warn)] space-y-1">
                  {analysis.warnings.map((w) => (
                    <div key={w} className="flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="border border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-ok)] flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Flexure utilization {(analysis.flexureUtilization * 100).toFixed(1)}% · Shear utilization{' '}
                    {(analysis.shearUtilization * 100).toFixed(1)}% ({designCode} compliant).
                  </span>
                </div>
              )}

              <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="label-caps text-[var(--cep-text)]">
                    Shear Force Diagram (SFD) &amp; Bending Moment Diagram (BMD)
                  </span>
                  <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)]">
                    wu = {analysis.factoredLoadKnPerM} kN/m · d = {analysis.effectiveDepthMm} mm
                  </span>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] overflow-hidden">
                  <svg
                    viewBox="0 0 600 225"
                    className="w-full h-[210px] block"
                    role="img"
                    aria-label="Shear Force and Bending Moment Diagrams"
                  >
                    <line x1="32" y1="65" x2="568" y2="65" stroke="rgba(148,163,184,0.35)" strokeWidth="1" />
                    <polygon
                      fill="rgba(245, 158, 11, 0.22)"
                      stroke="#F59E0B"
                      strokeWidth="1.5"
                      points={`32,65 ${sfdPts} 568,65`}
                    />
                    <text x="36" y="16" fill="#F59E0B" fontSize="10" fontFamily="JetBrains Mono, monospace">
                      SFD (Vmax = ±{analysis.maxShearKn} kN)
                    </text>

                    <line x1="32" y1="140" x2="568" y2="140" stroke="rgba(148,163,184,0.35)" strokeWidth="1" />
                    <polygon
                      fill="rgba(0, 180, 216, 0.22)"
                      stroke="#00B4D8"
                      strokeWidth="1.5"
                      points={`32,140 ${bmdPts} 568,140`}
                    />
                    <text x="36" y="132" fill="#00B4D8" fontSize="10" fontFamily="JetBrains Mono, monospace">
                      BMD (Mmax = +{analysis.maxMomentKnm} kN·m @ midspan)
                    </text>
                  </svg>
                </div>

                <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
                  <PropertyGridRow label="Design Code Edition" value={analysis.designBasis.edition} mono={false} />
                  <PropertyGridRow label="Load Combination & Factors" value={analysis.designBasis.loadCombination} />
                  <PropertyGridRow label="Effective Depth (d) / Lever Arm (z)" value={`${analysis.effectiveDepthMm} mm / ${analysis.designBasis.leverArmMm} mm`} />
                  <PropertyGridRow
                    label={designCode === 'Eurocode 2' ? 'Neutral Axis (x/d)' : 'Neutral Axis (c/d)'}
                    value={`${analysis.designBasis.neutralAxisRatio} (limit ≤ ${analysis.designBasis.neutralAxisLimit})`}
                  />
                  <PropertyGridRow
                    label="Required vs Provided Ast"
                    value={`${analysis.requiredAstMm2} mm² req / ${analysis.providedAstMm2} mm² prov`}
                  />
                </div>
                <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/50 rounded-[4px] p-2.5 text-[11px] text-[var(--cep-text-muted)] space-y-1">
                  <div className="label-caps text-[var(--cep-text)]">Code Assumptions &amp; Scope Limits</div>
                  {analysis.designBasis.assumptions.map((a) => (
                    <div key={a}>• {a}</div>
                  ))}
                  {analysis.designBasis.limitations.map((l) => (
                    <div key={l} className="text-[var(--cep-warn)]">• Limit: {l}</div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="min-w-0">
        <div className="label-caps text-[var(--cep-text-secondary)] mb-1.5">
          Automated Bar Bending Schedule (BBS) — Total Rebar Tonnage: {analysis.totalSteelKg} kg
        </div>
        <DensityDataTable
          columns={bbsColumns}
          rows={bbsRows}
          emptyTitle="No BBS rows"
          emptyDescription="Enter valid beam dimensions above to generate the Bar Bending Schedule."
        />
      </section>
    </div>
  );
}
