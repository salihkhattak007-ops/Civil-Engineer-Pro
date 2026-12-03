import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Layers,
  Save,
  X,
} from 'lucide-react';
import {
  CommandButton,
  PropertyGridRow,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { evaluateGeotechBearingAndSoil } from '../../engineering/infrastructure';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';

export function GeotechnicalWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCalculation,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [title, setTitle] = useState('Pier P4 Spread Footing Bearing Capacity');
  const [footingShape, setFootingShape] = useState<'strip' | 'square' | 'circular'>('square');
  const [widthM, setWidthM] = useState('3.2');
  const [depthM, setDepthM] = useState('2.0');
  const [unitWeight, setUnitWeight] = useState('18.5');
  const [cohesionKpa, setCohesionKpa] = useState('12');
  const [phiDeg, setPhiDeg] = useState('31');
  const [fos, setFos] = useState('3.0');
  const [passing200, setPassing200] = useState('38');
  const [llPct, setLlPct] = useState('32');
  const [plPct, setPlPct] = useState('20');

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const result = useMemo(
    () =>
      evaluateGeotechBearingAndSoil({
        footingShape,
        widthM: Number(widthM),
        depthM: Number(depthM),
        unitWeightKnM3: Number(unitWeight),
        cohesionKpa: Number(cohesionKpa),
        frictionAngleDeg: Number(phiDeg),
        factorOfSafety: Number(fos),
        passing200Pct: Number(passing200),
        liquidLimitPct: Number(llPct),
        plasticLimitPct: Number(plPct),
      }),
    [cohesionKpa, depthM, footingShape, fos, llPct, passing200, phiDeg, plPct, unitWeight, widthM]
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
        module: 'Geotech',
        title: title.trim() || 'Geotechnical Bearing Capacity Sheet',
        code: 'ASTM D2487 / Terzaghi-Meyerhof',
        inputs: {
          footingShape,
          widthM: Number(widthM),
          depthM: Number(depthM),
          cohesionKpa: Number(cohesionKpa),
          phiDeg: Number(phiDeg),
          fos: Number(fos),
        },
        results: {
          uscs: result.uscsSymbol,
          qUltKpa: result.qUltKpa,
          qAllowKpa: result.qAllowKpa,
          maxColumnLoadKn: result.columnMaxLoadKnPerMOrKn,
        },
        status: result.warnings.length > 0 ? 'Warning' : 'Verified',
      });
      setStatusMessage({
        tone: 'ok',
        text: `Saved geotech sheet '${saved.title}' locally in IndexedDB.`,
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
              12 · GEOTECHNICAL ENGINEERING
            </span>
            <StatusPill tone="vector">USCS: {result.uscsSymbol}</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            USCS Soil Classification &amp; Terzaghi Bearing Capacity Solver
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Classify borehole strata via Atterberg limits &amp; #200 sieve passing, and compute ultimate/allowable bearing pressure.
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
          <button type="button" aria-label="Dismiss geotech status message" onClick={() => setStatusMessage(null)} className="p-0.5 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5">
          <div className="label-caps text-[var(--cep-text)] flex items-center gap-1.5 border-b border-[var(--cep-border-subtle)] pb-2">
            <Layers className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            Footing &amp; Borehole Laboratory Parameters
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="geo-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">Project</label>
              <select
                id="geo-project"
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
              <label htmlFor="geo-shape" className="block label-caps text-[var(--cep-text-muted)] mb-1">Footing Type</label>
              <select
                id="geo-shape"
                value={footingShape}
                onChange={(e) => setFootingShape(e.target.value as 'strip' | 'square' | 'circular')}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="square">Square Footing (B × B)</option>
                <option value="strip">Continuous Strip (B)</option>
                <option value="circular">Circular Pad (Dia B)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="geo-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">Borehole / Footing Reference</label>
            <input id="geo-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="geo-b" className="block label-caps text-[var(--cep-text-muted)] mb-1">Width B (m)</label>
              <input id="geo-b" type="number" step="0.1" value={widthM} onChange={(e) => setWidthM(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-df" className="block label-caps text-[var(--cep-text-muted)] mb-1">Depth Df (m)</label>
              <input id="geo-df" type="number" step="0.1" value={depthM} onChange={(e) => setDepthM(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-fos" className="block label-caps text-[var(--cep-text-muted)] mb-1">Safety Factor</label>
              <input id="geo-fos" type="number" step="0.1" value={fos} onChange={(e) => setFos(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-gamma" className="block label-caps text-[var(--cep-text-muted)] mb-1">γ (kN/m³)</label>
              <input id="geo-gamma" type="number" step="0.5" value={unitWeight} onChange={(e) => setUnitWeight(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-c" className="block label-caps text-[var(--cep-text-muted)] mb-1">Cohesion c (kPa)</label>
              <input id="geo-c" type="number" step="1" value={cohesionKpa} onChange={(e) => setCohesionKpa(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-phi" className="block label-caps text-[var(--cep-text-muted)] mb-1">Friction φ (°)</label>
              <input id="geo-phi" type="number" step="1" value={phiDeg} onChange={(e) => setPhiDeg(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-p200" className="block label-caps text-[var(--cep-text-muted)] mb-1">Pass #200 (%)</label>
              <input id="geo-p200" type="number" step="1" value={passing200} onChange={(e) => setPassing200(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-ll" className="block label-caps text-[var(--cep-text-muted)] mb-1">LL (%)</label>
              <input id="geo-ll" type="number" step="1" value={llPct} onChange={(e) => setLlPct(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="geo-pl" className="block label-caps text-[var(--cep-text-muted)] mb-1">PL (%)</label>
              <input id="geo-pl" type="number" step="1" value={plPct} onChange={(e) => setPlPct(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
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
                  <div className="label-caps text-[var(--cep-text-muted)]">Ultimate q_ult</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-text)] tabular-nums">{result.qUltKpa} kPa</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Allowable q_allow</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-ok)] tabular-nums">{result.qAllowKpa} kPa</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Max Load</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-vector)] tabular-nums">
                    {result.columnMaxLoadKnPerMOrKn.toLocaleString()} {footingShape === 'strip' ? 'kN/m' : 'kN'}
                  </div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">USCS Class</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-warn)] tabular-nums">
                    {result.uscsSymbol} (PI={result.plasticityIndex})
                  </div>
                </div>
              </div>

              {result.warnings.length > 0 ? (
                <div className="border border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] px-3 py-2 rounded-[4px] text-[12px] text-[var(--cep-warn)] flex items-start gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{result.warnings.join(' ')}</span>
                </div>
              ) : null}

              <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2">
                <div className="label-caps text-[var(--cep-text)]">Footing Embedment &amp; Stress Bulb Schematic</div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] overflow-hidden">
                  <svg viewBox="0 0 580 185" className="w-full h-[175px] block" role="img" aria-label="Footing Stress Bulb Schematic">
                    <rect x="0" y="55" width="580" height="130" fill="rgba(120, 85, 58, 0.25)" />
                    <line x1="0" y1="55" x2="580" y2="55" stroke="#94A3B8" strokeWidth="1.5" />
                    <ellipse cx="290" cy="128" rx="115" ry="44" fill="rgba(0,180,216,0.12)" stroke="#00B4D8" strokeDasharray="4 3" />
                    <rect x="274" y="18" width="32" height="58" fill="#64748B" stroke="#E2E8F0" />
                    <rect x="215" y="76" width="150" height="22" fill="#94A3B8" stroke="#E2E8F0" />
                    <text x="20" y="45" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">NGL 0.00 m</text>
                    <text x="380" y="90" fill="#00B4D8" fontSize="10" fontFamily="JetBrains Mono, monospace">Df = {depthM} m · B = {widthM} m</text>
                    <text x="290" y="136" textAnchor="middle" fill="#E2E8F0" fontSize="11" fontFamily="JetBrains Mono, monospace">q_allow = {result.qAllowKpa} kPa</text>
                  </svg>
                </div>

                <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
                  <PropertyGridRow label="Soil Description" value={`${result.uscsSymbol} — ${result.uscsDescription}`} mono={false} />
                  <PropertyGridRow label="Bearing Factors" value={`Nc = ${result.nc} · Nq = ${result.nq} · Nγ = ${result.nGamma}`} />
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
