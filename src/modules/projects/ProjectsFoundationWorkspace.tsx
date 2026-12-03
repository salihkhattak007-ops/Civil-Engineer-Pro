import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, MapPin, Pencil, Plus, Printer, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { NewProjectModal } from '../../components/common/NewProjectModal';
import { ProjectSiteMapOverlay } from './ProjectSiteMapOverlay';
import {
  CommandButton,
  DensityDataTable,
  PropertyGridRow,
  StatusPill,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import { hasPermission } from '../../security/rbac';
import { summarizeBoqValuation } from '../../engineering/quantitySurveying';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';
import type {
  BOQItemRecord,
  ContractRecord,
  DocumentRecord,
  ProjectRecord,
  TaskRecord,
} from '../../types/domain';

type ProjectDetailTab = 'overview' | 'boq-contracts' | 'schedule' | 'docs-cad' | 'report';

export function ProjectsFoundationWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    setActiveProjectId,
    setActiveModule,
    deleteProject,
    updateProjectCoordinates,
  } = useAppState();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [siteMapOpen, setSiteMapOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProjectRecord | null>(null);
  const [activeTab, setActiveTab] = useState<ProjectDetailTab>('overview');

  const projects = snapshot?.projects ?? [];
  const canCreate = activeUser ? hasPermission(activeUser.role, 'project:create') : false;
  const canEdit = activeUser ? hasPermission(activeUser.role, 'project:edit') : false;
  const canDelete = activeUser ? hasPermission(activeUser.role, 'project:delete') : false;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.consultantName.toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter]);

  const projectBoq = useMemo(
    () => (activeProject ? (snapshot?.boqItems ?? []).filter((b) => b.projectId === activeProject.id) : []),
    [activeProject, snapshot?.boqItems]
  );
  const projectContracts = useMemo(
    () =>
      activeProject
        ? (snapshot?.contractRecords ?? []).filter((c) => c.projectId === activeProject.id)
        : [],
    [activeProject, snapshot?.contractRecords]
  );
  const projectTasks = useMemo(
    () => (activeProject ? (snapshot?.tasks ?? []).filter((t) => t.projectId === activeProject.id) : []),
    [activeProject, snapshot?.tasks]
  );
  const projectDocs = useMemo(
    () =>
      activeProject ? (snapshot?.documents ?? []).filter((d) => d.projectId === activeProject.id) : [],
    [activeProject, snapshot?.documents]
  );
  const projectCad = useMemo(
    () =>
      activeProject ? (snapshot?.cadRecords ?? []).filter((c) => c.projectId === activeProject.id) : [],
    [activeProject, snapshot?.cadRecords]
  );
  const projectCalcs = useMemo(
    () =>
      activeProject
        ? (snapshot?.calculations ?? []).filter((c) => c.projectId === activeProject.id)
        : [],
    [activeProject, snapshot?.calculations]
  );
  const projectQaqc = useMemo(
    () =>
      activeProject
        ? (snapshot?.qaqcRecords ?? []).filter((q) => q.projectId === activeProject.id)
        : [],
    [activeProject, snapshot?.qaqcRecords]
  );

  const boqValuation = useMemo(
    () =>
      summarizeBoqValuation(projectBoq, {
        rateAnalyses: snapshot?.rateAnalyses,
        mrsRates: snapshot?.mrsRates,
      }),
    [projectBoq, snapshot?.rateAnalyses, snapshot?.mrsRates]
  );
  const boqTotalAmount = boqValuation.certifiedBoqAmount;
  const approvedVosAmount = useMemo(
    () =>
      projectContracts
        .filter((c) => c.kind === 'VO' && (c.status === 'Approved' || c.status === 'Active'))
        .reduce((sum, c) => sum + (c.amount || 0), 0),
    [projectContracts]
  );

  const columns: TableColumn<ProjectRecord>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => <span className="text-[var(--cep-vector)]">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Project Name',
      render: (r) => <span className="font-sans text-[12px] font-medium">{r.name}</span>,
    },
    {
      key: 'client',
      header: 'Client',
      render: (r) => (
        <span className="font-sans text-[12px] text-[var(--cep-text-secondary)]">{r.clientName}</span>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      render: (r) => (
        <span className="font-sans text-[11px] text-[var(--cep-text-muted)]">{r.location}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusPill
          tone={
            r.status === 'Active'
              ? 'vector'
              : r.status === 'Completed'
              ? 'ok'
              : r.status === 'On Hold'
              ? 'warn'
              : 'neutral'
          }
        >
          {r.status}
        </StatusPill>
      ),
    },
    {
      key: 'contract',
      header: 'Contract',
      align: 'right',
      render: (r) => formatCompactCurrency(r.contractAmount, r.currency),
    },
    {
      key: 'progress',
      header: 'Progress',
      align: 'right',
      render: (r) => `${r.progress.toFixed(1)}%`,
    },
    {
      key: 'sync',
      header: 'Sync',
      render: (r) => (
        <StatusPill
          tone={r.syncState === 'synced' ? 'ok' : r.syncState === 'conflict' ? 'err' : 'warn'}
        >
          {r.syncState}
        </StatusPill>
      ),
    },
    {
      key: 'del',
      header: 'Del',
      align: 'right',
      render: (r) =>
        canDelete ? (
          <button
            type="button"
            aria-label={`Delete project ${r.code}`}
            onClick={(e) => {
              e.stopPropagation();
              setDeleteTarget(r);
            }}
            className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : (
          '—'
        ),
    },
  ];

  const boqColumns: TableColumn<BOQItemRecord>[] = [
    { key: 'itemNo', header: 'Item', render: (r) => <span className="text-[var(--cep-vector)]">{r.itemNo}</span> },
    { key: 'cat', header: 'Category', render: (r) => r.category },
    { key: 'desc', header: 'Description', render: (r) => <span className="font-sans text-[11px]">{r.description}</span> },
    { key: 'qty', header: 'Qty', align: 'right', render: (r) => `${r.quantity} ${r.unit}` },
    {
      key: 'amt',
      header: 'Certified Amt',
      align: 'right',
      render: (r) => {
        const val = boqValuation.byItemId[r.id];
        return val?.eligible
          ? val.certifiedAmount.toLocaleString()
          : `0 (Locked: ${val?.statusLabel ?? r.rateApprovalStatus ?? 'Draft'})`;
      },
    },
  ];

  const contractColumns: TableColumn<ContractRecord>[] = [
    { key: 'ref', header: 'Ref No.', render: (r) => <span className="text-[var(--cep-vector)]">{r.refNo}</span> },
    { key: 'kind', header: 'Type', render: (r) => <StatusPill tone="neutral">{r.kind}</StatusPill> },
    { key: 'title', header: 'Title', render: (r) => <span className="font-sans text-[11px]">{r.title}</span> },
    { key: 'amt', header: 'Value', align: 'right', render: (r) => r.amount.toLocaleString() },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusPill tone={r.status === 'Approved' || r.status === 'Active' ? 'ok' : 'warn'}>
          {r.status}
        </StatusPill>
      ),
    },
  ];

  const taskColumns: TableColumn<TaskRecord>[] = [
    { key: 'title', header: 'Activity', render: (r) => <span className="font-sans text-[11px]">{r.title}</span> },
    { key: 'disc', header: 'Discipline', render: (r) => r.discipline },
    { key: 'due', header: 'Due Date', render: (r) => r.dueDate },
    { key: 'prog', header: 'Progress', align: 'right', render: (r) => `${r.progress}%` },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusPill
          tone={r.status === 'Completed' ? 'ok' : r.status === 'Delayed' ? 'err' : 'vector'}
        >
          {r.status}
        </StatusPill>
      ),
    },
  ];

  const docColumns: TableColumn<DocumentRecord>[] = [
    { key: 'docNo', header: 'Doc No.', render: (r) => <span className="text-[var(--cep-vector)]">{r.docNo}</span> },
    { key: 'type', header: 'Type', render: (r) => r.type },
    { key: 'title', header: 'Title', render: (r) => <span className="font-sans text-[11px]">{r.title}</span> },
    { key: 'rev', header: 'Rev', render: (r) => r.revision },
    { key: 'status', header: 'Status', render: (r) => <StatusPill tone={r.status === 'Approved' ? 'ok' : 'neutral'}>{r.status}</StatusPill> },
  ];

  const handleDownloadDossier = () => {
    if (!activeProject) return;
    const lines = [
      `# ENGINEERING PROJECT DOSSIER — ${activeProject.code}`,
      `Project: ${activeProject.name}`,
      `Client: ${activeProject.clientName}`,
      `Consultant: ${activeProject.consultantName}`,
      `Contractor: ${activeProject.contractorName}`,
      `Location: ${activeProject.location}`,
      `Contract Amount: ${activeProject.currency} ${activeProject.contractAmount.toLocaleString()}`,
      `Approved VOs: ${activeProject.currency} ${approvedVosAmount.toLocaleString()}`,
      `BOQ Certified Sum: ${activeProject.currency} ${boqTotalAmount.toLocaleString()} (Locked/Unverified Est: ${activeProject.currency} ${boqValuation.lockedBoqAmount.toLocaleString()} | Raw Total: ${activeProject.currency} ${boqValuation.rawBoqAmount.toLocaleString()})`,
      `Schedule Progress: ${activeProject.progress.toFixed(1)}% (${projectTasks.length} activities)`,
      `QA/QC Logs: ${projectQaqc.length} | Calculation Sheets: ${projectCalcs.length} | CAD Models: ${projectCad.length} | Documents: ${projectDocs.length}`,
      `Generated: ${new Date().toISOString()}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.code}-dossier.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
        <div>
          <p className="label-caps text-[var(--cep-vector)]">
            Module 02 · Project Management & Cross-Module Workspace
          </p>
          <h1 className="text-[18px] leading-[24px] font-semibold text-[var(--cep-text)]">
            Engineering Project Directory
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommandButton
            data-testid="open-site-map-btn"
            variant="secondary"
            size="sm"
            onClick={() => setSiteMapOpen(true)}
          >
            <MapPin className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            Site Map
          </CommandButton>
          {canCreate ? (
            <CommandButton variant="primary" size="sm" onClick={() => setModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              New Project
            </CommandButton>
          ) : null}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="h-3.5 w-3.5 text-[var(--cep-text-muted)] absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by code, name, client, consultant, or location..."
            aria-label="Filter projects"
            className="w-full h-8 pl-8 pr-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[12px] text-[var(--cep-text)]"
          />
        </div>
        <select
          aria-label="Filter by project status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[12px] text-[var(--cep-text)]"
        >
          <option value="ALL">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Planning">Planning</option>
          <option value="On Hold">On Hold</option>
          <option value="Completed">Completed</option>
          <option value="Archived">Archived</option>
        </select>
      </div>

      <DensityDataTable
        columns={columns}
        rows={filtered}
        selectedId={activeProject?.id ?? null}
        onSelectRow={(row) => void setActiveProjectId(row.id)}
        emptyTitle="No matching projects"
        emptyDescription="Adjust filters or create a new engineering project."
      />

      {activeProject ? (
        <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
          <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="label-caps text-[var(--cep-text-muted)] mr-2">
                Workspace · {activeProject.code}
              </span>
              {(
                [
                  ['overview', 'Overview & Stakeholders'],
                  ['boq-contracts', `BOQ (${projectBoq.length}) & Contracts (${projectContracts.length})`],
                  ['schedule', `CPM Schedule (${projectTasks.length})`],
                  ['docs-cad', `Docs (${projectDocs.length}) & CAD (${projectCad.length})`],
                  ['report', 'Project Dossier'],
                ] as const
              ).map(([tabKey, tabLabel]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`px-2 py-1 rounded-[3px] text-[11px] font-medium cursor-pointer transition-colors ${
                    activeTab === tabKey
                      ? 'bg-[var(--cep-vector)] text-slate-950'
                      : 'text-[var(--cep-text-secondary)] hover:bg-[var(--cep-bg)]'
                  }`}
                >
                  {tabLabel}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {canEdit ? (
                <CommandButton
                  size="sm"
                  variant="secondary"
                  onClick={() => setEditingProject(activeProject)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Project
                </CommandButton>
              ) : null}
              <CommandButton size="sm" variant="secondary" onClick={handleDownloadDossier}>
                <Download className="h-3.5 w-3.5" />
                Export MD
              </CommandButton>
            </div>
          </div>

          {activeTab === 'overview' ? (
            <div className="space-y-2 p-2">
              <div className="grid grid-cols-1 md:grid-cols-2 border border-[var(--cep-border)] rounded-[4px] overflow-hidden">
                <PropertyGridRow label="Client" value={activeProject.clientName} mono={false} />
                <PropertyGridRow label="Consultant" value={activeProject.consultantName} mono={false} />
                <PropertyGridRow label="Contractor" value={activeProject.contractorName} mono={false} />
                <PropertyGridRow label="Design Code" value={`${activeProject.designCode} (${activeProject.unitSystem})`} />
                <PropertyGridRow label="Contract Sum" value={formatCompactCurrency(activeProject.contractAmount, activeProject.currency)} />
                <PropertyGridRow label="Approved Budget" value={formatCompactCurrency(activeProject.budget, activeProject.currency)} />
                <PropertyGridRow label="Measured BOQ Total" value={formatCompactCurrency(boqTotalAmount, activeProject.currency)} />
                <PropertyGridRow label="Approved Variations" value={formatCompactCurrency(approvedVosAmount, activeProject.currency)} />
                <PropertyGridRow label="Start Date" value={activeProject.startDate} />
                <PropertyGridRow label="Finish Date" value={activeProject.completionDate} />
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <CommandButton size="sm" variant="secondary" onClick={() => setActiveModule('quantity-surveying')}>
                  <ExternalLink className="h-3 w-3" />
                  Open QS & BOQ
                </CommandButton>
                <CommandButton size="sm" variant="secondary" onClick={() => setActiveModule('contracts-procurement')}>
                  <ExternalLink className="h-3 w-3" />
                  Open Contracts
                </CommandButton>
                <CommandButton size="sm" variant="secondary" onClick={() => setActiveModule('construction-management')}>
                  <ExternalLink className="h-3 w-3" />
                  Open CPM Schedule
                </CommandButton>
                <CommandButton size="sm" variant="secondary" onClick={() => setActiveModule('documents-reports')}>
                  <ExternalLink className="h-3 w-3" />
                  Open Documents
                </CommandButton>
              </div>
            </div>
          ) : null}

          {activeTab === 'boq-contracts' ? (
            <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <p className="label-caps text-[var(--cep-text-muted)]">Project BOQ Line Items</p>
                <DensityDataTable
                  columns={boqColumns}
                  rows={projectBoq}
                  emptyTitle="No BOQ items linked"
                  emptyDescription="Add measured items in Module 04 (QS & BOQ)."
                />
              </div>
              <div className="space-y-1.5">
                <p className="label-caps text-[var(--cep-text-muted)]">Contracts, VOs & Purchase Orders</p>
                <DensityDataTable
                  columns={contractColumns}
                  rows={projectContracts}
                  emptyTitle="No contracts linked"
                  emptyDescription="Register contracts, VOs, and POs in Module 17."
                />
              </div>
            </div>
          ) : null}

          {activeTab === 'schedule' ? (
            <div className="p-3 space-y-2">
              <DensityDataTable
                columns={taskColumns}
                rows={projectTasks}
                emptyTitle="No schedule activities linked"
                emptyDescription="Create CPM activities in Module 14 (Construction Management)."
              />
            </div>
          ) : null}

          {activeTab === 'docs-cad' ? (
            <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <p className="label-caps text-[var(--cep-text-muted)]">Document Control Register</p>
                <DensityDataTable
                  columns={docColumns}
                  rows={projectDocs}
                  emptyTitle="No documents registered"
                  emptyDescription="Upload DPRs, RFIs, or drawings in Module 16."
                />
              </div>
              <div className="space-y-1.5">
                <p className="label-caps text-[var(--cep-text-muted)]">CAD/BIM & Engineering Summaries</p>
                <div className="border border-[var(--cep-border)] rounded-[4px] p-2.5 space-y-2 text-[12px]">
                  <div className="flex justify-between">
                    <span className="text-[var(--cep-text-muted)]">CAD/BIM Models</span>
                    <span className="font-mono-tech font-semibold">{projectCad.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--cep-text-muted)]">Saved Calculation Sheets</span>
                    <span className="font-mono-tech font-semibold">{projectCalcs.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--cep-text-muted)]">QA/QC & Concrete Cube Logs</span>
                    <span className="font-mono-tech font-semibold">{projectQaqc.length}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === 'report' ? (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="label-caps text-[var(--cep-text-muted)]">Executive Engineering Dossier</p>
                <CommandButton size="sm" variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  Print Summary
                </CommandButton>
              </div>
              <pre className="p-3 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)] font-mono-tech text-[11px] text-[var(--cep-text)] whitespace-pre-wrap overflow-x-auto">
{`PROJECT DOSSIER · ${activeProject.code}
Name:       ${activeProject.name}
Client:     ${activeProject.clientName}
Consultant: ${activeProject.consultantName}
Contractor: ${activeProject.contractorName}
Location:   ${activeProject.location}
Design Code:${activeProject.designCode} (${activeProject.unitSystem})
Contract:   ${activeProject.currency} ${activeProject.contractAmount.toLocaleString()}
Approved VO:${activeProject.currency} ${approvedVosAmount.toLocaleString()}
BOQ Sum:    ${activeProject.currency} ${boqTotalAmount.toLocaleString()}
Progress:   ${activeProject.progress.toFixed(1)}% (${projectTasks.length} CPM tasks | ${projectQaqc.length} QA/QC logs | ${projectCalcs.length} calc sheets)`}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}

      <NewProjectModal
        open={modalOpen || Boolean(editingProject)}
        initialProject={editingProject}
        onClose={() => {
          setModalOpen(false);
          setEditingProject(null);
        }}
      />

      <ProjectSiteMapOverlay
        open={siteMapOpen}
        projects={filtered.length > 0 ? filtered : projects}
        boqItems={snapshot?.boqItems ?? []}
        tasks={snapshot?.tasks ?? []}
        activeProjectId={activeProject?.id ?? null}
        onClose={() => setSiteMapOpen(false)}
        onSelectProject={(projectId) => void setActiveProjectId(projectId)}
        onPinProjectCoordinates={updateProjectCoordinates}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Project"
        description={`Confirm removal of ${deleteTarget?.code ?? ''} — ${deleteTarget?.name ?? ''}?`}
        confirmLabel="Delete Project"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteProject(deleteTarget.id).then(() => setDeleteTarget(null));
          }
        }}
      />
    </div>
  );
}
