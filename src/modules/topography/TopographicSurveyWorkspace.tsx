import React, { useMemo, useState } from 'react';
import {
  Download,
  Layers,
  Save,
  Upload,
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
  SAMPLE_TOPO_CSV,
  evaluateTopoSurfaceAndEarthworks,
  generateLandXmlSurface,
  generateTopoPointsDxf,
  parseTopoCsvText,
  type TopoPoint,
} from '../../engineering/topography';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';

function downloadTextFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function TopographicSurveyWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCalculation,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [rawCsv, setRawCsv] = useState(SAMPLE_TOPO_CSV);
  const [designRl, setDesignRl] = useState('341.00');
  const [gridRes, setGridRes] = useState('8');
  const [calcTitle, setCalcTitle] = useState('Interchange North Grading Cut/Fill DTM');
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err' | 'warn';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const parsed = useMemo(() => parseTopoCsvText(rawCsv), [rawCsv]);

  const evaluation = useMemo(
    () =>
      evaluateTopoSurfaceAndEarthworks({
        points: parsed.points,
        designElevationM: Number(designRl),
        gridCols: Number(gridRes),
        gridRows: Number(gridRes),
      }),
    [designRl, gridRes, parsed.points]
  );

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawCsv(reader.result);
        setStatusMessage({ tone: 'ok', text: `Loaded XYZ dataset from ${file.name}.` });
      }
    };
    reader.readAsText(file);
  };

  const handleSaveCalculation = async () => {
    setStatusMessage(null);
    if (!targetProjectId) {
      setStatusMessage({ tone: 'err', text: 'Select a target project before saving.' });
      return;
    }
    if (!evaluation.ok || !evaluation.bounds) {
      setStatusMessage({
        tone: 'err',
        text: evaluation.errors.join(' ') || 'Provide at least 3 valid XYZ points.',
      });
      return;
    }
    setSaving(true);
    try {
      const saved = await createCalculation({
        projectId: targetProjectId,
        module: 'Surveying',
        title: calcTitle.trim() || 'Topographic Cut/Fill Earthwork Balance',
        code: 'IDW DTM Grid / Civil 3D Exchange',
        inputs: {
          pointCount: evaluation.points.length,
          designElevationM: Number(designRl),
          gridResolution: `${evaluation.gridCols}x${evaluation.gridRows}`,
          surfaceAreaM2: evaluation.bounds.areaM2,
        },
        results: {
          cutVolumeM3: evaluation.cutVolumeM3,
          fillVolumeM3: evaluation.fillVolumeM3,
          netVolumeM3: evaluation.netVolumeM3,
          minElevM: evaluation.bounds.minZ,
          maxElevM: evaluation.bounds.maxZ,
        },
        status: 'Verified',
      });
      setStatusMessage({
        tone: 'ok',
        text: `Saved DTM earthwork sheet '${saved.title}' locally in IndexedDB.`,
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

  const pointColumns: TableColumn<TopoPoint>[] = [
    { key: 'id', header: 'Point', render: (r) => <span className="text-[var(--cep-vector)]">{r.id}</span> },
    { key: 'x', header: 'Easting (m)', align: 'right', render: (r) => r.x.toFixed(2) },
    { key: 'y', header: 'Northing (m)', align: 'right', render: (r) => r.y.toFixed(2) },
    { key: 'z', header: 'RL (m)', align: 'right', render: (r) => r.z.toFixed(3) },
    { key: 'code', header: 'Code', render: (r) => r.code ?? 'TOPO' },
  ];

  const b = evaluation.bounds;
  const maxCellDiff = Math.max(
    0.2,
    ...evaluation.cells.map((c) => Math.max(c.cutDepthM, c.fillDepthM))
  );

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              06 · TOPOGRAPHIC SURVEY &amp; TIN
            </span>
            <StatusPill tone="ok">Local IndexedDB Mode</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            DTM Surface Modeler, Contours &amp; Cut/Fill Earthworks
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Import Total Station XYZ/CSV coordinates, interpolate IDW elevation surfaces, compute cut/fill volumes, and export LandXML/DXF.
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
            aria-label="Dismiss topographic status message"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        {/* Left XYZ Dataset & Formation Controls */}
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              XYZ Survey Dataset &amp; Grading Plane
            </span>
            <label className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] hover:border-[var(--cep-vector)] cursor-pointer">
              <Upload className="h-3 w-3 text-[var(--cep-vector)]" />
              Import CSV/XYZ
              <input
                type="file"
                accept=".csv,.txt,.xyz"
                onChange={handleCsvUpload}
                className="sr-only"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="topo-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Target Project
              </label>
              <select
                id="topo-project"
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
              <label htmlFor="topo-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Surface Title
              </label>
              <input
                id="topo-title"
                type="text"
                value={calcTitle}
                onChange={(e) => setCalcTitle(e.target.value)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="topo-design-rl" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Target Formation RL (m)
              </label>
              <input
                id="topo-design-rl"
                type="number"
                step="0.05"
                value={designRl}
                onChange={(e) => setDesignRl(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="topo-grid-res" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                DTM Grid Cells (N×N)
              </label>
              <select
                id="topo-grid-res"
                value={gridRes}
                onChange={(e) => setGridRes(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="6">6 × 6 Cells</option>
                <option value="8">8 × 8 Cells</option>
                <option value="12">12 × 12 Cells</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="topo-raw-csv" className="label-caps text-[var(--cep-text-muted)]">
                XYZ Coordinates (Point, Easting, Northing, RL, Code)
              </label>
              <button
                type="button"
                onClick={() => setRawCsv(SAMPLE_TOPO_CSV)}
                className="text-[11px] text-[var(--cep-vector)] hover:underline cursor-pointer"
              >
                Load Sample Grid
              </button>
            </div>
            <textarea
              id="topo-raw-csv"
              rows={7}
              value={rawCsv}
              onChange={(e) => setRawCsv(e.target.value)}
              className="w-full p-2 font-mono-tech text-[11px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
            />
            {parsed.rejectedLines > 0 ? (
              <div className="text-[11px] text-[var(--cep-warn)] mt-1">
                Skipped {parsed.rejectedLines} malformed line(s). Valid XYZ points: {parsed.points.length}.
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <CommandButton
              variant="secondary"
              size="sm"
              disabled={!evaluation.ok}
              onClick={() =>
                downloadTextFile(
                  'surface-dtm.xml',
                  generateLandXmlSurface(calcTitle || 'CEP_Surface', evaluation.points),
                  'application/xml'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export LandXML
            </CommandButton>
            <CommandButton
              variant="secondary"
              size="sm"
              disabled={!evaluation.ok}
              onClick={() =>
                downloadTextFile('topo-points.dxf', generateTopoPointsDxf(evaluation.points))
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export ASCII DXF
            </CommandButton>
          </div>
        </div>

        {/* Right Cut/Fill DTM Heatmap + Earthwork KPIs */}
        <div className="lg:col-span-7 flex flex-col gap-3 min-w-0">
          {!evaluation.ok || !b ? (
            <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] p-3 rounded-[4px] text-[12px] text-[var(--cep-err)]">
              {evaluation.errors.join(' ')}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Cut Volume</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-warn)] tabular-nums">
                    {evaluation.cutVolumeM3.toLocaleString()} m³
                  </div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Fill Volume</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-vector)] tabular-nums">
                    {evaluation.fillVolumeM3.toLocaleString()} m³
                  </div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Net Balance</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-text)] tabular-nums">
                    {evaluation.netVolumeM3 >= 0 ? '+' : ''}
                    {evaluation.netVolumeM3.toLocaleString()} m³
                  </div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">DTM Area</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-ok)] tabular-nums">
                    {b.areaM2.toLocaleString()} m²
                  </div>
                </div>
              </div>

              {/* SVG Cut/Fill Surface Heatmap */}
              <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="label-caps text-[var(--cep-text)]">
                    DTM Cut / Fill Elevation Grid (Amber = Cut above RL {designRl}m · Cyan = Fill)
                  </span>
                  <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)]">
                    RL Range: {b.minZ.toFixed(2)}m – {b.maxZ.toFixed(2)}m
                  </span>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] overflow-hidden">
                  <svg
                    viewBox="0 0 600 280"
                    className="w-full h-[240px] block"
                    role="img"
                    aria-label="Topographic Cut and Fill Elevation Grid"
                  >
                    {evaluation.cells.map((cell) => {
                      const pad = 28;
                      const gw = 600 - pad * 2;
                      const gh = 280 - pad * 2;
                      const cw = gw / evaluation.gridCols;
                      const ch = gh / evaluation.gridRows;
                      const x = pad + cell.col * cw;
                      const y = pad + (evaluation.gridRows - 1 - cell.row) * ch;
                      const isCut = cell.cutDepthM >= cell.fillDepthM;
                      const ratio = Math.min(
                        1,
                        (isCut ? cell.cutDepthM : cell.fillDepthM) / maxCellDiff
                      );
                      const fill = isCut
                        ? `rgba(245, 158, 11, ${0.18 + ratio * 0.65})`
                        : `rgba(0, 180, 216, ${0.18 + ratio * 0.65})`;
                      return (
                        <g key={`${cell.row}-${cell.col}`}>
                          <rect
                            x={x}
                            y={y}
                            width={cw}
                            height={ch}
                            fill={fill}
                            stroke="rgba(148,163,184,0.22)"
                            strokeWidth="0.75"
                          />
                          {evaluation.gridCols <= 8 ? (
                            <text
                              x={x + cw / 2}
                              y={y + ch / 2 + 3}
                              textAnchor="middle"
                              fill="#E2E8F0"
                              fontSize="9"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {cell.zAvg.toFixed(1)}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}

                    {/* Survey Points overlay */}
                    {evaluation.points.map((pt) => {
                      const pad = 28;
                      const gw = 600 - pad * 2;
                      const gh = 280 - pad * 2;
                      const spanX = Math.max(b.maxX - b.minX, 1);
                      const spanY = Math.max(b.maxY - b.minY, 1);
                      const px = pad + ((pt.x - b.minX) / spanX) * gw;
                      const py = pad + (1 - (pt.y - b.minY) / spanY) * gh;
                      return (
                        <g key={pt.id}>
                          <circle cx={px} cy={py} r={3.5} fill="#FFFFFF" stroke="#0B101B" strokeWidth="1.2" />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
                  <PropertyGridRow
                    label="Contour Intervals (m)"
                    value={evaluation.contourLevels.map((z) => `${z.toFixed(2)} m`).join(' · ')}
                  />
                  <PropertyGridRow
                    label="UTM Extents"
                    value={`E ${b.minX.toFixed(1)}–${b.maxX.toFixed(1)} · N ${b.minY.toFixed(1)}–${b.maxY.toFixed(1)}`}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="min-w-0">
        <DensityDataTable
          columns={pointColumns}
          rows={evaluation.points}
          emptyTitle="No XYZ points loaded"
          emptyDescription="Paste or import a CSV/XYZ survey file above."
        />
      </section>
    </div>
  );
}
