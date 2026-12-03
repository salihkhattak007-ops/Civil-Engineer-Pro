import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Download } from 'lucide-react';
import {
  analyzeStructuralBeam,
  buildBeamStationsCsv,
  type BeamSupportType,
} from '../../services/beamDiagramEngine';
import type { CalculationRecord, ProjectRecord } from '../../types/domain';

interface BeamSfdBmdPanelProps {
  targetProject: ProjectRecord | null;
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

const SUPPORT_OPTIONS: Array<{ id: BeamSupportType; label: string }> = [
  { id: 'simply_supported', label: 'Simply Supported' },
  { id: 'cantilever', label: 'Cantilever (Fixed-Free)' },
  { id: 'fixed_fixed', label: 'Fixed-Fixed' },
];

export function BeamSfdBmdPanel({
  targetProject,
  onSaveCalculation,
}: BeamSfdBmdPanelProps) {
  const [supportType, setSupportType] = useState<BeamSupportType>('simply_supported');
  const [spanM, setSpanM] = useState<number>(8);
  const [udlKnPerM, setUdlKnPerM] = useState<number>(22);
  const [pointLoadKn, setPointLoadKn] = useState<number>(45);
  const [pointLoadRatio, setPointLoadRatio] = useState<number>(0.5);
  const [widthMm, setWidthMm] = useState<number>(350);
  const [depthMm, setDepthMm] = useState<number>(650);
  const [fcMpa, setFcMpa] = useState<number>(28);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const pointLoadPosM = Math.round(spanM * pointLoadRatio * 100) / 100;

  const result = useMemo(
    () =>
      analyzeStructuralBeam({
        supportType,
        spanM,
        udlKnPerM,
        pointLoadKn,
        pointLoadPosM,
        widthMm,
        depthMm,
        fcMpa,
        stations: 120,
      }),
    [supportType, spanM, udlKnPerM, pointLoadKn, pointLoadPosM, widthMm, depthMm, fcMpa]
  );

  // SVG Layout Geometry
  const svgW = 760;
  const svgH = 296;
  const padL = 54;
  const padR = 26;
  const plotW = svgW - padL - padR;

  const loadY = 48;
  const sfdZeroY = 128;
  const sfdAmp = 34;
  const bmdZeroY = 228;
  const bmdAmp = 42;

  const xToPx = (xM: number) => padL + (xM / Math.max(0.1, spanM)) * plotW;

  const sfdScale = useMemo(() => {
    if (!result.valid || result.points.length === 0) return 1;
    const peak = Math.max(
      1,
      ...result.points.map((p) => Math.abs(p.shearKn)),
      Math.abs(result.reactionLeftKn),
      Math.abs(result.reactionRightKn)
    );
    return sfdAmp / peak;
  }, [result]);

  const bmdScale = useMemo(() => {
    if (!result.valid || result.points.length === 0) return 1;
    const peak = Math.max(1, ...result.points.map((p) => Math.abs(p.momentKnM)));
    return bmdAmp / peak;
  }, [result]);

  const deflScale = useMemo(() => {
    if (!result.valid || result.maxDeflectionMm <= 0) return 0;
    return 32 / result.maxDeflectionMm;
  }, [result]);

  const sfdPath = useMemo(() => {
    if (!result.valid || result.points.length === 0) return { line: '', area: '' };
    const xAt = (xM: number) => padL + (xM / Math.max(0.1, spanM)) * plotW;
    const pts = result.points.map(
      (p) => `${xAt(p.xM).toFixed(1)},${(sfdZeroY - p.shearKn * sfdScale).toFixed(1)}`
    );
    const firstX = xAt(0).toFixed(1);
    const lastX = xAt(spanM).toFixed(1);
    return {
      line: `M ${pts.join(' L ')}`,
      area: `M ${firstX},${sfdZeroY} L ${pts.join(' L ')} L ${lastX},${sfdZeroY} Z`,
    };
  }, [result, spanM, sfdScale, plotW]);

  const bmdPath = useMemo(() => {
    if (!result.valid || result.points.length === 0) return { line: '', area: '', defl: '' };
    const xAt = (xM: number) => padL + (xM / Math.max(0.1, spanM)) * plotW;
    // Structural convention: Positive sagging moment plotted downward below baseline
    const pts = result.points.map(
      (p) => `${xAt(p.xM).toFixed(1)},${(bmdZeroY + p.momentKnM * bmdScale).toFixed(1)}`
    );
    const deflPts = result.points.map(
      (p) => `${xAt(p.xM).toFixed(1)},${(bmdZeroY + p.deflectionMm * deflScale).toFixed(1)}`
    );
    const firstX = xAt(0).toFixed(1);
    const lastX = xAt(spanM).toFixed(1);
    return {
      line: `M ${pts.join(' L ')}`,
      area: `M ${firstX},${bmdZeroY} L ${pts.join(' L ')} L ${lastX},${bmdZeroY} Z`,
      defl: `M ${deflPts.join(' L ')}`,
    };
  }, [result, spanM, bmdScale, deflScale, plotW]);

  const activeStation =
    result.valid && result.points.length > 0
      ? result.points[
          scrubIdx !== null
            ? Math.max(0, Math.min(result.points.length - 1, scrubIdx))
            : Math.floor(result.points.length / 2)
        ]
      : null;

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!result.valid || result.points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * svgW;
    const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
    setScrubIdx(Math.round(ratio * (result.points.length - 1)));
  };

  const handleExportCsv = () => {
    if (!result.valid) return;
    const code = targetProject?.code ?? 'PORTFOLIO';
    const csv = buildBeamStationsCsv(result, code);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `CEP-BEAM-SFD-BMD-${code}-${stamp}.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setStatusNotice(`Exported ${filename} (${result.points.length} stations)`);
  };

  const handleSaveToLog = async () => {
    if (!result.valid || !targetProject) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      const label = SUPPORT_OPTIONS.find((s) => s.id === supportType)?.label ?? supportType;
      await onSaveCalculation({
        projectId: targetProject.id,
        module: 'Structural',
        title: `Beam SFD/BMD Analysis (${label}, L=${spanM}m)`,
        code: `${targetProject.designCode} · Euler-Bernoulli`,
        inputs: {
          supportType: label,
          spanM: `${spanM} m`,
          udl: `${udlKnPerM} kN/m`,
          pointLoad: `${pointLoadKn} kN @ ${pointLoadPosM} m`,
          section: `${widthMm} × ${depthMm} mm (f'c ${fcMpa} MPa)`,
        },
        results: {
          reactions: `RA=${result.reactionLeftKn} kN, RB=${result.reactionRightKn} kN`,
          maxShear: `${Math.abs(result.maxShearKn)} kN @ x=${result.maxShearXM} m`,
          maxPosMoment: `${result.maxPosMomentKnM} kN·m @ x=${result.maxPosMomentXM} m`,
          maxNegMoment: `${result.maxNegMomentKnM} kN·m @ x=${result.maxNegMomentXM} m`,
          maxDeflection: `${result.maxDeflectionMm} mm (${result.deflectionRatioLabel} — ${
            result.serviceabilityPass ? 'PASS' : 'FAIL'
          })`,
        },
        status: result.serviceabilityPass ? 'Verified' : 'Draft',
      });
      setStatusNotice(`Saved Beam SFD/BMD analysis to ${targetProject.code} Calculations Log`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Failed to save structural analysis.');
    } finally {
      setSaving(false);
    }
  };

  const governingMoment = Math.max(
    Math.abs(result.maxPosMomentKnM),
    Math.abs(result.maxNegMomentKnM)
  );

  return (
    <div data-testid="pro-beam-panel" className="p-3.5 space-y-3">
      {/* Top Support Type + Engineering KPI Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Beam support boundary condition"
          className="flex flex-wrap items-center gap-1.5"
        >
          {SUPPORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`beam-support-${opt.id}`}
              aria-pressed={supportType === opt.id}
              onClick={() => setSupportType(opt.id)}
              className={`px-2.5 py-1 rounded-[4px] border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                supportType === opt.id
                  ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono-tech text-[11px] tabular-nums">
          <span className="text-[var(--cep-text-muted)]">
            EI = <strong className="text-[var(--cep-text)]">{result.eiKnM2.toLocaleString('en-US')} kN·m²</strong>
          </span>
          <span
            data-testid="beam-serviceability-badge"
            className="font-semibold"
            style={{ color: result.serviceabilityPass ? 'var(--cep-ok)' : 'var(--cep-err)' }}
          >
            Deflection {result.deflectionRatioLabel} ({result.serviceabilityPass ? 'PASS' : 'EXCEEDS LIMIT'})
          </span>
        </div>
      </div>

      {/* Main Split Grid: Left Controls (4 cols) + Right Live SFD/BMD/Deflection Diagrams (8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Interactive Structural Parameters */}
        <div className="lg:col-span-4 border border-[var(--cep-border)] rounded-[4px] bg-[var(--cep-surface-alt)] p-3 space-y-2.5">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <label htmlFor="beam-span-slider" className="text-[var(--cep-text-secondary)]">
                Span Length (L)
              </label>
              <span className="font-mono-tech font-semibold tabular-nums text-[var(--cep-vector)]">
                {spanM.toFixed(1)} m
              </span>
            </div>
            <input
              id="beam-span-slider"
              data-testid="beam-span-slider"
              type="range"
              min={2}
              max={20}
              step={0.5}
              value={spanM}
              onChange={(e) => setSpanM(Number(e.target.value))}
              className="w-full accent-[var(--cep-vector)] cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <label htmlFor="beam-udl-slider" className="text-[var(--cep-text-secondary)]">
                Distributed Load (w)
              </label>
              <span className="font-mono-tech font-semibold tabular-nums text-[var(--cep-text)]">
                {udlKnPerM} kN/m
              </span>
            </div>
            <input
              id="beam-udl-slider"
              data-testid="beam-udl-slider"
              type="range"
              min={0}
              max={120}
              step={2}
              value={udlKnPerM}
              onChange={(e) => setUdlKnPerM(Number(e.target.value))}
              className="w-full accent-[var(--cep-vector)] cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <label htmlFor="beam-point-slider" className="text-[var(--cep-text-secondary)]">
                Point Load (P) @ x = {pointLoadPosM.toFixed(2)} m
              </label>
              <span className="font-mono-tech font-semibold tabular-nums text-[var(--cep-warn)]">
                {pointLoadKn} kN
              </span>
            </div>
            <input
              id="beam-point-slider"
              data-testid="beam-point-slider"
              type="range"
              min={0}
              max={200}
              step={5}
              value={pointLoadKn}
              onChange={(e) => setPointLoadKn(Number(e.target.value))}
              className="w-full accent-[var(--cep-warn)] cursor-pointer"
            />
            <input
              aria-label="Point load position ratio along span"
              data-testid="beam-point-pos-slider"
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={pointLoadRatio}
              onChange={(e) => setPointLoadRatio(Number(e.target.value))}
              className="w-full accent-[var(--cep-vector)] cursor-pointer"
            />
          </div>

          {/* Section & Concrete Strength */}
          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--cep-border-subtle)]">
            <label className="block space-y-0.5">
              <span className="label-caps text-[var(--cep-text-muted)]">b (mm)</span>
              <input
                type="number"
                min={150}
                max={1200}
                step={25}
                value={widthMm}
                onChange={(e) => setWidthMm(Math.max(150, Number(e.target.value) || 300))}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 py-1 font-mono-tech text-[12px] tabular-nums text-[var(--cep-text)]"
              />
            </label>
            <label className="block space-y-0.5">
              <span className="label-caps text-[var(--cep-text-muted)]">h (mm)</span>
              <input
                type="number"
                min={200}
                max={2000}
                step={25}
                value={depthMm}
                onChange={(e) => setDepthMm(Math.max(200, Number(e.target.value) || 600))}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 py-1 font-mono-tech text-[12px] tabular-nums text-[var(--cep-text)]"
              />
            </label>
            <label className="block space-y-0.5">
              <span className="label-caps text-[var(--cep-text-muted)]">f&apos;c MPa</span>
              <input
                type="number"
                min={18}
                max={70}
                step={2}
                value={fcMpa}
                onChange={(e) => setFcMpa(Math.max(18, Math.min(70, Number(e.target.value) || 28)))}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 py-1 font-mono-tech text-[12px] tabular-nums text-[var(--cep-text)]"
              />
            </label>
          </div>

          {/* Key Governing Forces Grid */}
          <div className="grid grid-cols-2 border border-[var(--cep-border)] rounded-[4px] bg-[var(--cep-surface)] overflow-hidden">
            <div className="p-2 border-r border-b border-[var(--cep-border-subtle)]">
              <div className="label-caps text-[var(--cep-text-muted)]">Max Shear |V|</div>
              <div
                data-testid="beam-max-shear"
                className="font-mono-tech text-[13px] font-bold tabular-nums text-[var(--cep-vector)]"
              >
                {Math.abs(result.maxShearKn).toFixed(1)} kN
              </div>
            </div>
            <div className="p-2 border-b border-[var(--cep-border-subtle)]">
              <div className="label-caps text-[var(--cep-text-muted)]">Max Moment |M|</div>
              <div
                data-testid="beam-max-moment"
                className="font-mono-tech text-[13px] font-bold tabular-nums text-[var(--cep-warn)]"
              >
                {governingMoment.toFixed(1)} kN·m
              </div>
            </div>
            <div className="p-2 border-r border-[var(--cep-border-subtle)]">
              <div className="label-caps text-[var(--cep-text-muted)]">Max Deflection</div>
              <div
                data-testid="beam-max-deflection"
                className="font-mono-tech text-[13px] font-bold tabular-nums"
                style={{ color: result.serviceabilityPass ? 'var(--cep-ok)' : 'var(--cep-err)' }}
              >
                {result.maxDeflectionMm.toFixed(2)} mm
              </div>
            </div>
            <div className="p-2">
              <div className="label-caps text-[var(--cep-text-muted)] whitespace-nowrap">Reactions RA / RB</div>
              <div className="font-mono-tech text-[11.5px] font-semibold tabular-nums text-[var(--cep-text)]">
                {result.reactionLeftKn.toFixed(0)} / {result.reactionRightKn.toFixed(0)} kN
              </div>
            </div>
          </div>
        </div>

        {/* Live Interactive 3-Band Engineering Diagram (Load + SFD + BMD & Deflection) */}
        <div className="lg:col-span-8 flex flex-col border border-[var(--cep-border)] rounded-[4px] bg-[var(--cep-bg)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 py-1.5 font-mono-tech text-[10.5px] tabular-nums">
            {activeStation ? (
              <span data-testid="beam-scrub-readout" className="text-[var(--cep-text)]">
                x = <strong>{activeStation.xM.toFixed(2)} m</strong> · V ={' '}
                <strong className="text-[var(--cep-vector)]">
                  {activeStation.shearKn >= 0 ? '+' : ''}
                  {activeStation.shearKn.toFixed(1)} kN
                </strong>{' '}
                · M ={' '}
                <strong className="text-[var(--cep-warn)]">
                  {activeStation.momentKnM >= 0 ? '+' : ''}
                  {activeStation.momentKnM.toFixed(1)} kN·m
                </strong>{' '}
                · δ ={' '}
                <strong className="text-[var(--cep-ok)]">
                  {activeStation.deflectionMm.toFixed(2)} mm
                </strong>
              </span>
            ) : null}
            <span className="text-[var(--cep-text-muted)]">Hover or drag to scrub station</span>
          </div>

          <div className="flex-1 p-2">
            <svg
              data-testid="beam-sfd-bmd-svg"
              viewBox={`0 0 ${svgW} ${svgH}`}
              onPointerMove={handleSvgPointerMove}
              onPointerLeave={() => setScrubIdx(null)}
              className="w-full h-auto block select-none cursor-crosshair"
              role="img"
              aria-label="Interactive Shear Force, Bending Moment, and Deflection Diagram"
            >
              {/* BAND 1: LOADING SCHEMATIC */}
              <text x="10" y={loadY + 4} fill="var(--cep-text-muted)" fontSize="9.5" fontFamily="var(--font-mono)">
                LOAD
              </text>

              {/* UDL distributed arrows */}
              {udlKnPerM > 0 ? (
                <g opacity="0.7">
                  <line
                    x1={xToPx(0)}
                    y1={loadY - 22}
                    x2={xToPx(spanM)}
                    y2={loadY - 22}
                    stroke="var(--cep-vector)"
                    strokeWidth="1.25"
                  />
                  {Array.from({ length: 13 }).map((_, idx) => {
                    const x = xToPx((spanM * idx) / 12);
                    return (
                      <g key={idx}>
                        <line
                          x1={x}
                          y1={loadY - 22}
                          x2={x}
                          y2={loadY - 4}
                          stroke="var(--cep-vector)"
                          strokeWidth="1"
                        />
                        <polygon
                          points={`${x},${loadY - 3} ${x - 2.5},${loadY - 8} ${x + 2.5},${loadY - 8}`}
                          fill="var(--cep-vector)"
                        />
                      </g>
                    );
                  })}
                  <text
                    x={xToPx(spanM * 0.14)}
                    y={loadY - 26}
                    fill="var(--cep-vector)"
                    fontSize="9.5"
                    fontFamily="var(--font-mono)"
                  >
                    w = {udlKnPerM} kN/m
                  </text>
                </g>
              ) : null}

              {/* Point Load P Arrow */}
              {pointLoadKn > 0 ? (
                <g>
                  <line
                    x1={xToPx(pointLoadPosM)}
                    y1={loadY - 36}
                    x2={xToPx(pointLoadPosM)}
                    y2={loadY - 4}
                    stroke="var(--cep-warn)"
                    strokeWidth="2.5"
                  />
                  <polygon
                    points={`${xToPx(pointLoadPosM)},${loadY - 2} ${xToPx(pointLoadPosM) - 5},${loadY - 11} ${xToPx(pointLoadPosM) + 5},${loadY - 11}`}
                    fill="var(--cep-warn)"
                  />
                  <text
                    x={Math.min(svgW - 76, Math.max(padL + 10, xToPx(pointLoadPosM) + 7))}
                    y={loadY - 27}
                    fill="var(--cep-warn)"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                  >
                    P = {pointLoadKn} kN
                  </text>
                </g>
              ) : null}

              {/* Beam Element Member Bar */}
              <line
                x1={xToPx(0)}
                y1={loadY}
                x2={xToPx(spanM)}
                y2={loadY}
                stroke="var(--cep-text)"
                strokeWidth="4"
                strokeLinecap="round"
              />

              {/* Left Support Symbol */}
              {supportType === 'simply_supported' ? (
                <polygon
                  points={`${xToPx(0)},${loadY + 2} ${xToPx(0) - 8},${loadY + 15} ${xToPx(0) + 8},${loadY + 15}`}
                  fill="none"
                  stroke="var(--cep-ok)"
                  strokeWidth="1.5"
                />
              ) : (
                <rect
                  x={xToPx(0) - 7}
                  y={loadY - 14}
                  width="7"
                  height="28"
                  fill="var(--cep-surface-elevated)"
                  stroke="var(--cep-ok)"
                  strokeWidth="1.5"
                />
              )}

              {/* Right Support Symbol */}
              {supportType === 'simply_supported' ? (
                <g>
                  <circle cx={xToPx(spanM)} cy={loadY + 8} r="6" fill="none" stroke="var(--cep-ok)" strokeWidth="1.5" />
                  <line
                    x1={xToPx(spanM) - 9}
                    y1={loadY + 15}
                    x2={xToPx(spanM) + 9}
                    y2={loadY + 15}
                    stroke="var(--cep-ok)"
                    strokeWidth="1.5"
                  />
                </g>
              ) : supportType === 'fixed_fixed' ? (
                <rect
                  x={xToPx(spanM)}
                  y={loadY - 14}
                  width="7"
                  height="28"
                  fill="var(--cep-surface-elevated)"
                  stroke="var(--cep-ok)"
                  strokeWidth="1.5"
                />
              ) : null}

              {/* BAND 2: SHEAR FORCE DIAGRAM (SFD) */}
              <text x="10" y={sfdZeroY - 8} fill="var(--cep-vector)" fontSize="9.5" fontWeight="700" fontFamily="var(--font-mono)">
                SFD
              </text>
              <text x="10" y={sfdZeroY + 5} fill="var(--cep-text-muted)" fontSize="8.5" fontFamily="var(--font-mono)">
                (kN)
              </text>
              <line
                x1={padL}
                y1={sfdZeroY}
                x2={svgW - padR}
                y2={sfdZeroY}
                stroke="var(--cep-border)"
                strokeDasharray="3 3"
              />
              <path d={sfdPath.area} fill="var(--cep-vector)" fillOpacity="0.18" />
              <path d={sfdPath.line} fill="none" stroke="var(--cep-vector)" strokeWidth="2" />

              {/* BAND 3: BENDING MOMENT DIAGRAM (BMD) + ELASTIC DEFLECTION */}
              <text x="10" y={bmdZeroY - 8} fill="var(--cep-warn)" fontSize="9.5" fontWeight="700" fontFamily="var(--font-mono)">
                BMD
              </text>
              <text x="10" y={bmdZeroY + 5} fill="var(--cep-text-muted)" fontSize="8.5" fontFamily="var(--font-mono)">
                kN·m
              </text>
              <text x="10" y={bmdZeroY + 18} fill="var(--cep-ok)" fontSize="8.5" fontFamily="var(--font-mono)">
                -- δ
              </text>
              <line
                x1={padL}
                y1={bmdZeroY}
                x2={svgW - padR}
                y2={bmdZeroY}
                stroke="var(--cep-border)"
                strokeDasharray="3 3"
              />
              <path d={bmdPath.area} fill="var(--cep-warn)" fillOpacity="0.16" />
              <path d={bmdPath.line} fill="none" stroke="var(--cep-warn)" strokeWidth="2" />
              <path
                d={bmdPath.defl}
                fill="none"
                stroke="var(--cep-ok)"
                strokeWidth="1.75"
                strokeDasharray="5 3"
              />

              {/* Interactive Scrubbing Crosshair */}
              {activeStation ? (
                <g pointerEvents="none">
                  <line
                    x1={xToPx(activeStation.xM)}
                    y1={16}
                    x2={xToPx(activeStation.xM)}
                    y2={svgH - 12}
                    stroke="var(--cep-text-muted)"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={xToPx(activeStation.xM)}
                    cy={sfdZeroY - activeStation.shearKn * sfdScale}
                    r="3.5"
                    fill="var(--cep-vector)"
                    stroke="var(--cep-bg)"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={xToPx(activeStation.xM)}
                    cy={bmdZeroY + activeStation.momentKnM * bmdScale}
                    r="3.5"
                    fill="var(--cep-warn)"
                    stroke="var(--cep-bg)"
                    strokeWidth="1.5"
                  />
                </g>
              ) : null}

              {/* Span Tick Footer */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
                <text
                  key={frac}
                  x={xToPx(spanM * frac)}
                  y={svgH - 2}
                  textAnchor="middle"
                  fill="var(--cep-text-muted)"
                  fontSize="9"
                  fontFamily="var(--font-mono)"
                >
                  {(spanM * frac).toFixed(1)}m
                </text>
              ))}
            </svg>
          </div>
        </div>
      </div>

      {/* Footer Export & Persistence Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--cep-border-subtle)]">
        <div className="text-[11px] font-mono-tech text-[var(--cep-text-muted)]">
          {statusNotice ? (
            <span data-testid="beam-status-notice" className="text-[var(--cep-ok)]">
              {statusNotice}
            </span>
          ) : (
            <span>
              ACI 318-19 Ec = {result.ecMpa.toLocaleString('en-US')} MPa · Allowable δ ={' '}
              {result.allowableDeflectionMm} mm
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="beam-export-csv-btn"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1 text-[11px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export Stations CSV
          </button>
          <button
            type="button"
            data-testid="beam-save-log-btn"
            disabled={!targetProject || saving}
            onClick={() => void handleSaveToLog()}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] cursor-pointer disabled:opacity-40"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            {saving ? 'Saving…' : 'Save Analysis to Log'}
          </button>
        </div>
      </div>
    </div>
  );
}
