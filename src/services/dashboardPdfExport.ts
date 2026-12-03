import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  computeDashboardAnalytics,
  type AnalyticsScope,
  type DashboardAnalyticsResult,
} from './dashboardAnalytics';
import { formatCompactCurrency } from './dashboardMetrics';
import {
  downloadPdfResult,
  toPdfSafeText,
  type PdfExportActor,
  type PdfExportResult,
} from './pdfReportExporter';
import {
  computeProjectStatusSummary,
  type ProjectStatusSummaryResult,
} from './projectStatusSummary';
import type { ProjectRecord } from '../types/domain';
import type { WorkspaceSnapshot } from './workspaceService';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY?: number;
  };
};

export interface DashboardPdfExportOptions {
  snapshot: WorkspaceSnapshot;
  activeProject?: ProjectRecord | null;
  scope?: AnalyticsScope;
  actor: PdfExportActor;
  exportedAtIso?: string;
}

export interface DashboardPdfExportResult extends PdfExportResult {
  docCode: string;
  scope: AnalyticsScope;
  analytics: DashboardAnalyticsResult;
  statusSummary: ProjectStatusSummaryResult;
}

export interface DashboardPdfPreparedData {
  docCode: string;
  filename: string;
  title: string;
  subtitle: string;
  scope: AnalyticsScope;
  currency: string;
  exportedAtIso: string;
  targetProject: ProjectRecord | null;
  analytics: DashboardAnalyticsResult;
  statusSummary: ProjectStatusSummaryResult;
  scopedProjects: ProjectRecord[];
}

function formatMoney(amount: number, currency: string): string {
  if (!Number.isFinite(amount)) return `${currency} 0`;
  return `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
}

function formatIsoDate(iso: string | undefined): string {
  if (!iso) return '-';
  return iso.slice(0, 10);
}

function getNextY(doc: JsPdfWithAutoTable, fallbackY: number): number {
  const tableEnd = doc.lastAutoTable?.finalY;
  return typeof tableEnd === 'number' && Number.isFinite(tableEnd) ? tableEnd + 6 : fallbackY;
}

function drawDashboardHeader(
  doc: jsPDF,
  options: {
    docCode: string;
    title: string;
    subtitle: string;
    actor: PdfExportActor;
    exportedAtIso: string;
  }
): number {
  const pageW = doc.internal.pageSize.getWidth();

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 29, 'F');

  doc.setFillColor(2, 132, 199);
  doc.rect(0, 29, pageW, 1.3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(56, 189, 248);
  doc.text('CIVIL ENGINEER PRO  |  EXECUTIVE PROJECT DASHBOARD REPORT', 14, 9);

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(toPdfSafeText(options.docCode), pageW - 14, 9, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(toPdfSafeText(options.title), 14, 17.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(toPdfSafeText(options.subtitle), 14, 24);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Prepared By: ${toPdfSafeText(options.actor.name)} (${toPdfSafeText(options.actor.roleLabel)})`,
    14,
    36
  );
  doc.text(
    `Issued: ${options.exportedAtIso.replace('T', ' ').slice(0, 19)} UTC`,
    pageW - 14,
    36,
    { align: 'right' }
  );

  doc.setDrawColor(203, 213, 225);
  doc.line(14, 38.5, pageW - 14, 38.5);

  return 44;
}

function drawSectionHeading(doc: jsPDF, y: number, heading: string): number {
  const pageH = doc.internal.pageSize.getHeight();
  if (y > pageH - 32) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(toPdfSafeText(heading), 14, y);
  doc.setDrawColor(2, 132, 199);
  doc.line(14, y + 1.5, 72, y + 1.5);
  return y + 4.5;
}

function applyDashboardFooters(doc: jsPDF, docCode: string): number {
  const pageCount = doc.getNumberOfPages();
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.line(14, pageH - 13, pageW - 14, pageH - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `CIVIL ENGINEER PRO  |  ${toPdfSafeText(docCode)}  |  Dashboard Executive Summary`,
      14,
      pageH - 8
    );
    doc.text(`Page ${i} of ${pageCount}`, pageW - 14, pageH - 8, { align: 'right' });
  }
  return pageCount;
}

export function buildDashboardPdfReportData(
  options: DashboardPdfExportOptions
): DashboardPdfPreparedData {
  const exportedAtIso = options.exportedAtIso ?? new Date().toISOString();
  const dateStamp = exportedAtIso.slice(0, 10);

  const nonArchived = options.snapshot.projects.filter((p) => p.status !== 'Archived');
  const requestedProject = options.activeProject ?? null;
  const effectiveScope: AnalyticsScope =
    options.scope === 'all_projects'
      ? 'all_projects'
      : requestedProject
      ? 'active_project'
      : 'all_projects';

  const targetProject = effectiveScope === 'active_project' ? requestedProject : null;
  const scopedProjects = targetProject ? [targetProject] : nonArchived;

  const analytics = computeDashboardAnalytics({
    scope: effectiveScope,
    activeProjectId: targetProject?.id ?? null,
    projects: options.snapshot.projects,
    tasks: options.snapshot.tasks,
    currency: options.snapshot.settings.currency,
  });

  const statusSummary = computeProjectStatusSummary({
    scope: targetProject ? 'active_project' : 'active_portfolio',
    activeProjectId: targetProject?.id ?? null,
    currency: options.snapshot.settings.currency,
    projects: options.snapshot.projects,
    boqItems: options.snapshot.boqItems,
    rateAnalyses: options.snapshot.rateAnalyses,
    mrsRates: options.snapshot.mrsRates,
    measurementSheets: options.snapshot.measurementSheets,
    calculations: options.snapshot.calculations,
    tasks: options.snapshot.tasks,
    qaqcRecords: options.snapshot.qaqcRecords,
    surveyPoints: options.snapshot.surveyPoints,
    gisLayers: options.snapshot.gisLayers,
    studioScenes: options.snapshot.studioScenes,
    cadRecords: options.snapshot.cadRecords,
    contractRecords: options.snapshot.contractRecords,
    documents: options.snapshot.documents,
  });

  const docCode = targetProject
    ? `CEP-DASH-${targetProject.code}-${dateStamp}`
    : `CEP-DASH-PORTFOLIO-${dateStamp}`;
  const safeFileBase = toPdfSafeText(docCode).replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `${safeFileBase}.pdf`;

  const title = targetProject
    ? `Project Dashboard Report: ${targetProject.code}`
    : 'Engineering Portfolio Dashboard Report';

  const subtitle = targetProject
    ? `${targetProject.name} | ${targetProject.location} | ${targetProject.designCode} | ${targetProject.unitSystem}`
    : `${nonArchived.length} Active/Tracked Projects | ${options.snapshot.settings.defaultDesignCode} | ${options.snapshot.settings.unitSystem} (${analytics.currency})`;

  return {
    docCode,
    filename,
    title,
    subtitle,
    scope: effectiveScope,
    currency: analytics.currency,
    exportedAtIso,
    targetProject,
    analytics,
    statusSummary,
    scopedProjects,
  };
}

export function generateDashboardPdfReport(
  options: DashboardPdfExportOptions
): DashboardPdfExportResult {
  const prepared = buildDashboardPdfReportData(options);
  const { snapshot } = options;
  const { metrics } = snapshot;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  let y = drawDashboardHeader(doc, {
    docCode: prepared.docCode,
    title: prepared.title,
    subtitle: prepared.subtitle,
    actor: options.actor,
    exportedAtIso: prepared.exportedAtIso,
  });

  // 01. Executive Dashboard KPIs
  y = drawSectionHeading(doc, y, '01. EXECUTIVE PORTFOLIO & DASHBOARD KPIs');
  autoTable(doc, {
    startY: y,
    head: [['Metric', 'Value', 'Metric', 'Value']],
    body: [
      [
        'Total / Active Projects',
        `${metrics.totalProjects} total (${metrics.activeProjects} active, ${metrics.completedProjects} completed)`,
        'Pending / Hold Projects',
        `${metrics.pendingProjects} project(s) | ${metrics.pendingTasks} open tasks`,
      ],
      [
        'Portfolio Contract Value',
        formatMoney(prepared.statusSummary.totalContractAmount, prepared.currency),
        'Approved Project Budget',
        formatMoney(prepared.statusSummary.totalBudget, prepared.currency),
      ],
      [
        'Certified BOQ Valuation',
        formatMoney(prepared.statusSummary.certifiedBoqAmount, prepared.currency),
        'Locked / Raw BOQ',
        `${formatMoney(prepared.statusSummary.lockedBoqAmount, prepared.currency)} locked / ${formatMoney(prepared.statusSummary.rawBoqAmount, prepared.currency)} raw`,
      ],
      [
        'Overall Health & Progress',
        `${prepared.statusSummary.overallHealthLabel} (${prepared.statusSummary.overallProgress.toFixed(1)}%)`,
        'Active Engineering Modules',
        `${prepared.statusSummary.activeModulesCount} of ${prepared.statusSummary.modules.length} (${prepared.statusSummary.totalEngineeringRecords} records)`,
      ],
    ],
    theme: 'grid',
    margin: { left: 14, right: 14 },
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 8 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 40, textColor: [51, 65, 85] },
      1: { cellWidth: 51, textColor: [15, 23, 42] },
      2: { fontStyle: 'bold', cellWidth: 40, textColor: [51, 65, 85] },
      3: { cellWidth: 51, textColor: [15, 23, 42] },
    },
  });

  // 02. Budget Burn Rate & Earned Value (EVM) Analytics
  y = getNextY(doc, y + 32);
  const { analytics } = prepared;
  const cpiText = analytics.cpi !== null ? analytics.cpi.toFixed(2) : 'N/A';
  const spiText = analytics.spi !== null ? analytics.spi.toFixed(2) : 'N/A';

  y = drawSectionHeading(
    doc,
    y,
    `02. BUDGET BURN & EARNED VALUE TELEMETRY (BURN: ${analytics.burnRatePct.toFixed(1)}% | CPI: ${cpiText} | SPI: ${spiText})`
  );
  autoTable(doc, {
    startY: y,
    head: [
      [
        'Planned Value (PV)',
        'Earned Value (EV)',
        'Actual Spend (AC)',
        'Cost Variance (EV-AC)',
        'Remaining Budget',
        'Milestones Done',
      ],
    ],
    body: [
      [
        formatCompactCurrency(analytics.totalPlannedValue, prepared.currency),
        formatCompactCurrency(analytics.totalEarnedValue, prepared.currency),
        formatCompactCurrency(analytics.totalActualSpend, prepared.currency),
        formatCompactCurrency(analytics.costVariance, prepared.currency),
        formatCompactCurrency(analytics.remainingBudget, prepared.currency),
        `${analytics.milestoneStats.completed} / ${analytics.milestoneStats.total} (${analytics.milestoneStats.avgCompletionPct.toFixed(1)}%)`,
      ],
    ],
    theme: 'grid',
    margin: { left: 14, right: 14 },
    styles: { fontSize: 8, cellPadding: 2.2, halign: 'right' },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5, halign: 'center' },
    bodyStyles: { font: 'courier', fontStyle: 'bold', textColor: [15, 23, 42] },
  });

  y = getNextY(doc, y + 18);
  const burnRows =
    analytics.projectBurns.length > 0
      ? analytics.projectBurns.map((pb) => [
          toPdfSafeText(pb.code),
          toPdfSafeText(pb.name),
          toPdfSafeText(pb.status),
          formatCompactCurrency(pb.budget, prepared.currency),
          formatCompactCurrency(pb.plannedValue, prepared.currency),
          formatCompactCurrency(pb.earnedValue, prepared.currency),
          formatCompactCurrency(pb.actualSpend, prepared.currency),
          `${pb.burnRatePct.toFixed(1)}%`,
          `${pb.progressPct.toFixed(1)}%`,
        ])
      : [['-', 'No non-archived projects in scope.', '-', '-', '-', '-', '-', '-', '-']];

  autoTable(doc, {
    startY: y,
    head: [['Code', 'Project', 'Status', 'Budget', 'PV', 'EV', 'Actual', 'Burn %', 'Prog %']],
    body: burnRows,
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 7.5 },
    columnStyles: {
      0: { font: 'courier', cellWidth: 22 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 17 },
      3: { halign: 'right', font: 'courier', cellWidth: 21 },
      4: { halign: 'right', font: 'courier', cellWidth: 19 },
      5: { halign: 'right', font: 'courier', cellWidth: 19 },
      6: { halign: 'right', font: 'courier', cellWidth: 19 },
      7: { halign: 'right', font: 'courier', cellWidth: 13 },
      8: { halign: 'right', font: 'courier', cellWidth: 13 },
    },
  });

  // 03. Active Engineering Modules Health Summary
  y = getNextY(doc, y + 28);
  y = drawSectionHeading(
    doc,
    y,
    `03. ACTIVE ENGINEERING MODULES STATUS (${prepared.statusSummary.modules.length} MODULES)`
  );
  autoTable(doc, {
    startY: y,
    head: [['Engineering Module', 'Discipline', 'Health', 'Primary Metric', 'Secondary Metric', 'Records', 'Issues']],
    body: prepared.statusSummary.modules.map((mod) => [
      toPdfSafeText(mod.moduleName),
      toPdfSafeText(mod.disciplineGroup),
      toPdfSafeText(mod.statusLabel),
      toPdfSafeText(mod.primaryMetric),
      toPdfSafeText(mod.secondaryMetric),
      String(mod.recordCount),
      String(mod.issueCount),
    ]),
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 34 },
      1: { cellWidth: 25 },
      2: { halign: 'center', cellWidth: 21, fontStyle: 'bold' },
      3: { cellWidth: 36 },
      4: { cellWidth: 'auto' },
      5: { halign: 'right', font: 'courier', cellWidth: 14 },
      6: { halign: 'right', font: 'courier', cellWidth: 12 },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const text = String(data.cell.raw ?? '');
        if (text === 'Blocker') {
          data.cell.styles.textColor = [185, 28, 28];
        } else if (text === 'Needs Review') {
          data.cell.styles.textColor = [180, 83, 9];
        } else if (text === 'On Track') {
          data.cell.styles.textColor = [21, 128, 61];
        } else if (text === 'In Progress') {
          data.cell.styles.textColor = [2, 132, 199];
        }
      }
    },
  });

  // 04. Milestones & Upcoming Engineering Deliverables
  y = getNextY(doc, y + 28);
  y = drawSectionHeading(
    doc,
    y,
    `04. SCHEDULED MILESTONES & DELIVERABLES (${analytics.milestones.length})`
  );
  const milestoneRows =
    analytics.milestones.length > 0
      ? analytics.milestones.slice(0, 20).map((m) => [
          formatIsoDate(m.dueDate),
          toPdfSafeText(m.projectCode),
          toPdfSafeText(m.fullTitle),
          toPdfSafeText(m.discipline),
          toPdfSafeText(m.priority),
          toPdfSafeText(m.status),
          `${m.progressPct}%`,
        ])
      : [['-', '-', 'No milestones scheduled for current scope.', '-', '-', '-', '-']];

  autoTable(doc, {
    startY: y,
    head: [['Due Date', 'Project', 'Deliverable / Milestone', 'Discipline', 'Priority', 'Status', 'Done']],
    body: milestoneRows,
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5 },
    columnStyles: {
      0: { font: 'courier', cellWidth: 21 },
      1: { font: 'courier', cellWidth: 22 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 23 },
      4: { halign: 'center', cellWidth: 17 },
      5: { halign: 'center', cellWidth: 21 },
      6: { halign: 'right', font: 'courier', cellWidth: 13 },
    },
  });

  // 05. Priority Action Items & Workspace Telemetry
  y = getNextY(doc, y + 26);
  y = drawSectionHeading(
    doc,
    y,
    `05. PRIORITY ACTION ITEMS (${prepared.statusSummary.actionItems.length}) & SYSTEM TELEMETRY`
  );

  if (prepared.statusSummary.actionItems.length > 0) {
    autoTable(doc, {
      startY: y,
      head: [['Severity', 'Module', 'Action Required', 'Engineering Detail']],
      body: prepared.statusSummary.actionItems.slice(0, 12).map((item) => [
        item.severity === 'critical' ? 'CRITICAL' : 'ATTENTION',
        toPdfSafeText(item.moduleId),
        toPdfSafeText(item.label),
        toPdfSafeText(item.detail),
      ]),
      theme: 'striped',
      rowPageBreak: 'avoid',
      margin: { top: 18, left: 14, right: 14, bottom: 18 },
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 21, halign: 'center', fontStyle: 'bold' },
        1: { font: 'courier', cellWidth: 34 },
        2: { cellWidth: 44, fontStyle: 'bold' },
        3: { cellWidth: 'auto' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 0) {
          const val = String(data.cell.raw ?? '');
          data.cell.styles.textColor = val === 'CRITICAL' ? [185, 28, 28] : [180, 83, 9];
        }
      },
    });
    y = getNextY(doc, y + 22);
  }

  autoTable(doc, {
    startY: y,
    head: [['System Telemetry', 'Current State', 'System Telemetry', 'Current State']],
    body: [
      [
        'IndexedDB Schema',
        `v${snapshot.schemaVersion} (Offline-First Authoritative)`,
        'Sync Outbox Queue',
        `${metrics.pendingSyncCount} pending / ${metrics.conflictSyncCount} conflicts`,
      ],
      [
        'Recent Documents',
        `${snapshot.documents.length} total (${metrics.recentDocuments.length} recent)`,
        'Audit Trail Events',
        `${snapshot.auditLogs.length} logged operations`,
      ],
    ],
    theme: 'grid',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 7.5 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 36, textColor: [51, 65, 85] },
      1: { cellWidth: 55 },
      2: { fontStyle: 'bold', cellWidth: 36, textColor: [51, 65, 85] },
      3: { cellWidth: 55 },
    },
  });

  const pageCount = applyDashboardFooters(doc, prepared.docCode);
  const bytes = new Uint8Array(doc.output('arraybuffer'));

  return {
    filename: prepared.filename,
    bytes,
    pageCount,
    title: prepared.title,
    docCode: prepared.docCode,
    scope: prepared.scope,
    analytics: prepared.analytics,
    statusSummary: prepared.statusSummary,
  };
}

export function exportDashboardPdfReport(
  options: DashboardPdfExportOptions
): DashboardPdfExportResult {
  const result = generateDashboardPdfReport(options);
  downloadPdfResult(result);
  return result;
}
