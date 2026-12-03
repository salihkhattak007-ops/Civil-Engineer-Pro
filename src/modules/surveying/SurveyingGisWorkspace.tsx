import React, { useMemo, useState } from 'react';
import {
  Compass,
  MapPin,
  Plus,
  ShieldAlert,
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
import { convertLatLonToUtm } from '../../engineering/calculators';
import { surveyPointToLatLon } from '../../engineering/geospatial';
import { validateSurveyPointInput } from '../../services/domainValidators';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { SurveyPointRecord } from '../../types/domain';
import { SurveyVectorMapPanel } from './SurveyVectorMapPanel';

function syncTone(syncState: SurveyPointRecord['syncState']): PillTone {
  if (syncState === 'synced') return 'ok';
  if (syncState === 'conflict') return 'err';
  return 'warn';
}

export function SurveyingGisWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    isOnline,
    createSurveyPoint,
    deleteSurveyPoint,
    createGisLayer,
    updateGisLayer,
    deleteGisLayer,
    createDocument,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const surveyPoints = snapshot?.surveyPoints ?? [];
  const gisLayers = snapshot?.gisLayers ?? [];

  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);

  // WGS84 -> UTM Converter State
  const [latInput, setLatInput] = useState('34.0151');
  const [lonInput, setLonInput] = useState('71.5249');
  const [elevInput, setElevInput] = useState('342.15');

  // Add Control Point Modal
  const [addOpen, setAddOpen] = useState(false);
  const [formProjectId, setFormProjectId] = useState('');
  const [formPointNo, setFormPointNo] = useState('');
  const [formEasting, setFormEasting] = useState('734218.45');
  const [formNorthing, setFormNorthing] = useState('3765110.22');
  const [formElevation, setFormElevation] = useState('342.15');
  const [formCode, setFormCode] = useState('TP');
  const [formDescription, setFormDescription] = useState('');
  const [formDatum, setFormDatum] = useState('WGS84 / UTM 42N');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err' | 'warn';
    text: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SurveyPointRecord | null>(null);

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects]
  );

  const filteredPoints = useMemo(
    () =>
      surveyPoints
        .filter((p) => projectFilter === 'ALL' || p.projectId === projectFilter)
        .sort((a, b) => a.pointNo.localeCompare(b.pointNo, undefined, { numeric: true })),
    [projectFilter, surveyPoints]
  );

  const filteredGisLayers = useMemo(
    () =>
      gisLayers
        .filter((layer) => projectFilter === 'ALL' || layer.projectId === projectFilter)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [gisLayers, projectFilter]
  );

  const selectedPoint = useMemo(() => {
    if (selectedPointId) {
      const found = filteredPoints.find((p) => p.id === selectedPointId);
      if (found) return found;
    }
    return filteredPoints[0] ?? null;
  }, [filteredPoints, selectedPointId]);

  const utmEvaluation = useMemo(() => {
    try {
      const result = convertLatLonToUtm(Number(latInput), Number(lonInput));
      return { ok: true as const, result, error: null };
    } catch (err) {
      return {
        ok: false as const,
        result: null,
        error: err instanceof Error ? err.message : 'Invalid coordinates',
      };
    }
  }, [latInput, lonInput]);

  const selectedPointLatLon = useMemo(() => {
    if (!selectedPoint) return null;
    try {
      return surveyPointToLatLon(selectedPoint);
    } catch {
      return null;
    }
  }, [selectedPoint]);

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const openAddModal = (prefillUtm = false) => {
    const defaultProj =
      (projectFilter !== 'ALL' ? projectFilter : activeProject?.id) ?? projects[0]?.id ?? '';
    setFormProjectId(defaultProj);
    setFormPointNo(`TP-${surveyPoints.length + 201}`);
    if (prefillUtm && utmEvaluation.ok && utmEvaluation.result) {
      setFormEasting(String(utmEvaluation.result.easting));
      setFormNorthing(String(utmEvaluation.result.northing));
      setFormElevation(elevInput || '0');
      setFormDatum(utmEvaluation.result.datum);
      setFormDescription(`Converted from WGS84 (${latInput}°, ${lonInput}°)`);
    } else {
      setFormEasting('734350.00');
      setFormNorthing('3765240.00');
      setFormElevation('342.40');
      setFormDatum('WGS84 / UTM 42N');
      setFormDescription('Total Station Traverse Control Station');
    }
    setFormCode('TP');
    setFormError(null);
    setAddOpen(true);
  };

  const handleSubmitPoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const easting = Number(formEasting);
    const northing = Number(formNorthing);
    const elevation = Number(formElevation);
    const errs = validateSurveyPointInput({
      projectId: formProjectId,
      pointNo: formPointNo,
      easting,
      northing,
      elevation,
    });
    if (errs.length > 0) {
      setFormError(errs.join(' '));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createSurveyPoint({
        projectId: formProjectId,
        pointNo: formPointNo,
        easting,
        northing,
        elevation,
        code: formCode,
        description: formDescription,
        datum: formDatum,
      });
      setSelectedPointId(created.id);
      setAddOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: `Saved control point ${created.pointNo} (${created.datum}) in local IndexedDB.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save survey point.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setStatusMessage(null);
    try {
      await deleteSurveyPoint(target.id);
      if (selectedPointId === target.id) setSelectedPointId(null);
      setStatusMessage({
        tone: 'ok',
        text: `Deleted survey control point ${target.pointNo}.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete survey point.',
      });
    }
  };

  const columns: TableColumn<SurveyPointRecord>[] = [
    {
      key: 'pointNo',
      header: 'Point ID',
      render: (row) => <span className="text-[var(--cep-vector)] whitespace-nowrap">{row.pointNo}</span>,
    },
    {
      key: 'code',
      header: 'Code',
      render: (row) => <span className="whitespace-nowrap">{row.code}</span>,
    },
    {
      key: 'easting',
      header: 'Easting (m)',
      align: 'right',
      render: (row) => <span className="whitespace-nowrap">{row.easting.toFixed(3)}</span>,
    },
    {
      key: 'northing',
      header: 'Northing (m)',
      align: 'right',
      render: (row) => <span className="whitespace-nowrap">{row.northing.toFixed(3)}</span>,
    },
    {
      key: 'elevation',
      header: 'RL (m)',
      align: 'right',
      render: (row) => <span className="whitespace-nowrap">{row.elevation.toFixed(3)}</span>,
    },
    {
      key: 'datum',
      header: 'Datum / Zone',
      render: (row) => <span className="whitespace-nowrap">{row.datum}</span>,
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
            aria-label={`Delete survey point ${row.pointNo}`}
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

  const selectedProject = selectedPoint ? projectById.get(selectedPoint.projectId) : null;

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      {/* Header Ribbon */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              05 · SURVEYING &amp; GIS
            </span>
            <StatusPill tone="ok">Local IndexedDB Mode</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Geodetic UTM Coordinate Engine &amp; Control Network
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            WGS84 Lat/Lon → UTM projection converter, 2D planar traverse geometry, and local IndexedDB benchmark register.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canSave || projects.length === 0}
            onClick={() => openAddModal(false)}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Control Point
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
            aria-label="Dismiss survey status message"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Top Row: WGS84->UTM Converter + Interactive GIS Vector Map */}
      <section className="grid grid-cols-1 lg:grid-cols-12 items-start gap-3 min-w-0">
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5">
          <div className="flex items-center justify-between border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <Compass className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              WGS84 Lat/Lon → UTM Converter
            </span>
            {utmEvaluation.ok ? (
              <StatusPill tone="vector">
                Zone {utmEvaluation.result.zone}
                {utmEvaluation.result.hemisphere}
              </StatusPill>
            ) : null}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="utm-lat" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Latitude (°)
              </label>
              <input
                id="utm-lat"
                type="number"
                step="any"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="utm-lon" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Longitude (°)
              </label>
              <input
                id="utm-lon"
                type="number"
                step="any"
                value={lonInput}
                onChange={(e) => setLonInput(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="utm-elev" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Elev (m)
              </label>
              <input
                id="utm-elev"
                type="number"
                step="any"
                value={elevInput}
                onChange={(e) => setElevInput(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          {utmEvaluation.ok ? (
            <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
              <PropertyGridRow label="UTM Zone" value={`${utmEvaluation.result.zone}${utmEvaluation.result.hemisphere} (CM ${utmEvaluation.result.centralMeridianDeg}°)`} />
              <PropertyGridRow label="Easting (E)" value={`${utmEvaluation.result.easting.toFixed(3)} m`} />
              <PropertyGridRow label="Northing (N)" value={`${utmEvaluation.result.northing.toFixed(3)} m`} />
              <PropertyGridRow
                label="Scale / Conv."
                value={`k=${utmEvaluation.result.scaleFactor} · γ=${utmEvaluation.result.convergenceDeg}°`}
              />
            </div>
          ) : (
            <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] px-2.5 py-2 rounded-[4px] text-[12px] text-[var(--cep-err)]">
              {utmEvaluation.error}
            </div>
          )}

          <CommandButton
            variant="secondary"
            size="sm"
            disabled={!utmEvaluation.ok || !canSave || projects.length === 0}
            onClick={() => openAddModal(true)}
            className="w-full"
          >
            <MapPin className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            Apply UTM Coordinates to New Point
          </CommandButton>
        </div>

        {/* Right Interactive GIS Vector Map & Site Boundary Overlay */}
        <SurveyVectorMapPanel
          projects={projects}
          projectFilter={projectFilter}
          onChangeProjectFilter={setProjectFilter}
          filteredPoints={filteredPoints}
          selectedPoint={selectedPoint}
          onSelectPoint={setSelectedPointId}
          isOnline={isOnline}
          activeProjectName={
            projectFilter !== 'ALL'
              ? projectById.get(projectFilter)?.name ?? 'Selected Project'
              : activeProject?.name ?? 'All Engineering Sites'
          }
          persistedLayers={filteredGisLayers}
          canSave={canSave}
          onCreateGisLayer={async (input) => {
            const targetProjectId =
              projectFilter !== 'ALL'
                ? projectFilter
                : activeProject?.id ?? projects[0]?.id ?? '';
            if (!targetProjectId) {
              throw new Error('Select or create a project before saving GIS vector overlays.');
            }
            return createGisLayer({
              projectId: targetProjectId,
              name: input.name,
              sourceType: input.sourceType,
              visible: true,
              color: input.color,
              featureCount: input.metrics.featureCount,
              polygonCount: input.metrics.polygonCount,
              lineCount: input.metrics.lineCount,
              pointCount: input.metrics.pointCount,
              totalPerimeterM: input.metrics.totalPerimeterM,
              totalAreaM2: input.metrics.totalAreaM2,
              bounds: input.metrics.bounds,
              center: input.metrics.center,
              features: input.collection.features,
              warnings: input.warnings,
            });
          }}
          onToggleGisLayer={async (layerId, visible) => {
            await updateGisLayer(layerId, { visible });
          }}
          onDeleteGisLayer={async (layerId) => {
            await deleteGisLayer(layerId);
          }}
          onArchiveGeoJson={async (file, featureCount) => {
            const targetProjectId =
              projectFilter !== 'ALL'
                ? projectFilter
                : activeProject?.id ?? projects[0]?.id ?? '';
            if (!targetProjectId) {
              throw new Error('Select a project before archiving GeoJSON overlays.');
            }
            const created = await createDocument({
              projectId: targetProjectId,
              docNo: `CEP-GIS-${Date.now().toString().slice(-6)}`,
              type: 'Drawing',
              title: `GIS Vector Overlay (${featureCount} features)`,
              revision: 'R0',
              status: 'Issued',
              file,
            });
            setStatusMessage({
              tone: 'ok',
              text: `Archived ${created.fileName ?? file.name} to Document Register (${created.docNo}).`,
            });
          }}
        />
      </section>

      {/* Full-Width Control Points Table + Stacked Bottom Inspector */}
      <section className="flex flex-col gap-3 min-w-0">
        <div className="w-full min-w-0">
          <DensityDataTable
            columns={columns}
            rows={filteredPoints}
            selectedId={selectedPoint?.id ?? null}
            onSelectRow={(row) => setSelectedPointId(row.id)}
            emptyTitle="No survey control points recorded"
            emptyDescription="Convert Lat/Lon to UTM above or add a Total Station benchmark coordinate."
          />
        </div>

        <aside className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 py-1.5">
            <span className="label-caps text-[var(--cep-text)]">Control Point Inspector</span>
            {selectedPoint && canSave ? (
              <CommandButton
                variant="destructive"
                size="sm"
                onClick={() => setDeleteTarget(selectedPoint)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Point
              </CommandButton>
            ) : null}
          </div>
          {selectedPoint ? (
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--cep-border-subtle)]">
              <div>
                <PropertyGridRow label="Point ID" value={`${selectedPoint.pointNo} (${selectedPoint.code})`} />
                <PropertyGridRow
                  label="Project"
                  value={selectedProject ? `${selectedProject.code} · ${selectedProject.name}` : selectedPoint.projectId}
                  wrap
                  mono={false}
                />
                <PropertyGridRow label="Description" value={selectedPoint.description} wrap mono={false} />
              </div>
              <div>
                <PropertyGridRow
                  label="E / N (m)"
                  value={`${selectedPoint.easting.toFixed(3)}, ${selectedPoint.northing.toFixed(3)}`}
                />
                <PropertyGridRow
                  label="WGS84 Lat / Lon"
                  value={
                    selectedPointLatLon
                      ? `${selectedPointLatLon.lat.toFixed(6)}°, ${selectedPointLatLon.lng.toFixed(6)}°`
                      : 'Unavailable'
                  }
                />
                <PropertyGridRow label="Elevation (RL)" value={`${selectedPoint.elevation.toFixed(3)} m`} />
                <PropertyGridRow
                  label="Datum / Sync"
                  value={`${selectedPoint.datum} · ${selectedPoint.syncState.toUpperCase()} (v${selectedPoint.version})`}
                />
              </div>
            </div>
          ) : (
            <div className="p-4 text-[12px] text-[var(--cep-text-muted)]">
              Select a control point row or plot marker to inspect coordinate precision and sync state.
            </div>
          )}
        </aside>
      </section>

      {/* Add Control Point Modal */}
      {addOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-survey-point-title"
        >
          <div
            className="w-full max-w-lg border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden"
            style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[var(--cep-vector)]" />
                <h2 id="add-survey-point-title" className="text-[13px] font-semibold text-[var(--cep-text)]">
                  Add Survey Control Point
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close Add Control Point dialog"
                onClick={() => setAddOpen(false)}
                className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitPoint(e)} className="p-3 space-y-3">
              {formError ? (
                <div className="flex items-start gap-2 border border-[var(--cep-err)] bg-[var(--cep-err-bg)] px-2.5 py-2 rounded-[4px] text-[12px] text-[var(--cep-err)]">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label htmlFor="pt-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Parent Project
                  </label>
                  <select
                    id="pt-project"
                    value={formProjectId}
                    onChange={(e) => setFormProjectId(e.target.value)}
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
                  <label htmlFor="pt-no" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Point ID
                  </label>
                  <input
                    id="pt-no"
                    type="text"
                    value={formPointNo}
                    onChange={(e) => setFormPointNo(e.target.value)}
                    placeholder="BM-102 / TP-201"
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div>
                  <label htmlFor="pt-code" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Feature Code
                  </label>
                  <input
                    id="pt-code"
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="BM, TP, CP, CL"
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div>
                  <label htmlFor="pt-easting" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Easting (m)
                  </label>
                  <input
                    id="pt-easting"
                    type="number"
                    step="any"
                    value={formEasting}
                    onChange={(e) => setFormEasting(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div>
                  <label htmlFor="pt-northing" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Northing (m)
                  </label>
                  <input
                    id="pt-northing"
                    type="number"
                    step="any"
                    value={formNorthing}
                    onChange={(e) => setFormNorthing(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div>
                  <label htmlFor="pt-elevation" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Elevation RL (m)
                  </label>
                  <input
                    id="pt-elevation"
                    type="number"
                    step="any"
                    value={formElevation}
                    onChange={(e) => setFormElevation(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div>
                  <label htmlFor="pt-datum" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Coordinate Datum
                  </label>
                  <input
                    id="pt-datum"
                    type="text"
                    value={formDatum}
                    onChange={(e) => setFormDatum(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="pt-desc" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                    Station Description
                  </label>
                  <input
                    id="pt-desc"
                    type="text"
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    className="w-full h-8 px-2.5 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton
                  variant="secondary"
                  size="sm"
                  disabled={submitting}
                  onClick={() => setAddOpen(false)}
                >
                  Cancel
                </CommandButton>
                <CommandButton type="submit" variant="primary" size="sm" disabled={submitting}>
                  <Plus className="h-3.5 w-3.5" />
                  {submitting ? 'Saving...' : 'Save Control Point'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Survey Control Point"
        description={
          deleteTarget
            ? `Delete control point ${deleteTarget.pointNo} (E:${deleteTarget.easting.toFixed(3)}, N:${deleteTarget.northing.toFixed(3)})?`
            : ''
        }
        confirmLabel="Delete Point"
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
