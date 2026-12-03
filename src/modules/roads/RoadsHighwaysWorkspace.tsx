import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Save,
  X,
} from 'lucide-react';
import {
  CommandButton,
  PropertyGridRow,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { analyzeHighwayGeometryAndPavement } from '../../engineering/infrastructure';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';

export function RoadsHighwaysWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCalculation,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [title, setTitle] = useState('Interchange Ramp A — Horizontal Curve & Pavement');
  const [designSpeedKmh, setDesignSpeedKmh] = useState('80');
  const [radiusM, setRadiusM] = useState('320');
  const [deflectionDeg, setDeflectionDeg] = useState('42');
  const [maxSuperPct, setMaxSuperPct] = useState('6');
  const [laneWidthM] = useState('3.65');
  const [cbrPct, setCbrPct] = useState('8');
  const [esalMillions, setEsalMillions] = useState('12');

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const result = useMemo(
    () =>
      analyzeHighwayGeometryAndPavement({
        designSpeedKmh: Number(designSpeedKmh),
        radiusM: Number(radiusM),
        deflectionAngleDeg: Number(deflectionDeg),
        maxSuperelevationPct: Number(maxSuperPct),
        laneWidthM: Number(laneWidthM),
        cbrPct: Number(cbrPct),
        trafficEsalMillions: Number(esalMillions),
      }),
    [cbrPct, deflectionDeg, designSpeedKmh, esalMillions, laneWidthM, maxSuperPct, radiusM]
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
        module: 'Roads',
        title: title.trim() || 'Highway Curve & Flexible Pavement',
        code: 'AASHTO Green Book / TRL RN31',
        inputs: {
          designSpeedKmh: Number(designSpeedKmh),
          radiusM: Number(radiusM),
          deflectionDeg: Number(deflectionDeg),
          cbrPct: Number(cbrPct),
          esalMillions: Number(esalMillions),
        },
        results: {
          tangentM: result.tangentLengthM,
          curveLengthM: result.curveLengthM,
          superelevationPct: result.requiredSuperelevationPct,
          totalPavementMm: result.totalPavementMm,
          layersMm: `${result.recommendedAsphaltMm}/${result.recommendedBaseMm}/${result.recommendedSubbaseMm}`,
        },
        status: result.warnings.length > 0 ? 'Warning' : 'Verified',
      });
      setStatusMessage({
        tone: 'ok',
        text: `Saved highway sheet '${saved.title}' locally in IndexedDB.`,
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

  // Horizontal curve schematic geometry inside 580x200 SVG
  const deltaRad = (Math.min(160, Math.max(5, Number(deflectionDeg) || 40)) * Math.PI) / 180;
  const half = deltaRad / 2;
  const piX = 290;
  const piY = 38;
  const arm = 190;
  const pcX = piX - arm * Math.cos(half * 0.55);
  const pcY = piY + arm * Math.sin(half * 0.55);
  const ptX = piX + arm * Math.cos(half * 0.55);
  const ptY = piY + arm * Math.sin(half * 0.55);

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              11 · ROADS &amp; HIGHWAYS
            </span>
            <StatusPill tone={result.warnings.length === 0 && result.ok ? 'ok' : 'warn'}>
              {result.ok ? `Lc = ${result.curveLengthM} m` : 'Check Inputs'}
            </StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Horizontal Curve Alignment, Superelevation &amp; Flexible Pavement Design
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Compute AASHTO circular curve elements (PC/PT, T, Lc, E, M), safe radius checks, and multi-layer asphalt pavement thicknesses.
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
          <button type="button" aria-label="Dismiss road status message" onClick={() => setStatusMessage(null)} className="p-0.5 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5">
          <div className="label-caps text-[var(--cep-text)] flex items-center gap-1.5 border-b border-[var(--cep-border-subtle)] pb-2">
            <Compass className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            Geometric Alignment &amp; Subgrade Inputs
          </div>

          <div>
            <label htmlFor="rd-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">Project</label>
            <select
              id="rd-project"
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
            <label htmlFor="rd-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">Corridor / Curve ID</label>
            <input
              id="rd-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="rd-speed" className="block label-caps text-[var(--cep-text-muted)] mb-1">Design Speed V (km/h)</label>
              <input id="rd-speed" type="number" value={designSpeedKmh} onChange={(e) => setDesignSpeedKmh(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="rd-radius" className="block label-caps text-[var(--cep-text-muted)] mb-1">Curve Radius R (m)</label>
              <input id="rd-radius" type="number" value={radiusM} onChange={(e) => setRadiusM(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="rd-delta" className="block label-caps text-[var(--cep-text-muted)] mb-1">Deflection Δ (°)</label>
              <input id="rd-delta" type="number" value={deflectionDeg} onChange={(e) => setDeflectionDeg(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="rd-emax" className="block label-caps text-[var(--cep-text-muted)] mb-1">Max Superelev. (%)</label>
              <input id="rd-emax" type="number" step="0.5" value={maxSuperPct} onChange={(e) => setMaxSuperPct(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="rd-cbr" className="block label-caps text-[var(--cep-text-muted)] mb-1">Subgrade CBR (%)</label>
              <input id="rd-cbr" type="number" step="0.5" value={cbrPct} onChange={(e) => setCbrPct(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="rd-esal" className="block label-caps text-[var(--cep-text-muted)] mb-1">Traffic (ESAL 10⁶)</label>
              <input id="rd-esal" type="number" step="0.5" value={esalMillions} onChange={(e) => setEsalMillions(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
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
                  <div className="label-caps text-[var(--cep-text-muted)]">Tangent (T)</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-vector)] tabular-nums">{result.tangentLengthM} m</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Curve Len (Lc)</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-text)] tabular-nums">{result.curveLengthM} m</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Superelev. (e)</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-ok)] tabular-nums">{result.requiredSuperelevationPct}%</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Total Pavement</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-warn)] tabular-nums">{result.totalPavementMm} mm</div>
                </div>
              </div>

              {result.warnings.length > 0 ? (
                <div className="border border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] px-3 py-2 rounded-[4px] text-[12px] text-[var(--cep-warn)] flex items-start gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{result.warnings.join(' ')}</span>
                </div>
              ) : (
                <div className="border border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] px-3 py-1.5 rounded-[4px] text-[12px] text-[var(--cep-ok)] flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Radius {radiusM} m exceeds AASHTO minimum {result.minSafeRadiusM} m for {designSpeedKmh} km/h.</span>
                </div>
              )}

              <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2">
                <div className="label-caps text-[var(--cep-text)]">Circular Curve &amp; Pavement Layer Schematic</div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] overflow-hidden">
                  <svg viewBox="0 0 580 185" className="w-full h-[180px] block" role="img" aria-label="Horizontal Highway Curve Schematic">
                    <line x1={pcX} y1={pcY} x2={piX} y2={piY} stroke="#64748B" strokeDasharray="4 3" strokeWidth="1.2" />
                    <line x1={piX} y1={piY} x2={ptX} y2={ptY} stroke="#64748B" strokeDasharray="4 3" strokeWidth="1.2" />
                    <path
                      d={`M ${pcX} ${pcY} Q ${piX} ${piY + 35} ${ptX} ${ptY}`}
                      fill="none"
                      stroke="#00B4D8"
                      strokeWidth="3"
                    />
                    <circle cx={piX} cy={piY} r="4" fill="#F59E0B" />
                    <circle cx={pcX} cy={pcY} r="4" fill="#00B4D8" />
                    <circle cx={ptX} cy={ptY} r="4" fill="#00B4D8" />
                    <text x={piX + 8} y={piY + 4} fill="#F59E0B" fontSize="10" fontFamily="JetBrains Mono, monospace">PI (Δ={deflectionDeg}°)</text>
                    <text x={pcX - 18} y={pcY + 16} fill="#E2E8F0" fontSize="10" fontFamily="JetBrains Mono, monospace">PC</text>
                    <text x={ptX + 6} y={ptY + 16} fill="#E2E8F0" fontSize="10" fontFamily="JetBrains Mono, monospace">PT</text>
                  </svg>
                </div>

                <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
                  <PropertyGridRow label="External / Mid-Ordinate" value={`E = ${result.externalDistanceM} m · M = ${result.middleOrdinateM} m · Long Chord = ${result.chordLengthM} m`} />
                  <PropertyGridRow label="Recommended Pavement Layers" value={`Asphalt ${result.recommendedAsphaltMm} mm · Granular Base ${result.recommendedBaseMm} mm · Subbase ${result.recommendedSubbaseMm} mm`} />
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
