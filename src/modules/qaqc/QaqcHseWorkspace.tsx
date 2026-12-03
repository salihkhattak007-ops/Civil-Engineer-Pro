import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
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
import {
  evaluateConcreteCubeSet,
  type ConcreteSpecimenStandard,
} from '../../engineering/qaqc';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { QaqcRecord, QaqcRecordType, QaqcStatus } from '../../types/domain';

function qaqcStatusTone(status: QaqcStatus): PillTone {
  if (status === 'Passed' || status === 'Closed') return 'ok';
  if (status === 'Failed') return 'err';
  return 'warn';
}

export function QaqcHseWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createQaqcRecord,
    updateQaqcRecord,
    deleteQaqcRecord,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const qaqcRecords = snapshot?.qaqcRecords ?? [];

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QaqcRecord | null>(null);

  // Concrete Compression Strength Evaluator
  const [specimenStandard, setSpecimenStandard] = useState<ConcreteSpecimenStandard>('aci318_cylinder');
  const [fcSpec, setFcSpec] = useState('28');
  const [cube1, setCube1] = useState('31.2');
  const [cube2, setCube2] = useState('32.8');
  const [cube3, setCube3] = useState('30.6');
  const [cubeLocation, setCubeLocation] = useState('Pier P5 Stem Pour Batch #14');

  // New QA/QC / HSE Record Modal
  const [addOpen, setAddOpen] = useState(false);
  const [recordNo, setRecordNo] = useState('IR-2026-205');
  const [recordType, setRecordType] = useState<QaqcRecordType>('IR');
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('Ch 4+500 Abutment');
  const [measuredValue, setMeasuredValue] = useState('');
  const [targetValue, setTargetValue] = useState('');
  const [unit, setUnit] = useState('MPa');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<QaqcStatus>('Open');

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';

  const cubeEval = useMemo(
    () =>
      evaluateConcreteCubeSet({
        specifiedFcMPa: Number(fcSpec),
        cube1MPa: Number(cube1),
        cube2MPa: Number(cube2),
        cube3MPa: Number(cube3),
        specimenStandard,
      }),
    [cube1, cube2, cube3, fcSpec, specimenStandard]
  );

  const projectRecords = useMemo(
    () =>
      qaqcRecords
        .filter((r) => !targetProjectId || r.projectId === targetProjectId)
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)),
    [qaqcRecords, targetProjectId]
  );

  const selectedRecord = useMemo(() => {
    if (selectedId) {
      const found = projectRecords.find((r) => r.id === selectedId);
      if (found) return found;
    }
    return projectRecords[0] ?? null;
  }, [projectRecords, selectedId]);

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;
  const canClose = activeUser ? hasPermission(activeUser.role, 'doc:approve') : false;

  const handleLogCubeTest = async () => {
    setStatusMessage(null);
    if (!targetProjectId || !cubeEval.ok) return;
    setSaving(true);
    try {
      const specimenTag = specimenStandard === 'aci318_cylinder' ? 'Cylinder' : 'Cube';
      const created = await createQaqcRecord({
        projectId: targetProjectId,
        recordNo: `CUBE-${new Date().getFullYear()}-${String(qaqcRecords.length + 101)}`,
        recordType: 'CUBE_TEST',
        title: `28-Day ${specimenTag} Test (${fcSpec} MPa ${cubeEval.strengthBasisLabel}) — ${cubeLocation}`,
        location: cubeLocation,
        measuredValue: cubeEval.meanMpa,
        targetValue: cubeEval.requiredMeanMpa,
        unit: 'MPa',
        status: cubeEval.overallStatus,
        notes: `${cubeEval.notes} Specimens (${specimenTag}): [${cube1}, ${cube2}, ${cube3}] MPa.`,
      });
      setSelectedId(created.id);
      setStatusMessage({
        tone: 'ok',
        text: `Logged ${created.recordNo} (${created.status}) to QA/QC Register.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to log cube test.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetProjectId) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      const created = await createQaqcRecord({
        projectId: targetProjectId,
        recordNo,
        recordType,
        title,
        location,
        measuredValue: measuredValue.trim() ? Number(measuredValue) : undefined,
        targetValue: targetValue.trim() ? Number(targetValue) : undefined,
        unit: unit.trim() || undefined,
        status,
        notes,
      });
      setSelectedId(created.id);
      setTitle('');
      setNotes('');
      setAddOpen(false);
      setStatusMessage({
        tone: 'ok',
        text: `Logged ${created.recordType} ${created.recordNo} to QA/QC register.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to create QA/QC record.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleStatusUpdate = async (rec: QaqcRecord, nextStatus: QaqcStatus) => {
    try {
      await updateQaqcRecord(rec.id, { status: nextStatus });
      setStatusMessage({ tone: 'ok', text: `Updated ${rec.recordNo} to ${nextStatus}.` });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to update QA/QC status.',
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await deleteQaqcRecord(target.id);
      if (selectedId === target.id) setSelectedId(null);
      setStatusMessage({ tone: 'ok', text: `Deleted QA/QC record ${target.recordNo}.` });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete QA/QC record.',
      });
    }
  };

  const columns: TableColumn<QaqcRecord>[] = [
    { key: 'recordNo', header: 'Record No.', render: (r) => <span className="text-[var(--cep-vector)]">{r.recordNo}</span> },
    { key: 'type', header: 'Type', render: (r) => r.recordType },
    {
      key: 'title',
      header: 'Inspection / NCR Title',
      render: (r) => <span className="font-sans text-[12px] truncate block max-w-[240px]">{r.title}</span>,
    },
    {
      key: 'val',
      header: 'Measured / Target',
      align: 'right',
      render: (r) =>
        r.measuredValue !== undefined
          ? `${r.measuredValue}${r.targetValue !== undefined ? ` / ${r.targetValue}` : ''} ${r.unit ?? ''}`
          : '—',
    },
    { key: 'status', header: 'Status', render: (r) => <StatusPill tone={qaqcStatusTone(r.status)}>{r.status}</StatusPill> },
    {
      key: 'del',
      header: 'Del',
      align: 'right',
      render: (r) =>
        canSave ? (
          <button
            type="button"
            aria-label={`Delete QA/QC record ${r.recordNo}`}
            onClick={(e) => {
              e.stopPropagation();
              setDeleteTarget(r);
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

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
              15 · QA/QC &amp; HSE INSPECTION
            </span>
            <StatusPill tone="vector">{projectRecords.length} Records</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            Concrete Cube Strength Lab, IR/MIR/NCR Register &amp; HSE Audits
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Evaluate 28-day concrete cube compressive strength against ACI 318 / BS EN 206 and manage field NCR/IR approvals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Select QA/QC project"
            value={targetProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] max-w-[230px]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
            ))}
          </select>
          <CommandButton variant="primary" size="sm" disabled={!canSave} onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Log IR / NCR / HSE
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
          <button type="button" aria-label="Dismiss QA/QC status" onClick={() => setStatusMessage(null)} className="p-0.5 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Concrete Strength Evaluator Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        <div className="lg:col-span-5 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5">
          <div className="flex items-center justify-between border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <ClipboardCheck className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              28-Day Concrete Strength Test Evaluator
            </span>
            <StatusPill tone={cubeEval.overallStatus === 'Passed' && cubeEval.ok ? 'ok' : 'err'}>
              {cubeEval.ok ? cubeEval.overallStatus : 'Invalid'}
            </StatusPill>
          </div>
          <div>
            <label htmlFor="qa-std" className="block label-caps text-[var(--cep-text-muted)] mb-1">
              Specimen Standard &amp; Acceptance Criteria
            </label>
            <select
              id="qa-std"
              value={specimenStandard}
              onChange={(e) => setSpecimenStandard(e.target.value as ConcreteSpecimenStandard)}
              className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
            >
              <option value="aci318_cylinder">ACI 318-19 Cylinder (150×300 mm — f&apos;c)</option>
              <option value="bs_en206_cube_identity">BS EN 206 Cube Identity n=3 (150 mm — fck,cube)</option>
              <option value="bs_en206_cube_initial">BS EN 206 Cube Initial Prod. n=3 (150 mm — fck,cube)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label htmlFor="qa-fc" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                {specimenStandard === 'aci318_cylinder' ? "Spec f'c (MPa)" : 'fck,cube (MPa)'}
              </label>
              <input id="qa-fc" type="number" step="1" value={fcSpec} onChange={(e) => setFcSpec(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="qa-c1" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                {specimenStandard === 'aci318_cylinder' ? 'Cyl 1' : 'Cube 1'}
              </label>
              <input id="qa-c1" type="number" step="0.1" value={cube1} onChange={(e) => setCube1(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="qa-c2" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                {specimenStandard === 'aci318_cylinder' ? 'Cyl 2' : 'Cube 2'}
              </label>
              <input id="qa-c2" type="number" step="0.1" value={cube2} onChange={(e) => setCube2(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
            <div>
              <label htmlFor="qa-c3" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                {specimenStandard === 'aci318_cylinder' ? 'Cyl 3' : 'Cube 3'}
              </label>
              <input id="qa-c3" type="number" step="0.1" value={cube3} onChange={(e) => setCube3(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
            </div>
          </div>
          <div>
            <label htmlFor="qa-loc" className="block label-caps text-[var(--cep-text-muted)] mb-1">Pour Location / Batch</label>
            <input id="qa-loc" type="text" value={cubeLocation} onChange={(e) => setCubeLocation(e.target.value)} className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
          </div>
          <CommandButton
            variant="secondary"
            size="sm"
            disabled={!canSave || saving || !cubeEval.ok}
            onClick={() => void handleLogCubeTest()}
            className="w-full"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Strength Result to QA/QC Register
          </CommandButton>
        </div>

        <div className="lg:col-span-7 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)]">
              {cubeEval.standardLabel} — Evaluation Summary
            </span>
            <span className="font-mono-tech text-[10px] text-[var(--cep-vector)]">
              {cubeEval.clauseRef}
            </span>
          </div>
          {cubeEval.ok ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Mean Strength (Req &ge; {cubeEval.requiredMeanMpa})</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-vector)]">{cubeEval.meanMpa} MPa</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Min Specimen</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-text)]">{cubeEval.minIndividualMpa} MPa</div>
                </div>
                <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] px-3 py-2 rounded-[4px]">
                  <div className="label-caps text-[var(--cep-text-muted)]">Individual Floor</div>
                  <div className="font-mono-tech text-[16px] font-semibold text-[var(--cep-ok)]">&ge; {cubeEval.minAllowedIndividualMpa} MPa</div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--cep-text-muted)] bg-[var(--cep-canvas)]/60 border border-[var(--cep-border-subtle)] rounded-[3px] px-2.5 py-1.5">
                Basis: <span className="font-mono-tech text-[var(--cep-text)]">{cubeEval.strengthBasisLabel}</span> — {cubeEval.cautionNote}
              </div>
              <div className={`border px-3 py-2 rounded-[4px] text-[12px] flex items-start gap-1.5 ${
                cubeEval.overallStatus === 'Passed'
                  ? 'border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
                  : 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
              }`}>
                {cubeEval.overallStatus === 'Passed' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{cubeEval.notes}</span>
              </div>
            </>
          ) : (
            <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] p-3 rounded-[4px] text-[12px] text-[var(--cep-err)]">
              {cubeEval.errors.join(' ')}
            </div>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3 min-w-0">
        <DensityDataTable
          columns={columns}
          rows={projectRecords}
          selectedId={selectedRecord?.id ?? null}
          onSelectRow={(r) => setSelectedId(r.id)}
          emptyTitle="No QA/QC or HSE records logged"
          emptyDescription="Evaluate a concrete cube set above or click Log IR / NCR / HSE."
        />

        {selectedRecord ? (
          <aside className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 py-1.5">
              <span className="label-caps text-[var(--cep-text)]">
                QA/QC Record Inspector — {selectedRecord.recordNo}
              </span>
              {canSave && selectedRecord.status !== 'Closed' ? (
                <div className="flex flex-wrap gap-1.5">
                  <CommandButton variant="secondary" size="sm" onClick={() => void handleStatusUpdate(selectedRecord, 'Passed')}>
                    Mark Passed
                  </CommandButton>
                  <CommandButton variant="secondary" size="sm" onClick={() => void handleStatusUpdate(selectedRecord, 'Failed')}>
                    Mark Failed
                  </CommandButton>
                  {canClose ? (
                    <CommandButton variant="primary" size="sm" onClick={() => void handleStatusUpdate(selectedRecord, 'Closed')}>
                      Close &amp; Sign Off
                    </CommandButton>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--cep-border-subtle)]">
              <div>
                <PropertyGridRow label="Title" value={selectedRecord.title} wrap mono={false} />
                <PropertyGridRow label="Location" value={selectedRecord.location} mono={false} />
              </div>
              <div>
                <PropertyGridRow label="Inspector" value={selectedRecord.inspector} mono={false} />
                <PropertyGridRow label="Notes" value={selectedRecord.notes || '—'} wrap mono={false} />
              </div>
            </div>
          </aside>
        ) : null}
      </section>

      {addOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true" aria-labelledby="add-qaqc-title">
          <div className="w-full max-w-lg border border-[var(--cep-border)] bg-[var(--cep-surface-elevated)] rounded-[4px] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] px-3 py-2 bg-[var(--cep-surface)]">
              <h2 id="add-qaqc-title" className="text-[13px] font-semibold text-[var(--cep-text)]">Log QA/QC or HSE Record</h2>
              <button type="button" aria-label="Close QA/QC modal" onClick={() => setAddOpen(false)} className="p-1 text-[var(--cep-text-muted)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateRecord(e)} className="p-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="qa-rec-no" className="block label-caps text-[var(--cep-text-muted)] mb-1">Record No.</label>
                  <input id="qa-rec-no" required type="text" value={recordNo} onChange={(e) => setRecordNo(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
                </div>
                <div>
                  <label htmlFor="qa-rec-type" className="block label-caps text-[var(--cep-text-muted)] mb-1">Type</label>
                  <select id="qa-rec-type" value={recordType} onChange={(e) => setRecordType(e.target.value as QaqcRecordType)} className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]">
                    <option value="IR">IR (Inspection Request)</option>
                    <option value="MIR">MIR (Material Inspection)</option>
                    <option value="RFI">RFI (Request for Info)</option>
                    <option value="NCR">NCR (Non-Conformance)</option>
                    <option value="CUBE_TEST">CUBE_TEST</option>
                    <option value="HSE_AUDIT">HSE_AUDIT</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label htmlFor="qa-rec-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">Title</label>
                  <input id="qa-rec-title" required type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Slump test & temperature check at Pour P5" className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
                </div>
                <div>
                  <label htmlFor="qa-rec-loc" className="block label-caps text-[var(--cep-text-muted)] mb-1">Location</label>
                  <input id="qa-rec-loc" type="text" value={location} onChange={(e) => setLocation(e.target.value)} className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
                </div>
                <div>
                  <label htmlFor="qa-rec-stat" className="block label-caps text-[var(--cep-text-muted)] mb-1">Status</label>
                  <select id="qa-rec-stat" value={status} onChange={(e) => setStatus(e.target.value as QaqcStatus)} className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]">
                    <option value="Open">Open</option>
                    <option value="Passed">Passed</option>
                    <option value="Failed">Failed</option>
                    {canClose ? <option value="Closed">Closed</option> : null}
                  </select>
                </div>
                <div>
                  <label htmlFor="qa-rec-meas" className="block label-caps text-[var(--cep-text-muted)] mb-1">Measured (opt)</label>
                  <input id="qa-rec-meas" type="number" step="any" value={measuredValue} onChange={(e) => setMeasuredValue(e.target.value)} className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
                </div>
                <div>
                  <label htmlFor="qa-rec-targ" className="block label-caps text-[var(--cep-text-muted)] mb-1">Target &amp; Unit (opt)</label>
                  <div className="flex gap-1">
                    <input id="qa-rec-targ" type="number" step="any" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} className="w-2/3 h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
                    <input aria-label="Unit" type="text" value={unit} onChange={(e) => setUnit(e.target.value)} className="w-1/3 h-8 px-1.5 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
                  </div>
                </div>
                <div className="col-span-2">
                  <label htmlFor="qa-rec-notes" className="block label-caps text-[var(--cep-text-muted)] mb-1">Notes</label>
                  <input id="qa-rec-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]" />
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
                <CommandButton variant="secondary" size="sm" onClick={() => setAddOpen(false)}>Cancel</CommandButton>
                <CommandButton type="submit" variant="primary" size="sm" disabled={saving}>
                  <Plus className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save Record'}
                </CommandButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete QA/QC Record"
        description={deleteTarget ? `Delete QA/QC record ${deleteTarget.recordNo} (${deleteTarget.title})?` : ''}
        confirmLabel="Delete Record"
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
