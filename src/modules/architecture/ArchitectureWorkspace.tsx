import React, { useMemo, useState } from 'react';
import {
  Building2,
  Download,
  Plus,
  Save,
  Trash2,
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
  DEFAULT_FLOOR_PLAN_ROOMS,
  generateFloorPlanDxf,
  summarizeFloorPlan,
  type RoomBlock,
} from '../../engineering/cadArchitecture';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';

function downloadDxf(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/dxf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ArchitectureWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCadRecord,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [planTitle, setPlanTitle] = useState('Diagnostic Block — Ground Level Plan');
  const [modelNo, setModelNo] = useState('ARCH-GF-02');
  const [wallHeightM, setWallHeightM] = useState('3.2');
  const [wallThicknessMm] = useState('230');
  const [rooms, setRooms] = useState<RoomBlock[]>(DEFAULT_FLOOR_PLAN_ROOMS);
  const [selectedRoomId, setSelectedRoomId] = useState<string>(DEFAULT_FLOOR_PLAN_ROOMS[0].id);

  // Add room form
  const [newLabel, setNewLabel] = useState('Nurse Station');
  const [newX, setNewX] = useState('11.5');
  const [newY, setNewY] = useState('0');
  const [newW, setNewW] = useState('4.2');
  const [newH, setNewH] = useState('4.5');
  const [newDoors, setNewDoors] = useState('1');
  const [newWindows, setNewWindows] = useState('1');

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const summary = useMemo(
    () => summarizeFloorPlan(rooms, Number(wallHeightM), Number(wallThicknessMm)),
    [rooms, wallHeightM, wallThicknessMm]
  );

  const bounds = useMemo(() => {
    const maxX = Math.max(12, ...rooms.map((r) => r.xM + r.widthM));
    const maxY = Math.max(10, ...rooms.map((r) => r.yM + r.heightM));
    return { maxX, maxY };
  }, [rooms]);

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const handleAddRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Math.max(1, Number(newW) || 3);
    const h = Math.max(1, Number(newH) || 3);
    const created: RoomBlock = {
      id: `rm-${Date.now().toString(36)}`,
      label: newLabel.trim() || 'Room Space',
      layer: 'A-WALL-PART',
      xM: Math.max(0, Number(newX) || 0),
      yM: Math.max(0, Number(newY) || 0),
      widthM: w,
      heightM: h,
      doors: Math.max(0, Math.trunc(Number(newDoors) || 0)),
      windows: Math.max(0, Math.trunc(Number(newWindows) || 0)),
    };
    setRooms((prev) => [...prev, created]);
    setSelectedRoomId(created.id);
  };

  const handleSaveCadPlan = async () => {
    setStatusMessage(null);
    if (!targetProjectId) {
      setStatusMessage({ tone: 'err', text: 'Select a target project first.' });
      return;
    }
    setSaving(true);
    try {
      const saved = await createCadRecord({
        projectId: targetProjectId,
        modelNo: modelNo.trim() || 'ARCH-PLAN-01',
        kind: 'ARCH_PLAN',
        title: planTitle.trim() || 'Parametric Architectural Floor Plan',
        discipline: 'Architecture & Building Design',
        layerCount: new Set(rooms.map((r) => r.layer)).size + 1,
        entityCount: rooms.length * 5,
        metrics: {
          netFloorAreaM2: summary.netFloorAreaM2,
          footprintM: `${summary.footprintWidthM}x${summary.footprintHeightM}`,
          wallVolumeM3: summary.wallVolumeM3,
          doors: summary.totalDoors,
          windows: summary.totalWindows,
        },
        status: 'Coordinated',
        notes: `${rooms.length} room blocks, net floor area ${summary.netFloorAreaM2} m², wall height ${wallHeightM} m.`,
      });
      setStatusMessage({
        tone: 'ok',
        text: `Saved floor plan '${saved.modelNo}' locally in IndexedDB.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save floor plan.',
      });
    } finally {
      setSaving(false);
    }
  };

  const scheduleRows = [
    ...summary.doorSchedule.map((d, idx) => ({ ...d, id: `door-${d.mark}-${idx}`, kind: 'Door' })),
    ...summary.windowSchedule.map((w, idx) => ({ ...w, id: `win-${w.mark}-${idx}`, kind: 'Window' })),
  ];

  const scheduleColumns: TableColumn<(typeof scheduleRows)[number]>[] = [
    { key: 'mark', header: 'Mark', render: (r) => <span className="text-[var(--cep-vector)]">{r.mark}</span> },
    { key: 'kind', header: 'Type', render: (r) => r.kind },
    { key: 'room', header: 'Room / Space', render: (r) => <span className="font-sans text-[12px]">{r.room}</span> },
    { key: 'size', header: 'Opening (mm)', render: (r) => r.sizeMm },
    { key: 'qty', header: 'Qty', align: 'right', render: (r) => r.qty },
  ];

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              08 · ARCHITECTURE &amp; BUILDING DESIGN
            </span>
            <StatusPill tone="vector">{summary.netFloorAreaM2} m² Net Area</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            2D Parametric Floor Plan Canvas &amp; Door/Window Schedule
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Compose dimensioned architectural room zones, compute masonry wall takeoffs, export ASCII DXF, and sync BIM records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => downloadDxf(`${modelNo || 'floor-plan'}.dxf`, generateFloorPlanDxf(rooms))}
          >
            <Download className="h-3.5 w-3.5" />
            Export DXF
          </CommandButton>
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canSave || saving || rooms.length === 0}
            onClick={() => void handleSaveCadPlan()}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Plan to CAD Register'}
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
          <button
            type="button"
            aria-label="Dismiss architecture status message"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        {/* Left Controls & Add Room */}
        <div className="lg:col-span-4 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              Floor Plan &amp; Wall Parameters
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label htmlFor="arch-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Project
              </label>
              <select
                id="arch-project"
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
              <label htmlFor="arch-model-no" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Drawing No.
              </label>
              <input
                id="arch-model-no"
                type="text"
                value={modelNo}
                onChange={(e) => setModelNo(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="arch-wall-h" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Floor Height (m)
              </label>
              <input
                id="arch-wall-h"
                type="number"
                step="0.1"
                value={wallHeightM}
                onChange={(e) => setWallHeightM(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="arch-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Plan Title
              </label>
              <input
                id="arch-title"
                type="text"
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          <form onSubmit={handleAddRoom} className="border-t border-[var(--cep-border-subtle)] pt-2.5 space-y-2">
            <div className="label-caps text-[var(--cep-vector)]">Add Parametric Room Block</div>
            <input
              aria-label="New room label"
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Room label"
              className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
            />
            <div className="grid grid-cols-4 gap-1.5">
              <div>
                <label className="block text-[10px] text-[var(--cep-text-muted)]">X (m)</label>
                <input
                  type="number"
                  step="0.5"
                  value={newX}
                  onChange={(e) => setNewX(e.target.value)}
                  className="w-full h-7 px-1.5 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--cep-text-muted)]">Y (m)</label>
                <input
                  type="number"
                  step="0.5"
                  value={newY}
                  onChange={(e) => setNewY(e.target.value)}
                  className="w-full h-7 px-1.5 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--cep-text-muted)]">W (m)</label>
                <input
                  type="number"
                  step="0.5"
                  value={newW}
                  onChange={(e) => setNewW(e.target.value)}
                  className="w-full h-7 px-1.5 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--cep-text-muted)]">H (m)</label>
                <input
                  type="number"
                  step="0.5"
                  value={newH}
                  onChange={(e) => setNewH(e.target.value)}
                  className="w-full h-7 px-1.5 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[10px] text-[var(--cep-text-muted)]">Doors</label>
                <input
                  type="number"
                  value={newDoors}
                  onChange={(e) => setNewDoors(e.target.value)}
                  className="w-full h-7 px-1.5 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--cep-text-muted)]">Windows</label>
                <input
                  type="number"
                  value={newWindows}
                  onChange={(e) => setNewWindows(e.target.value)}
                  className="w-full h-7 px-1.5 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                />
              </div>
            </div>
            <CommandButton type="submit" variant="secondary" size="sm" className="w-full">
              <Plus className="h-3.5 w-3.5" />
              Add Room to Floor Plan
            </CommandButton>
          </form>

          <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
            <PropertyGridRow label="Net Floor Area" value={`${summary.netFloorAreaM2} m²`} />
            <PropertyGridRow
              label="Masonry Wall Vol"
              value={`${summary.wallVolumeM3} m³ (${wallThicknessMm}mm)`}
            />
            <PropertyGridRow
              label="Openings"
              value={`${summary.totalDoors} Doors · ${summary.totalWindows} Windows`}
            />
          </div>
        </div>

        {/* Right Interactive 2D CAD Floor Plan SVG */}
        <div className="lg:col-span-8 flex flex-col gap-3 min-w-0">
          <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="label-caps text-[var(--cep-text)]">
                2D Architectural Floor Plan Canvas ({rooms.length} Spaces · {summary.footprintWidthM}m × {summary.footprintHeightM}m)
              </span>
              {selectedRoomId && rooms.length > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    const next = rooms.filter((r) => r.id !== selectedRoomId);
                    setRooms(next);
                    setSelectedRoomId(next[0]?.id ?? '');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--cep-err)] hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove Selected Room
                </button>
              ) : null}
            </div>

            <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] overflow-hidden">
              <svg
                viewBox="0 0 640 340"
                className="w-full h-[300px] block"
                role="img"
                aria-label="2D Architectural Floor Plan"
              >
                {/* Drafting grid */}
                {Array.from({ length: 16 }).map((_, i) => (
                  <line
                    key={`gx-${i}`}
                    x1={i * 40}
                    y1={0}
                    x2={i * 40}
                    y2={340}
                    stroke="rgba(35,50,81,0.4)"
                    strokeWidth="0.75"
                  />
                ))}
                {Array.from({ length: 9 }).map((_, i) => (
                  <line
                    key={`gy-${i}`}
                    x1={0}
                    y1={i * 40}
                    x2={640}
                    y2={i * 40}
                    stroke="rgba(35,50,81,0.4)"
                    strokeWidth="0.75"
                  />
                ))}

                {rooms.map((rm) => {
                  const pad = 28;
                  const scale = Math.min(
                    (640 - pad * 2) / bounds.maxX,
                    (340 - pad * 2) / bounds.maxY
                  );
                  const rx = pad + rm.xM * scale;
                  const ry = pad + rm.yM * scale;
                  const rw = rm.widthM * scale;
                  const rh = rm.heightM * scale;
                  const selected = rm.id === selectedRoomId;
                  return (
                    <g
                      key={rm.id}
                      onClick={() => setSelectedRoomId(rm.id)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={rx}
                        y={ry}
                        width={rw}
                        height={rh}
                        fill={selected ? 'rgba(0, 180, 216, 0.16)' : 'rgba(37, 99, 235, 0.08)'}
                        stroke={selected ? '#00B4D8' : '#94A3B8'}
                        strokeWidth={selected ? 2.5 : 1.5}
                      />
                      <text
                        x={rx + rw / 2}
                        y={ry + rh / 2 - 4}
                        textAnchor="middle"
                        fill="#E2E8F0"
                        fontSize="10"
                        fontFamily="Inter, sans-serif"
                        fontWeight="600"
                      >
                        {rm.label.slice(0, 20)}
                      </text>
                      <text
                        x={rx + rw / 2}
                        y={ry + rh / 2 + 10}
                        textAnchor="middle"
                        fill="#00B4D8"
                        fontSize="9"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {rm.widthM.toFixed(1)}×{rm.heightM.toFixed(1)}m ({(rm.widthM * rm.heightM).toFixed(1)} m²)
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          <div className="min-w-0">
            <div className="label-caps text-[var(--cep-text-secondary)] mb-1.5">
              Automated Door &amp; Window Schedule
            </div>
            <DensityDataTable
              columns={scheduleColumns}
              rows={scheduleRows}
              emptyTitle="No openings scheduled"
              emptyDescription="Rooms with doors or windows appear here automatically."
            />
          </div>
        </div>
      </section>
    </div>
  );
}
