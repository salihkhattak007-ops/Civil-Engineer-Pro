import React, { useMemo, useState } from 'react';
import {
  FileCode2,
  Plus,
  Trash2,
  Upload,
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
import { parseCadExchangeText } from '../../engineering/cadArchitecture';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { CadEntityKind, CadRecord, CadStatus } from '../../types/domain';

const SAMPLE_DXF = `0
SECTION
2
ENTITIES
0
LINE
8
STR-BEAMS
10
0.000
20
0.000
11
12.500
21
0.000
0
LINE
8
STR-COLS
10
0.000
20
0.000
11
0.000
21
4.200
0
TEXT
8
A-ANNO
10
2.500
20
1.800
40
0.35
1
PIER CAP P4
0
ENDSEC
0
EOF`;

function cadStatusTone(status: CadStatus): PillTone {
  if (status === 'Coordinated' || status === 'Issued') return 'ok';
  if (status === 'Clash Flagged') return 'err';
  return 'neutral';
}

export function CadBimWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createCadRecord,
    deleteCadRecord,
  } = useAppState();

  const projects = snapshot?.projects ?? [];
  const cadRecords = snapshot?.cadRecords ?? [];

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [rawCadText, setRawCadText] = useState(SAMPLE_DXF);
  const [modelNo, setModelNo] = useState('DXF-EX-2026-09');
  const [title, setTitle] = useState('Flyover Deck & Pier Reinforcement Exchange');
  const [kind, setKind] = useState<CadEntityKind>('DXF_EXCHANGE');
  const [status, setStatus] = useState<CadStatus>('Coordinated');
  const [notes, setNotes] = useState('Verified layer mapping against project structural template.');

  const [selectedCadId, setSelectedCadId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CadRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const targetProjectId = selectedProjectId || activeProject?.id || projects[0]?.id || '';
  const parsed = useMemo(() => parseCadExchangeText(rawCadText), [rawCadText]);

  const projectRecords = useMemo(
    () =>
      cadRecords
        .filter((r) => !targetProjectId || r.projectId === targetProjectId)
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)),
    [cadRecords, targetProjectId]
  );

  const selectedCad = useMemo(() => {
    if (selectedCadId) {
      const found = projectRecords.find((r) => r.id === selectedCadId);
      if (found) return found;
    }
    return projectRecords[0] ?? null;
  }, [projectRecords, selectedCadId]);

  if (!snapshot) return null;

  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawCadText(reader.result.slice(0, 120_000));
        setTitle(`${file.name} Exchange Import`);
        setStatusMessage({ tone: 'ok', text: `Parsed ${file.name} in local CAD exchange hub.` });
      }
    };
    reader.readAsText(file);
  };

  const handleSaveRecord = async () => {
    setStatusMessage(null);
    if (!targetProjectId) {
      setStatusMessage({ tone: 'err', text: 'Select a target project first.' });
      return;
    }
    setSaving(true);
    try {
      const created = await createCadRecord({
        projectId: targetProjectId,
        modelNo: modelNo.trim() || 'CAD-001',
        kind,
        title: title.trim() || 'CAD Exchange Package',
        discipline: 'CAD & BIM Coordination',
        layerCount: parsed.layerCount,
        entityCount: parsed.entityCount,
        metrics: {
          format: parsed.format,
          ...parsed.entityTypes,
        },
        status,
        notes,
      });
      setSelectedCadId(created.id);
      setStatusMessage({
        tone: 'ok',
        text: `Registered CAD package ${created.modelNo} locally in IndexedDB.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save CAD record.',
      });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await deleteCadRecord(target.id);
      if (selectedCadId === target.id) setSelectedCadId(null);
      setStatusMessage({ tone: 'ok', text: `Deleted CAD record ${target.modelNo}.` });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete CAD record.',
      });
    }
  };

  const columns: TableColumn<CadRecord>[] = [
    { key: 'modelNo', header: 'Model No.', render: (r) => <span className="text-[var(--cep-vector)]">{r.modelNo}</span> },
    { key: 'kind', header: 'Kind', render: (r) => r.kind },
    {
      key: 'title',
      header: 'Package Title',
      render: (r) => <span className="font-sans text-[12px] truncate block max-w-[240px]">{r.title}</span>,
    },
    { key: 'layers', header: 'Layers', align: 'right', render: (r) => r.layerCount },
    { key: 'entities', header: 'Entities', align: 'right', render: (r) => r.entityCount },
    { key: 'status', header: 'Status', render: (r) => <StatusPill tone={cadStatusTone(r.status)}>{r.status}</StatusPill> },
    {
      key: 'del',
      header: 'Del',
      align: 'right',
      render: (r) =>
        canSave ? (
          <button
            type="button"
            aria-label={`Delete CAD record ${r.modelNo}`}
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
              09 · CAD &amp; BIM EXCHANGE HUB
            </span>
            <StatusPill tone="vector">{parsed.format} Parser Ready</StatusPill>
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
            DXF / LandXML / CSV Exchange Inspector &amp; Clash Register
          </h1>
          <p className="text-[12px] text-[var(--cep-text-muted)]">
            Validate ASCII DXF entities, LandXML TIN vertices, and BIM coordination logs with local IndexedDB persistence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <CommandButton
            variant="primary"
            size="sm"
            disabled={!canSave || saving}
            onClick={() => void handleSaveRecord()}
          >
            <Plus className="h-3.5 w-3.5" />
            {saving ? 'Registering...' : 'Register CAD Record'}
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
            aria-label="Dismiss CAD status message"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
        <div className="lg:col-span-6 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between border-b border-[var(--cep-border-subtle)] pb-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <FileCode2 className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              CAD / LandXML Exchange Parser
            </span>
            <label className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] hover:border-[var(--cep-vector)] cursor-pointer">
              <Upload className="h-3 w-3 text-[var(--cep-vector)]" />
              Import .DXF / .XML
              <input
                type="file"
                accept=".dxf,.xml,.csv,.txt"
                onChange={handleFileImport}
                className="sr-only"
              />
            </label>
          </div>

          <textarea
            aria-label="DXF or LandXML raw exchange content"
            rows={8}
            value={rawCadText}
            onChange={(e) => setRawCadText(e.target.value)}
            className="w-full p-2 font-mono-tech text-[11px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
          />

          <div className="border border-[var(--cep-border-subtle)] rounded-[4px] overflow-hidden">
            <PropertyGridRow label="Detected Format" value={`${parsed.format} (${parsed.layerCount} layers · ${parsed.entityCount} entities)`} />
            <PropertyGridRow
              label="Layer Breakdown"
              value={parsed.layers.map((l) => `${l.name}:${l.count}`).join(' · ') || 'None'}
              wrap
            />
            <PropertyGridRow label="Parser Summary" value={parsed.sampleNotes} wrap mono={false} />
          </div>
        </div>

        <div className="lg:col-span-6 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-2.5 min-w-0">
          <div className="label-caps text-[var(--cep-text)] border-b border-[var(--cep-border-subtle)] pb-2">
            CAD / BIM Revision &amp; Clash Metadata
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="cad-project" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Project
              </label>
              <select
                id="cad-project"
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
              <label htmlFor="cad-model-no" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Model / Drawing No.
              </label>
              <input
                id="cad-model-no"
                type="text"
                value={modelNo}
                onChange={(e) => setModelNo(e.target.value)}
                className="w-full h-8 px-2 font-mono-tech text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label htmlFor="cad-kind" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Exchange Kind
              </label>
              <select
                id="cad-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as CadEntityKind)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="DXF_EXCHANGE">DXF_EXCHANGE</option>
                <option value="LANDXML_TIN">LANDXML_TIN</option>
                <option value="ARCH_PLAN">ARCH_PLAN</option>
                <option value="BIM_CLASH">BIM_CLASH</option>
              </select>
            </div>
            <div>
              <label htmlFor="cad-status" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Coordination Status
              </label>
              <select
                id="cad-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as CadStatus)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              >
                <option value="Draft">Draft</option>
                <option value="Coordinated">Coordinated</option>
                <option value="Clash Flagged">Clash Flagged</option>
                <option value="Issued">Issued</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cad-title" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Drawing / Model Title
              </label>
              <input
                id="cad-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cad-notes" className="block label-caps text-[var(--cep-text-muted)] mb-1">
                Clash / Coordination Notes
              </label>
              <input
                id="cad-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          <div className="border border-[var(--cep-border-subtle)] rounded-[4px] p-2.5 text-[11px] text-[var(--cep-text-muted)]">
            External Connectors (AutoCAD / Civil 3D / Revit / QGIS): Live desktop COM/IPC bridges are outside browser sandbox scope; exchange relies on standards-compliant ASCII DXF, LandXML 1.2, and CSV/XLSX packages persisted in local IndexedDB.
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 min-w-0">
        <DensityDataTable
          columns={columns}
          rows={projectRecords}
          selectedId={selectedCad?.id ?? null}
          onSelectRow={(row) => setSelectedCadId(row.id)}
          emptyTitle="No CAD/BIM records for selected project"
          emptyDescription="Parse a DXF/LandXML file above and click Register CAD Record."
        />

        {selectedCad ? (
          <aside className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
            <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 py-1.5 label-caps text-[var(--cep-text)]">
              CAD Package Inspector — {selectedCad.modelNo}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--cep-border-subtle)]">
              <div>
                <PropertyGridRow label="Title" value={selectedCad.title} wrap mono={false} />
                <PropertyGridRow label="Kind / Status" value={`${selectedCad.kind} · ${selectedCad.status}`} />
              </div>
              <div>
                <PropertyGridRow
                  label="Metrics"
                  value={Object.entries(selectedCad.metrics).map(([k, v]) => `${k}=${v}`).join(' · ')}
                  wrap
                />
                <PropertyGridRow label="Notes" value={selectedCad.notes || '—'} wrap mono={false} />
              </div>
            </div>
          </aside>
        ) : null}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete CAD Record"
        description={deleteTarget ? `Delete CAD record ${deleteTarget.modelNo} (${deleteTarget.title})?` : ''}
        confirmLabel="Delete CAD Record"
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
