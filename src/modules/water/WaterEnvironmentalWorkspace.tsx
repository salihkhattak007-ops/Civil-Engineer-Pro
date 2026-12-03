import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Save,
  X,
} from 'lucide-react';
import {
  CommandButton,
  PropertyGridRow,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { evaluateHydraulicsAndStormwater } from '../../engineering/infrastructure';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';

export function WaterEnvironmentalWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCalculation,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [title, setTitle] = useState('Swat Culvert Stormwater Trunk & Lift Pump');
  const [shape, setShape] = useState<'trapezoidal' | 'circular'>('trapezoidal');
  const [widthOrDiaM, setWidthOrDiaM] = useState('1.8');
  const [flowDepthM, setFlowDepthM] = useState('1.1');
  const [sideSlopeZ, setSideSlopeZ] = useState('1.5');
  const [slopePct, setSlopePct] = useState('0.45');
  const [manningN, setManningN] = useState('0.015');
  const [catchmentHa, setCatchmentHa] = useState('28');
  const [runoffC, setRunoffC] = useState('0.65');
  const [rainfallMmHr, setRainfallMmHr] = useState('65');
  const [pumpHeadM, setPumpHeadM] = useState('18');
  const [pumpEffPct] = useState('72');

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const result = useMemo(
    () =>
      evaluateHydraulicsAndStormwater({
        channelShape: shape,
        bottomWidthOrDiaM: Number(widthOrDiaM),
        flowDepthM: Number(flowDepthM),
        sideSlopeZ: Number(sideSlopeZ),
        slopePct: Number(slopePct),
        manningN: Number(manningN),
        catchmentAreaHa: Number(catchmentHa),
        runoffCoeffC: Number(runoffC),
        rainfallMmHr: Number(rainfallMmHr),
        pumpTotalHeadM: Number(pumpHeadM),
        pumpEfficiencyPct: Number(pumpEffPct),
      }),
    [catchmentHa, flowDepthM, manningN, pumpEffPct, pumpHeadM, rainfallMmHr, runoffC, shape, sideSlopeZ, slopePct, widthOrDiaM]
  );

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const handleSave = async () => {
    setStatusMessage(null);
    if (!targetProjectId || !result.ok) return;
    setSaving(true);
    try {
      const saved = await createCalculation({
        projectId: targetProjectId,
        module: 'Water',
        title: title.trim() || 'Hydraulics & Stormwater Sizing',
        code: 'Manning + Rational Method',
        inputs: {
          shape,
          widthOrDiaM: Number(widthOrDiaM),
          flowDepthM: Number(flowDepthM),
          slopePct: Number(slopePct),
          catchmentHa: Number(catchmentHa),
        },
        results: {
          velocityMs: result.velocityMs,
          channelQ_m3s: result.channelCapacityM3s,
          stormRunoff_m3s: result.stormRunoffM3s,
          pumpPowerKw: result.pumpPowerKw,
          status: result.capacityStatus,
        },
        status: result.capacityStatus === 'ADEQUATE' ? 'Verified' : 'Warning',
      });
      setStatusMessage({
        tone: 'ok',
        text: `Saved hydraulic sheet '${saved.title}' locally in IndexedDB.`,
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

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              13 · WATER &amp; ENVIRONMENTAL ENGINEERING
            </span>
            <StatusPill tone={result.capacityStatus === 'ADEQUATE' && result.ok ? 'ok' : 'err'}>
              {result.capacityStatus}
            </StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Manning Open-Channel / Pipe Hydraulics, Rational Runoff &amp; Pump Sizing
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Evaluate stormwater discharge capacity, self-cleansing velocities, and lift station shaft kW requirements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canSave || saving || !result.ok}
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
              : 'border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button type="button" aria-label="Dismiss water status message" onClick={() => setStatusMessage(null)} className="p-0.5 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5">
          <div className="label-caps text-[var(--cep-text)] flex items-center gap-1.5 border-b border-[var(--cep-border-subtle)] pb-2">
            <Droplets className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            Conduit, Catchment &amp; Pump Inputs
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="wat-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">Project</label>
              <select
                id="wat-project"
                value={targetProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="wat-shape" className="block label-caps text-[var(--cep-text-muted)] mb-1">Conduit Section</label>
              <select
                id="wat-shape"
                value={shape}
                onChange={(e) => setShape(e.target.value as 'trapezoidal' | 'circular')}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="trapezoidal">Trapezoidal Open Channel</option>
                <option value="circular">Circular Storm Sewer Pipe</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="wat-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">Hydraulic Sheet Title</label>
            <input id="wat-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="wat-b" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                {shape === 'circular' ? 'Pipe Dia (m)' : 'Base b (m)'}
              </label>
              <input id="wat-b" type="number" step="0.1" value={widthOrDiaM} onChange={(e) => setWidthOrDiaM(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="wat-y" className="block label-caps text-[var(--cep-text-muted)] mb-1">Depth y (m)</label>
              <input id="wat-y" type="number" step="0.05" value={flowDepthM} onChange={(e) => setFlowDepthM(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="wat-z" className="block label-caps text-[var(--cep-text-muted)] mb-1">Side Slope z</label>
              <input id="wat-z" type="number" step="0.1" disabled={shape === 'circular'} value={sideSlopeZ} onChange={(e) => setSideSlopeZ(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] disabled:opacity-50" />
            </div>
            <div>
              <label htmlFor="wat-s" className="block label-caps text-[var(--cep-text-muted)] mb-1">Slope S (%)</label>
              <input id="wat-s" type="number" step="0.05" value={slopePct} onChange={(e) => setSlopePct(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="wat-n" className="block label-caps text-[var(--cep-text-muted)] mb-1">Manning n</label>
              <input id="wat-n" type="number" step="0.001" value={manningN} onChange={(e) => setManningN(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="wat-area" className="block label-caps text-[var(--cep-text-muted)] mb-1">Catchment (ha)</label>
              <input id="wat-area" type="number" step="1" value={catchmentHa} onChange={(e) => setCatchmentHa(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="wat-c" className="block label-caps text-[var(--cep-text-muted)] mb-1">Runoff C</label>
              <input id="wat-c" type="number" step="0.05" value={runoffC} onChange={(e) => setRunoffC(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="wat-rain" className="block label-caps text-[var(--cep-text-muted)] mb-1">Rain (mm/hr)</label>
              <input id="wat-rain" type="number" step="5" value={rainfallMmHr} onChange={(e) => setRainfallMmHr(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="wat-head" className="block label-caps text-[var(--cep-text-muted)] mb-1">Pump Head (m)</label>
              <input id="wat-head" type="number" step="1" value={pumpHeadM} onChange={(e) => setPumpHeadM(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 flex flex-col gap-3 min-w-0">
          {!result.ok ? (
            <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] p-3 rounded-[4px] text-[12px] text-[var(--cep-err)]">
              {result.errors.join(' ')}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Channel Q_cap</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-vector)] tabular-nums">{result.channelCapacityM3s} m³/s</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Storm Runoff</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-warn)] tabular-nums">{result.stormRunoffM3s} m³/s</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Flow Velocity</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-ok)] tabular-nums">{result.velocityMs} m/s</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Pump Power</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-text)] tabular-nums">{result.pumpPowerKw} kW</div>
                </div>
              </div>

              {result.warnings.length > 0 ? (
                <div className="border border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] px-3 py-2 rounded-[4px] text-[12px] text-[var(--cep-warn)] space-y-1">
                  {result.warnings.map((w) => (
                    <div key={w} className="flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="border border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-ok)] flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Conduit Q = {result.channelCapacityM3s} m³/s satisfies Rational peak {result.stormRunoffM3s} m³/s at {result.velocityMs} m/s.</span>
                </div>
              )}

              <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2">
                <div className="label-caps text-[var(--cep-text)]">Wetted Cross-Section &amp; Hydraulic Radius</div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] overflow-hidden">
                  <svg viewBox="0 0 580 170" className="w-full h-[165px] block" role="img" aria-label="Hydraulic Cross Section">
                    {shape === 'trapezoidal' ? (
                      <>
                        <polygon points="150,35 430,35 360,135 220,135" fill="rgba(0,180,216,0.16)" stroke="#94A3B8" strokeWidth="2" />
                        <line x1="175" y1="70" x2="405" y2="70" stroke="#00B4D8" strokeWidth="2" strokeDasharray="5 3" />
                      </>
                    ) : (
                      <>
                        <circle cx="290" cy="85" r="56" fill="rgba(0,180,216,0.14)" stroke="#94A3B8" strokeWidth="2" />
                        <line x1="238" y1="78" x2="342" y2="78" stroke="#00B4D8" strokeWidth="2" strokeDasharray="5 3" />
                      </>
                    )}
                    <text x="290" y="156" textAnchor="middle" fill="#E2E8F0" fontSize="11" fontFamily="JetBrains Mono, monospace">
                      A = {result.flowAreaM2} m² · P = {result.wettedPerimeterM} m · R = {result.hydraulicRadiusM} m
                    </text>
                  </svg>
                </div>

                <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
                  <PropertyGridRow label="Manning Section" value={`Area ${result.flowAreaM2} m² · Wetted Perimeter ${result.wettedPerimeterM} m · R = ${result.hydraulicRadiusM} m`} />
                  <PropertyGridRow label="Pump Efficiency" value={`${pumpEffPct}% @ Total Head ${pumpHeadM} m -> ${result.pumpPowerKw} kW shaft power`} />
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
