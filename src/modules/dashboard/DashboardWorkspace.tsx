import React, { useState } from 'react';
import {
  Activity,
  Bot,
  Calculator,
  Compass,
  Database,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  HardDrive,
  Plus,
  RefreshCw,
  Ruler,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { NewProjectModal } from '../../components/common/NewProjectModal';
import {
  CommandButton,
  DensityDataTable,
  PropertyGridRow,
  StatusPill,
  type TableColumn,
} from '../../components/ui/TechnicalPrimitives';
import { hasPermission, ROLE_LABELS } from '../../security/rbac';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { useAppState } from '../../state/AppStateContext';
import type { ProjectRecord, TaskRecord } from '../../types/domain';
import { EngineeringUnitConverterWidget } from './EngineeringUnitConverterWidget';
import { ProEngineeringWorkbench } from './ProEngineeringWorkbench';
import { ProjectAnalyticsVisualization } from './ProjectAnalyticsVisualization';
import { ProjectCompletionBudgetD3Card } from './ProjectCompletionBudgetD3Card';
import { ProjectGanttChartCard } from './ProjectGanttChartCard';
import { ProjectStatusSummaryWidget } from './ProjectStatusSummaryWidget';

function projectStatusTone(status: ProjectRecord['status']) {
  if (status === 'Active') return 'vector';
  if (status === 'Completed') return 'ok';
  if (status === 'On Hold') return 'warn';
  return 'neutral';
}

function taskPriorityTone(priority: TaskRecord['priority']) {
  if (priority === 'Critical') return 'err';
  if (priority === 'High') return 'warn';
  if (priority === 'Medium') return 'vector';
  return 'neutral';
}

export function DashboardWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    setActiveProjectId,
    setActiveModule,
    deleteProject,
    createCalculation,
    syncNow,
    isOnline,
    backendHealth,
    storageInfo,
    refreshHealth,
    mobileViewMode,
  } = useAppState();

  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProjectRecord | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!snapshot) return null;

  const { metrics, settings } = snapshot;
  const canCreate = activeUser ? hasPermission(activeUser.role, 'project:create') : false;
  const canDelete = activeUser ? hasPermission(activeUser.role, 'project:delete') : false;

  const handleSync = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const result = await syncNow();
      setSyncMessage(result.message);
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleExportDashboardPdf = async () => {
    setExportingPdf(true);
    setPdfFeedback(null);
    try {
      const { exportDashboardPdfReport } = await import('../../services/dashboardPdfExport');
      const result = exportDashboardPdfReport({
        snapshot,
        activeProject,
        actor: {
          name: activeUser?.name ?? 'Workspace Operator',
          roleLabel: activeUser ? ROLE_LABELS[activeUser.role] : 'Engineer',
        },
      });
      setPdfFeedback({
        kind: 'ok',
        text: `Exported ${result.filename} (${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'}).`,
      });
    } catch (err) {
      setPdfFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate dashboard PDF report.',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const projectColumns: TableColumn<ProjectRecord>[] = [
    {
      key: 'code',
      header: 'Code',
      widthClass: 'whitespace-nowrap',
      render: (row) => (
        <span className="font-mono-tech text-[12px] font-medium text-[var(--cep-vector)] whitespace-nowrap">
          {row.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Project Title',
      render: (row) => (
        <span className="font-sans text-[12px] font-medium text-[var(--cep-text)] truncate block max-w-[240px] lg:max-w-[300px]">
          {row.name}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusPill tone={projectStatusTone(row.status)}>{row.status}</StatusPill>,
    },
    {
      key: 'contract',
      header: 'Contract',
      align: 'right',
      render: (row) => (
        <span className="whitespace-nowrap">
          {formatCompactCurrency(row.contractAmount, row.currency)}
        </span>
      ),
    },
    {
      key: 'progress',
      header: 'Progress',
      align: 'right',
      render: (row) => <span className="whitespace-nowrap">{row.progress.toFixed(1)}%</span>,
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1 whitespace-nowrap">
          <button
            type="button"
            aria-label={`Open ${row.name}`}
            onClick={(e) => {
              e.stopPropagation();
              void setActiveProjectId(row.id);
              setActiveModule('projects');
            }}
            className="px-1.5 py-0.5 text-[11px] rounded-[3px] border border-[var(--cep-border)] hover:border-[var(--cep-vector)] text-[var(--cep-text-secondary)] hover:text-[var(--cep-vector)] cursor-pointer"
          >
            Open
          </button>
          {canDelete ? (
            <button
              type="button"
              aria-label={`Delete ${row.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(row);
              }}
              className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  const deadlineColumns: TableColumn<TaskRecord>[] = [
    {
      key: 'dueDate',
      header: 'Due Date',
      render: (row) => <span className="whitespace-nowrap">{row.dueDate}</span>,
    },
    {
      key: 'title',
      header: 'Deliverable / Task',
      render: (row) => (
        <span className="font-sans text-[12px] text-[var(--cep-text)] truncate block max-w-[180px] sm:max-w-[220px]">
          {row.title}
        </span>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <StatusPill tone={taskPriorityTone(row.priority)}>{row.priority}</StatusPill>,
    },
    {
      key: 'progress',
      header: 'Done',
      align: 'right',
      render: (row) => <span className="whitespace-nowrap">{row.progress}%</span>,
    },
  ];

  return (
    <div className="p-4 space-y-4">
      {/* Top Action & Quick Tools Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-4 py-3 rounded-[6px]"
        style={{ boxShadow: 'var(--cep-shadow-card)' }}
      >
        <div className="min-w-0">
          <p className="label-caps text-[var(--cep-text-muted)]">Engineering Portfolio Overview</p>
          <h1 className="font-display text-[20px] leading-[26px] font-bold tracking-[-0.02em] text-[var(--cep-text)] mt-0.5">
            Command Dashboard
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => setActiveModule('civil-engineering')}
          >
            <Calculator className="h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
            Civil Calc
          </CommandButton>
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => setActiveModule('quantity-surveying')}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
            BOQ Grid
          </CommandButton>
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => setActiveModule('surveying-gis')}
          >
            <Compass className="h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
            Surveying
          </CommandButton>
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => setActiveModule('structural-engineering')}
          >
            <Ruler className="h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
            Structural
          </CommandButton>
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={() => setActiveModule('google-business')}
          >
            <Globe className="h-3.5 w-3.5 text-[var(--cep-text-muted)]" />
            Google Business
          </CommandButton>
          <CommandButton
            variant="secondary"
            size="sm"
            data-testid="export-dashboard-pdf-btn"
            aria-label="Export Dashboard PDF Report"
            title={
              activeProject
                ? `Export Dashboard PDF Report for ${activeProject.code}`
                : 'Export Portfolio Dashboard PDF Report'
            }
            disabled={exportingPdf}
            onClick={() => void handleExportDashboardPdf()}
          >
            <FileDown className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
            {exportingPdf ? 'Exporting…' : 'Export PDF'}
          </CommandButton>
          {canCreate ? (
            <CommandButton
              variant="primary"
              size="sm"
              onClick={() => setNewProjectOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              New Project
            </CommandButton>
          ) : null}
        </div>
      </div>

      {pdfFeedback ? (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[4px] border text-[12px] ${
            pdfFeedback.kind === 'ok'
              ? 'border-[var(--cep-ok-border)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
              : 'border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
          }`}
        >
          <span>{pdfFeedback.text}</span>
          <button
            type="button"
            onClick={() => setPdfFeedback(null)}
            className="text-[11px] font-medium hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Live Computed KPI Strip (strictly derived from IndexedDB records) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <KpiTile label="Total Projects" value={String(metrics.totalProjects)} sub="IndexedDB Live" />
        <KpiTile label="Active" value={String(metrics.activeProjects)} accent="vector" sub="In Execution" />
        <KpiTile label="Completed" value={String(metrics.completedProjects)} accent="ok" sub="Handed Over" />
        <KpiTile label="Pending" value={String(metrics.pendingProjects)} accent="warn" sub="Planning / Hold" />
        <KpiTile label="Pending Tasks" value={String(metrics.pendingTasks)} sub="Open Deliverables" />
        <KpiTile
          label="Contract Value"
          value={formatCompactCurrency(metrics.totalContractAmount, settings.currency)}
          sub="Portfolio Total"
        />
        <KpiTile
          label="Project Budget"
          value={formatCompactCurrency(metrics.totalBudget, settings.currency)}
          sub="Approved Cap"
        />
        <KpiTile
          label="Certified BOQ Value"
          value={formatCompactCurrency(metrics.totalBoqValue, settings.currency)}
          sub={
            metrics.totalLockedBoqValue > 0
              ? `Locked ${formatCompactCurrency(metrics.totalLockedBoqValue, settings.currency)} · Raw ${formatCompactCurrency(metrics.totalRawBoqValue, settings.currency)}`
              : `Avg Progress ${metrics.averageProgress}%`
          }
        />
      </div>

      {/* D3 Summary Card: Project Completion Percentages & Budget Status */}
      <ProjectCompletionBudgetD3Card
        snapshot={snapshot}
        activeProject={activeProject}
        onSelectProject={(projectId) => void setActiveProjectId(projectId)}
        onNavigateModule={setActiveModule}
      />

      {/* Project Schedule & Key Milestones Gantt Chart */}
      <ProjectGanttChartCard
        snapshot={snapshot}
        activeProject={activeProject}
        onSelectProject={(projectId) => void setActiveProjectId(projectId)}
        onNavigateModule={setActiveModule}
      />

      {/* Engineering Unit Converter Widget */}
      <EngineeringUnitConverterWidget unitSystem={settings.unitSystem} />

      {/* Pro Engineering Controls: EVM Forecasting, Concrete & Rebar Takeoff, Cross-Module Risk Register */}
      <ProEngineeringWorkbench
        snapshot={snapshot}
        activeProject={activeProject}
        unitSystem={settings.unitSystem}
        onNavigateModule={setActiveModule}
        onSaveCalculation={createCalculation}
      />

      {/* Recharts Visualization: Project Milestones & Budget Burn Rates */}
      <ProjectAnalyticsVisualization
        snapshot={snapshot}
        activeProject={activeProject}
        onNavigateModule={setActiveModule}
      />

      {/* High-Level Project Status Summary aggregating all active engineering modules */}
      <ProjectStatusSummaryWidget
        snapshot={snapshot}
        activeProject={activeProject}
        onNavigateModule={setActiveModule}
        canCreateProject={canCreate}
        onNewProject={() => setNewProjectOpen(true)}
      />

      {/* Full-width Recent Projects Table */}
      <section
        aria-label="Recent Projects"
        className={`space-y-1.5 ${mobileViewMode === 'inspect' ? 'hidden md:block' : 'block'}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderKanban className="h-4 w-4 text-[var(--cep-vector)]" />
            <h2 className="label-caps text-[var(--cep-text-secondary)]">
              Recent Projects ({metrics.recentProjects.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('projects')}
            className="text-[12px] text-[var(--cep-vector)] hover:underline cursor-pointer"
          >
            View All Projects
          </button>
        </div>
        <DensityDataTable
          columns={projectColumns}
          rows={metrics.recentProjects}
          selectedId={activeProject?.id ?? null}
          onSelectRow={(row) => void setActiveProjectId(row.id)}
          emptyTitle="No Projects Found"
          emptyDescription="Create your first civil engineering project to begin tracking BOQ, schedules, and calculations."
          emptyAction={
            canCreate ? (
              <CommandButton variant="primary" size="sm" onClick={() => setNewProjectOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                New Project
              </CommandButton>
            ) : undefined
          }
        />
      </section>

      {/* Main Bento Grid (7 / 5 split) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* Primary Data Column (7 cols on XL) */}
        <div className="xl:col-span-7 space-y-3">
          {/* Upcoming Deadlines */}
          <section
            aria-label="Upcoming Deadlines"
            className={`space-y-1.5 ${mobileViewMode === 'inspect' ? 'hidden md:block' : 'block'}`}
          >
            <div className="flex items-center justify-between">
              <h2 className="label-caps text-[var(--cep-text-secondary)]">
                Upcoming Engineering Deadlines ({metrics.upcomingDeadlines.length})
              </h2>
              <button
                type="button"
                onClick={() => setActiveModule('construction-management')}
                className="text-[12px] text-[var(--cep-vector)] hover:underline cursor-pointer"
              >
                Open Schedule
              </button>
            </div>
            <DensityDataTable
              columns={deadlineColumns}
              rows={metrics.upcomingDeadlines}
              emptyTitle="No Open Deadlines"
              emptyDescription="All scheduled deliverables are completed."
            />
          </section>

          {/* Recent Documents & Agent Activity Split */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <section
              className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
              style={{ boxShadow: 'var(--cep-shadow-card)' }}
            >
              <div className="flex items-center justify-between border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-8">
                <span className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
                  Recent Documents
                </span>
                <button
                  type="button"
                  onClick={() => setActiveModule('documents-reports')}
                  className="text-[11.5px] font-medium text-[var(--cep-vector)] hover:underline cursor-pointer"
                >
                  Open Hub
                </button>
              </div>
              <div className="divide-y divide-[var(--cep-border-subtle)]">
                {metrics.recentDocuments.map((doc) => (
                  <div key={doc.id} className="px-3 py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono-tech text-[11px] text-[var(--cep-vector)]">
                        {doc.docNo} · {doc.revision}
                      </p>
                      <p className="text-[12px] text-[var(--cep-text)] truncate">{doc.title}</p>
                    </div>
                    <StatusPill tone={doc.status === 'Approved' ? 'ok' : 'neutral'}>
                      {doc.status}
                    </StatusPill>
                  </div>
                ))}
              </div>
            </section>

            <section
              className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
              style={{ boxShadow: 'var(--cep-shadow-card)' }}
            >
              <div className="flex items-center justify-between border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-8">
                <span className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
                  AI Agent Activity
                </span>
                <button
                  type="button"
                  onClick={() => setActiveModule('ai-agents')}
                  className="text-[11px] text-[var(--cep-vector)] hover:underline cursor-pointer"
                >
                  Agent Center
                </button>
              </div>
              <div className="divide-y divide-[var(--cep-border-subtle)]">
                {metrics.agentActivity.map((agent) => (
                  <div key={agent.id} className="px-2.5 py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-[var(--cep-text)] truncate">
                        {agent.name}
                      </p>
                      <p className="text-[11px] text-[var(--cep-text-muted)] truncate">
                        {agent.lastTask}
                      </p>
                    </div>
                    <StatusPill tone={agent.status === 'Awaiting Approval' ? 'warn' : 'neutral'}>
                      {agent.status}
                    </StatusPill>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* Telemetry, System Health & Audit Column (5 cols on XL) */}
        <div className="xl:col-span-5 space-y-3">
          {/* System, Storage, DB & Cloud Sync Health */}
          <section
            aria-label="System and Database Health"
            className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
            style={{ boxShadow: 'var(--cep-shadow-card)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-8">
              <span className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
                System & Storage Health
              </span>
              <button
                type="button"
                aria-label="Refresh system health"
                onClick={() => void refreshHealth()}
                className="text-[var(--cep-text-muted)] hover:text-[var(--cep-vector)] cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>
            <div>
              <PropertyGridRow
                label="IndexedDB Engine"
                value={
                  <StatusPill tone="ok">Connected · v{snapshot.schemaVersion}</StatusPill>
                }
                mono={false}
              />
              <PropertyGridRow
                label="Browser Storage"
                value={
                  storageInfo.usageMb !== null
                    ? `${storageInfo.usageMb} MB / ${storageInfo.quotaMb ?? '?'} MB`
                    : 'Quota API N/A'
                }
              />
              <PropertyGridRow
                label="Network Mode"
                value={
                  <StatusPill tone={isOnline ? 'ok' : 'warn'}>
                    {isOnline ? 'Online' : 'Offline-First'}
                  </StatusPill>
                }
                mono={false}
              />
              <PropertyGridRow
                label="Backend Gateway"
                value={
                  <StatusPill tone={backendHealth.reachable ? 'ok' : 'err'}>
                    {backendHealth.reachable ? 'Healthy' : 'Unreachable'}
                  </StatusPill>
                }
                mono={false}
              />
              <PropertyGridRow
                label="Sync Outbox"
                value={`${metrics.pendingSyncCount} pending / ${metrics.conflictSyncCount} conflicts`}
              />
              <PropertyGridRow
                label="Persistence Mode"
                value={<StatusPill tone="ok">Offline-First IndexedDB</StatusPill>}
                mono={false}
              />
              <PropertyGridRow
                label="Gemini API Key"
                value={
                  backendHealth.providers?.geminiConfigured ? 'Configured (Server)' : 'Not Configured'
                }
              />
            </div>
            <div className="p-2.5 bg-[var(--cep-surface-alt)] border-t border-[var(--cep-border)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--cep-text-muted)] flex items-center gap-1">
                  <HardDrive className="h-3.5 w-3.5" />
                  Offline changes are preserved locally
                </span>
                <div className="flex items-center gap-1.5">
                  <CommandButton
                    variant="secondary"
                    size="sm"
                    disabled={syncing}
                    onClick={() => void handleSync()}
                  >
                    <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                    Sync Queue
                  </CommandButton>
                </div>
              </div>
              {syncMessage ? (
                <p className="font-mono-tech text-[11px] text-[var(--cep-vector)]">{syncMessage}</p>
              ) : null}
            </div>
          </section>

          {/* Recent Activities (Audit Log) */}
          <section
            className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
            style={{ boxShadow: 'var(--cep-shadow-card)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-8">
              <span className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
                Recent Audit Trail
              </span>
              <span className="font-mono-tech text-[10px] text-[var(--cep-text-unit)]">
                {snapshot.auditLogs.length} events
              </span>
            </div>
            <div className="divide-y divide-[var(--cep-border-subtle)] max-h-[260px] overflow-y-auto">
              {metrics.recentActivities.map((log) => (
                <div key={log.id} className="px-2.5 py-2 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tech text-[10px] text-[var(--cep-vector)]">
                      {log.action} · {log.entityType}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[var(--cep-text-unit)]">
                      {new Date(log.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[12px] text-[var(--cep-text)] leading-[16px]">{log.summary}</p>
                  <p className="text-[11px] text-[var(--cep-text-muted)]">{log.userName}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <NewProjectModal open={newProjectOpen} onClose={() => setNewProjectOpen(false)} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Project Record"
        description={`Confirm permanent removal of project ${deleteTarget?.code ?? ''} (${deleteTarget?.name ?? ''}) from local IndexedDB storage. This action is logged to the audit trail.`}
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

function KpiTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: 'vector' | 'ok' | 'warn';
}) {
  const valueColor =
    accent === 'vector'
      ? 'text-[var(--cep-vector)]'
      : accent === 'ok'
      ? 'text-[var(--cep-ok)]'
      : accent === 'warn'
      ? 'text-[var(--cep-warn)]'
      : 'text-[var(--cep-text)]';

  return (
    <div
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3.5 py-2.5 rounded-[6px]"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      <p className="label-caps text-[var(--cep-text-muted)] truncate">{label}</p>
      <p
        className={`font-display text-[20px] font-semibold leading-[26px] tracking-[-0.02em] tabular-nums mt-1 truncate ${valueColor}`}
      >
        {value}
      </p>
      <p className="text-[11.5px] leading-[15px] text-[var(--cep-text-unit)] mt-0.5 break-words" title={sub}>
        {sub}
      </p>
    </div>
  );
}
