import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { solveCpmAndEvm } from '../engineering/construction';
import { summarizeBoqValuation } from '../engineering/quantitySurveying';
import { formatFileSize } from './domainValidators';
import { formatCompactCurrency } from './dashboardMetrics';
import type {
  BOQItemRecord,
  CalculationRecord,
  DocumentRecord,
  KnowledgeNoteRecord,
  ProjectRecord,
  QaqcRecord,
  TaskRecord,
} from '../types/domain';
import type { WorkspaceSnapshot } from './workspaceService';

export interface PdfExportResult {
  filename: string;
  bytes: Uint8Array;
  pageCount: number;
  title: string;
}

export interface PdfExportActor {
  name: string;
  roleLabel: string;
}

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY?: number;
  };
};

/**
 * Normalizes Unicode punctuation/math symbols to WinAnsi-safe equivalents
 * for built-in PDF Type1 Helvetica / Courier fonts so glyphs never render garbled.
 */
export function toPdfSafeText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '-';
  const raw = String(value).trim();
  if (!raw) return '-';
  return raw
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u00b3/g, '^3')
    .replace(/\u00b2/g, '^2')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e\u00a0-\u00ff]/g, ' ');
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

function drawDocumentHeader(
  doc: jsPDF,
  options: {
    documentCode: string;
    title: string;
    subtitle: string;
    actor: PdfExportActor;
    exportedAtIso: string;
  }
): number {
  const pageW = doc.internal.pageSize.getWidth();

  // Top engineering header band
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.rect(0, 0, pageW, 28, 'F');

  // Cyan technical rule under header
  doc.setFillColor(2, 132, 199); // Sky 600
  doc.rect(0, 28, pageW, 1.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(56, 189, 248);
  doc.text('CIVIL ENGINEER PRO  |  ENGINEERING CONTROL DOCUMENTATION', 14, 9);

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(toPdfSafeText(options.documentCode), pageW - 14, 9, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(toPdfSafeText(options.title), 14, 17.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(toPdfSafeText(options.subtitle), 14, 23.5);

  // Meta strip below banner
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Prepared By: ${toPdfSafeText(options.actor.name)} (${toPdfSafeText(options.actor.roleLabel)})`,
    14,
    35
  );
  doc.text(
    `Issued: ${options.exportedAtIso.replace('T', ' ').slice(0, 19)} UTC`,
    pageW - 14,
    35,
    { align: 'right' }
  );

  doc.setDrawColor(203, 213, 225);
  doc.line(14, 37.5, pageW - 14, 37.5);

  return 43;
}

function drawSectionHeading(doc: jsPDF, y: number, heading: string): number {
  const pageH = doc.internal.pageSize.getHeight();
  if (y > pageH - 30) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(toPdfSafeText(heading), 14, y);
  doc.setDrawColor(2, 132, 199);
  doc.line(14, y + 1.5, 62, y + 1.5);
  return y + 4.5;
}

function applyPageFooters(doc: jsPDF, documentCode: string): number {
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
      `CIVIL ENGINEER PRO  |  ${toPdfSafeText(documentCode)}  |  Controlled Engineering Record`,
      14,
      pageH - 8
    );
    doc.text(`Page ${i} of ${pageCount}`, pageW - 14, pageH - 8, { align: 'right' });
  }
  return pageCount;
}

export function generateDocumentRegisterPdf(options: {
  documents: DocumentRecord[];
  projects: ProjectRecord[];
  projectFilterLabel: string;
  typeFilter: string;
  searchQuery: string;
  actor: PdfExportActor;
  exportedAtIso?: string;
}): PdfExportResult {
  const exportedAtIso = options.exportedAtIso ?? new Date().toISOString();
  const dateStamp = exportedAtIso.slice(0, 10);
  const docCode = `CEP-DOC-REG-${dateStamp}`;
  const filename = `${docCode}.pdf`;
  const title = 'Document Control Register & Transmittal Report';

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const projectMap = new Map(options.projects.map((p) => [p.id, p]));

  const filterSummaryParts = [
    `Scope: ${options.projectFilterLabel}`,
    `Type: ${options.typeFilter === 'ALL' ? 'All Document Types' : options.typeFilter}`,
  ];
  if (options.searchQuery.trim()) {
    filterSummaryParts.push(`Search: "${options.searchQuery.trim()}"`);
  }

  let y = drawDocumentHeader(doc, {
    documentCode: docCode,
    title,
    subtitle: filterSummaryParts.join('  |  '),
    actor: options.actor,
    exportedAtIso,
  });

  const approvedCount = options.documents.filter((d) => d.status === 'Approved').length;
  const cloudCount = options.documents.filter((d) => Boolean(d.storagePath || d.downloadUrl)).length;
  const pendingCount = options.documents.filter((d) => d.syncState === 'pending').length;

  y = drawSectionHeading(doc, y, '01. REGISTER KPI SUMMARY');
  autoTable(doc, {
    startY: y,
    head: [['Filtered Documents', 'Approved', 'Attachments Linked', 'Pending Sync']],
    body: [[String(options.documents.length), String(approvedCount), String(cloudCount), String(pendingCount)]],
    theme: 'grid',
    margin: { left: 14, right: 14 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8.5 },
    bodyStyles: { fontSize: 9.5, fontStyle: 'bold', textColor: [15, 23, 42] },
  });

  y = getNextY(doc, y + 18);
  y = drawSectionHeading(doc, y, '02. ENGINEERING DOCUMENT REGISTER');

  const rows =
    options.documents.length > 0
      ? options.documents.map((item) => {
          const proj = projectMap.get(item.projectId);
          return [
            toPdfSafeText(item.docNo),
            toPdfSafeText(proj?.code ?? item.projectId),
            toPdfSafeText(item.type),
            toPdfSafeText(item.title),
            toPdfSafeText(item.revision),
            toPdfSafeText(item.status),
            toPdfSafeText(item.fileName ? `${item.fileName} (${formatFileSize(item.fileSize)})` : 'Metadata only'),
            toPdfSafeText(item.syncState.toUpperCase()),
          ];
        })
      : [['-', '-', '-', 'No documents match the current register filter.', '-', '-', '-', '-']];

  autoTable(doc, {
    startY: y,
    head: [['Doc No.', 'Project', 'Type', 'Title', 'Rev', 'Status', 'Attachment', 'Sync']],
    body: rows,
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 27, font: 'courier' },
      1: { cellWidth: 21, font: 'courier' },
      2: { cellWidth: 20 },
      3: { cellWidth: 'auto' },
      4: { cellWidth: 11, halign: 'center' },
      5: { cellWidth: 17 },
      6: { cellWidth: 30 },
      7: { cellWidth: 15, halign: 'center' },
    },
  });

  const pageCount = applyPageFooters(doc, docCode);
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  return { filename, bytes, pageCount, title };
}

export function generateSingleDocumentSummaryPdf(options: {
  document: DocumentRecord;
  project: ProjectRecord | null;
  actor: PdfExportActor;
  exportedAtIso?: string;
}): PdfExportResult {
  const exportedAtIso = options.exportedAtIso ?? new Date().toISOString();
  const docCode = `${options.document.docNo}-${options.document.revision}`;
  const safeFileBase = toPdfSafeText(docCode).replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `${safeFileBase}-Summary.pdf`;
  const title = `Document Control Cover Sheet: ${options.document.docNo}`;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  let y = drawDocumentHeader(doc, {
    documentCode: docCode,
    title: options.document.title,
    subtitle: `${options.document.type}  |  Revision ${options.document.revision}  |  Status: ${options.document.status}`,
    actor: options.actor,
    exportedAtIso,
  });

  y = drawSectionHeading(doc, y, '01. DOCUMENT METADATA & TRANSMITTAL RECORD');
  autoTable(doc, {
    startY: y,
    head: [['Field', 'Controlled Value']],
    body: [
      ['Document Number', toPdfSafeText(options.document.docNo)],
      ['Document Title', toPdfSafeText(options.document.title)],
      ['Document Type', toPdfSafeText(options.document.type)],
      ['Revision / Status', `${toPdfSafeText(options.document.revision)} | ${toPdfSafeText(options.document.status)}`],
      [
        'Parent Project',
        options.project
          ? `${toPdfSafeText(options.project.code)} - ${toPdfSafeText(options.project.name)}`
          : toPdfSafeText(options.document.projectId),
      ],
      ['Design Code / Units', options.project ? `${toPdfSafeText(options.project.designCode)} | ${options.project.unitSystem}` : '-'],
      ['Author / Originator', toPdfSafeText(options.document.author)],
      ['Attachment Filename', toPdfSafeText(options.document.fileName ?? 'Metadata record only')],
      ['Attachment Size / MIME', `${formatFileSize(options.document.fileSize)} | ${toPdfSafeText(options.document.mimeType ?? '-')}`],
      ['Storage Path', toPdfSafeText(options.document.storagePath ?? 'Local IndexedDB record')],
      ['Version / Sync State', `v${options.document.version} | ${options.document.syncState.toUpperCase()}`],
      ['Last Updated', formatIsoDate(options.document.updatedAt)],
    ],
    theme: 'grid',
    margin: { left: 14, right: 14 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold', textColor: [51, 65, 85] },
      1: { cellWidth: 'auto', textColor: [15, 23, 42] },
    },
  });

  const pageCount = applyPageFooters(doc, docCode);
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  return { filename, bytes, pageCount, title };
}

export function generateProjectSummaryPdf(options: {
  snapshot: WorkspaceSnapshot;
  projectId?: string | null;
  actor: PdfExportActor;
  exportedAtIso?: string;
}): PdfExportResult {
  const exportedAtIso = options.exportedAtIso ?? new Date().toISOString();
  const dateStamp = exportedAtIso.slice(0, 10);
  const targetProject =
    options.projectId && options.projectId !== 'ALL'
      ? options.snapshot.projects.find((p) => p.id === options.projectId) ?? null
      : null;

  const isSingleProject = Boolean(targetProject);
  const docCode = targetProject
    ? `CEP-PRJ-${targetProject.code}-${dateStamp}`
    : `CEP-PORTFOLIO-${dateStamp}`;
  const safeFileBase = toPdfSafeText(docCode).replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `${safeFileBase}.pdf`;
  const title = targetProject
    ? `Engineering Project Summary: ${targetProject.code}`
    : 'Engineering Portfolio & Project Summary Report';
  const subtitle = targetProject
    ? `${targetProject.name} | ${targetProject.designCode} | ${targetProject.unitSystem}`
    : `All Workspace Projects (${options.snapshot.projects.length}) | Offline-First Engineering OS`;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  let y = drawDocumentHeader(doc, {
    documentCode: docCode,
    title,
    subtitle,
    actor: options.actor,
    exportedAtIso,
  });

  const filterByProj = <T extends { projectId: string }>(items: T[]): T[] =>
    targetProject ? items.filter((item) => item.projectId === targetProject.id) : items;

  const boqItems: BOQItemRecord[] = filterByProj(options.snapshot.boqItems);
  const tasks: TaskRecord[] = filterByProj(options.snapshot.tasks);
  const qaqcRecords: QaqcRecord[] = filterByProj(options.snapshot.qaqcRecords);
  const calculations: CalculationRecord[] = filterByProj(options.snapshot.calculations);
  const documents: DocumentRecord[] = filterByProj(options.snapshot.documents);
  const fieldNotes: KnowledgeNoteRecord[] = options.snapshot.knowledgeNotes.filter(
    (n) =>
      n.category === 'Field Notes' &&
      (!targetProject ||
        n.codeRef.includes(targetProject.code) ||
        n.sourceCitation.includes(targetProject.code) ||
        n.tags.includes(targetProject.code))
  );

  // 01. Executive & Contract Summary
  if (targetProject) {
    y = drawSectionHeading(doc, y, '01. PROJECT EXECUTIVE & CONTRACT PROFILE');
    autoTable(doc, {
      startY: y,
      head: [['Parameter', 'Specification', 'Parameter', 'Specification']],
      body: [
        [
          'Project Code',
          toPdfSafeText(targetProject.code),
          'Status / Progress',
          `${targetProject.status} (${targetProject.progress}%)`,
        ],
        [
          'Project Name',
          toPdfSafeText(targetProject.name),
          'Design Code / Units',
          `${toPdfSafeText(targetProject.designCode)} | ${targetProject.unitSystem}`,
        ],
        [
          'Client',
          toPdfSafeText(targetProject.clientName),
          'Location',
          toPdfSafeText(targetProject.location),
        ],
        [
          'Consultant',
          toPdfSafeText(targetProject.consultantName),
          'Contractor',
          toPdfSafeText(targetProject.contractorName),
        ],
        [
          'Contract Amount',
          formatMoney(targetProject.contractAmount, targetProject.currency),
          'Approved Budget',
          formatMoney(targetProject.budget, targetProject.currency),
        ],
        [
          'Start Date',
          formatIsoDate(targetProject.startDate),
          'Completion Date',
          formatIsoDate(targetProject.completionDate),
        ],
      ],
      theme: 'grid',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 30, textColor: [51, 65, 85] },
        1: { cellWidth: 61 },
        2: { fontStyle: 'bold', cellWidth: 32, textColor: [51, 65, 85] },
        3: { cellWidth: 59 },
      },
    });
  } else {
    y = drawSectionHeading(doc, y, '01. ACTIVE PORTFOLIO OVERVIEW');
    const projRows = options.snapshot.projects.map((p) => [
      toPdfSafeText(p.code),
      toPdfSafeText(p.name),
      toPdfSafeText(p.status),
      `${p.progress}%`,
      toPdfSafeText(p.designCode),
      formatCompactCurrency(p.contractAmount, p.currency),
    ]);
    autoTable(doc, {
      startY: y,
      head: [['Code', 'Project Name', 'Status', 'Progress', 'Design Code', 'Contract Value']],
      body: projRows.length > 0 ? projRows : [['-', 'No projects registered', '-', '-', '-', '-']],
      theme: 'striped',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
      columnStyles: {
        0: { font: 'courier', cellWidth: 25 },
        3: { halign: 'right', cellWidth: 18 },
        5: { halign: 'right', font: 'courier', cellWidth: 28 },
      },
    });
  }

  // 02. BOQ & Quantity Surveying Summary
  const currency = targetProject?.currency ?? options.snapshot.projects[0]?.currency ?? 'PKR';
  const boqValuation = summarizeBoqValuation(boqItems, {
    rateAnalyses: options.snapshot.rateAnalyses,
    mrsRates: options.snapshot.mrsRates,
  });
  const nsiCount = boqItems.filter((item) => item.isNSI).length;

  y = getNextY(doc, y + 30);
  y = drawSectionHeading(
    doc,
    y,
    `02. BILL OF QUANTITIES SUMMARY (${boqItems.length} ITEMS | CERTIFIED: ${formatMoney(boqValuation.certifiedBoqAmount, currency)} | LOCKED: ${formatMoney(boqValuation.lockedBoqAmount, currency)} | RAW EST: ${formatMoney(boqValuation.rawBoqAmount, currency)} | NSI: ${nsiCount})`
  );
  autoTable(doc, {
    startY: y,
    head: [['Item No.', 'Description', 'Unit', 'Quantity', 'Rate', 'Certified Amount', 'MRS / NSI']],
    body:
      boqItems.length > 0
        ? boqItems.slice(0, 25).map((item, idx) => {
            const val = boqValuation.byItemId[item.id] ?? boqValuation.byItemId[`${item.itemNo}-${idx}`];
            const amtCell = val?.eligible
              ? formatMoney(val.certifiedAmount, currency)
              : `${formatMoney(0, currency)} [LOCKED: ${toPdfSafeText(val?.statusLabel ?? item.rateApprovalStatus ?? 'Draft')}]`;
            return [
              toPdfSafeText(item.itemNo),
              toPdfSafeText(item.description),
              toPdfSafeText(item.unit),
              item.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 }),
              item.rate.toLocaleString('en-US', { maximumFractionDigits: 2 }),
              amtCell,
              item.isNSI ? 'NSI' : toPdfSafeText(item.mrsCode ?? 'MRS'),
            ];
          })
        : [['-', 'No BOQ items recorded for this scope.', '-', '-', '-', '-', '-']],
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
    columnStyles: {
      0: { font: 'courier', cellWidth: 16 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 12, halign: 'center' },
      3: { cellWidth: 17, halign: 'right', font: 'courier' },
      4: { cellWidth: 19, halign: 'right', font: 'courier' },
      5: { cellWidth: 27, halign: 'right', font: 'courier' },
      6: { cellWidth: 30, halign: 'center' },
    },
  });

  // 03. Construction CPM & EVM Summary
  const cpm = solveCpmAndEvm(tasks);
  y = getNextY(doc, y + 25);
  y = drawSectionHeading(
    doc,
    y,
    `03. CONSTRUCTION SCHEDULE & EVM (DURATION: ${cpm.projectDurationDays}D | SPI: ${cpm.evm.spi.toFixed(2)} | CPI: ${cpm.evm.cpi.toFixed(2)})`
  );
  autoTable(doc, {
    startY: y,
    head: [['Activity', 'Dur', 'ES - EF', 'Float', 'Critical', 'Progress', 'Planned Value']],
    body:
      cpm.nodes.length > 0
        ? cpm.nodes.slice(0, 20).map((n) => [
            toPdfSafeText(n.task.title),
            `${n.durationDays}d`,
            `D${n.es} - D${n.ef}`,
            `${n.totalFloatDays}d`,
            n.isCritical ? 'YES' : 'No',
            `${n.task.progress}%`,
            formatMoney(n.task.plannedValue ?? 0, currency),
          ])
        : [['No schedule tasks recorded.', '-', '-', '-', '-', '-', '-']],
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
    columnStyles: {
      1: { halign: 'right', cellWidth: 12 },
      2: { halign: 'center', cellWidth: 18, font: 'courier' },
      3: { halign: 'right', cellWidth: 13 },
      4: { halign: 'center', cellWidth: 15 },
      5: { halign: 'right', cellWidth: 17 },
      6: { halign: 'right', cellWidth: 28, font: 'courier' },
    },
  });

  // 04. QA/QC & HSE Compliance Register
  const passedQaqc = qaqcRecords.filter((q) => q.status === 'Passed').length;
  const failedQaqc = qaqcRecords.filter((q) => q.status === 'Failed').length;
  y = getNextY(doc, y + 25);
  y = drawSectionHeading(
    doc,
    y,
    `04. QA/QC & HSE COMPLIANCE (${qaqcRecords.length} RECORDS | PASSED: ${passedQaqc} | FAILED: ${failedQaqc})`
  );
  autoTable(doc, {
    startY: y,
    head: [['Record No.', 'Type', 'Title / Location', 'Measured', 'Target', 'Status']],
    body:
      qaqcRecords.length > 0
        ? qaqcRecords.slice(0, 20).map((q) => [
            toPdfSafeText(q.recordNo),
            toPdfSafeText(q.recordType),
            toPdfSafeText(`${q.title} (${q.location})`),
            q.measuredValue !== undefined ? `${q.measuredValue} ${toPdfSafeText(q.unit ?? '')}`.trim() : '-',
            q.targetValue !== undefined ? `${q.targetValue} ${toPdfSafeText(q.unit ?? '')}`.trim() : '-',
            toPdfSafeText(q.status),
          ])
        : [['-', '-', 'No QA/QC or HSE records logged.', '-', '-', '-']],
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
    columnStyles: {
      0: { font: 'courier', cellWidth: 24 },
      1: { cellWidth: 19 },
      3: { halign: 'right', cellWidth: 24, font: 'courier' },
      4: { halign: 'right', cellWidth: 24, font: 'courier' },
      5: { halign: 'center', cellWidth: 17 },
    },
  });

  // 05. Engineering Calculations & Documents Register
  y = getNextY(doc, y + 25);
  y = drawSectionHeading(
    doc,
    y,
    `05. SAVED CALCULATIONS (${calculations.length}) & DOCUMENTS (${documents.length})`
  );
  const calcAndDocRows: string[][] = [
    ...calculations.slice(0, 10).map((c) => [
      'CALCULATION',
      toPdfSafeText(c.code),
      toPdfSafeText(c.title),
      toPdfSafeText(c.status),
      toPdfSafeText(
        Object.entries(c.results)
          .slice(0, 3)
          .map(([k, v]) => `${k}=${v}`)
          .join('; ')
      ),
    ]),
    ...documents.slice(0, 12).map((d) => [
      `DOC (${d.type})`,
      toPdfSafeText(`${d.docNo} ${d.revision}`),
      toPdfSafeText(d.title),
      toPdfSafeText(d.status),
      toPdfSafeText(d.fileName ?? 'Metadata record'),
    ]),
  ];
  autoTable(doc, {
    startY: y,
    head: [['Category', 'Reference / Code', 'Title', 'Status', 'Key Output / File']],
    body:
      calcAndDocRows.length > 0
        ? calcAndDocRows
        : [['-', '-', 'No saved calculations or documents for this scope.', '-', '-']],
    theme: 'striped',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: 14, right: 14, bottom: 18 },
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
    columnStyles: {
      0: { cellWidth: 26 },
      1: { font: 'courier', cellWidth: 31 },
      3: { halign: 'center', cellWidth: 20 },
    },
  });

  if (fieldNotes.length > 0 || isSingleProject) {
    y = getNextY(doc, y + 25);
    y = drawSectionHeading(doc, y, `06. SITE VISIT FIELD NOTES (${fieldNotes.length})`);
    autoTable(doc, {
      startY: y,
      head: [['Ref Code', 'Title', 'Observation Summary']],
      body:
        fieldNotes.length > 0
          ? fieldNotes.slice(0, 12).map((n) => [
              toPdfSafeText(n.codeRef),
              toPdfSafeText(n.title),
              toPdfSafeText(n.content),
            ])
          : [['-', 'No site visit field notes logged for this project.', '-']],
      theme: 'striped',
      rowPageBreak: 'avoid',
      margin: { top: 18, left: 14, right: 14, bottom: 18 },
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
      columnStyles: {
        0: { font: 'courier', cellWidth: 32 },
        1: { cellWidth: 42 },
      },
    });
  }

  const pageCount = applyPageFooters(doc, docCode);
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  return { filename, bytes, pageCount, title };
}

export function downloadPdfResult(result: PdfExportResult): void {
  const blobBytes = new Uint8Array(result.bytes.byteLength);
  blobBytes.set(result.bytes);
  const blob = new Blob([blobBytes.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
