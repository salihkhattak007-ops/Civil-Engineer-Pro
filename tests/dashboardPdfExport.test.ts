import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import {
  buildDashboardPdfReportData,
  generateDashboardPdfReport,
} from '../src/services/dashboardPdfExport';
import { WorkspaceService } from '../src/services/workspaceService';

test('buildDashboardPdfReportData derives portfolio and active-project metadata accurately', async () => {
  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db);
  const snapshot = await service.initialize();

  const portfolioData = buildDashboardPdfReportData({
    snapshot,
    activeProject: null,
    actor: { name: 'Engr. Tariq Mahmood, PE', roleLabel: 'Principal Civil Engineer' },
    exportedAtIso: '2026-12-01T08:30:00.000Z',
  });

  assert.equal(portfolioData.scope, 'all_projects');
  assert.equal(portfolioData.docCode, 'CEP-DASH-PORTFOLIO-2026-12-01');
  assert.equal(portfolioData.filename, 'CEP-DASH-PORTFOLIO-2026-12-01.pdf');
  assert.ok(portfolioData.scopedProjects.length > 0);
  assert.ok(portfolioData.statusSummary.modules.length >= 6);

  const firstProject = snapshot.projects[0]!;
  const projectData = buildDashboardPdfReportData({
    snapshot,
    activeProject: firstProject,
    actor: { name: 'Engr. Tariq Mahmood, PE', roleLabel: 'Principal Civil Engineer' },
    exportedAtIso: '2026-12-01T08:30:00.000Z',
  });

  assert.equal(projectData.scope, 'active_project');
  assert.equal(projectData.docCode, `CEP-DASH-${firstProject.code}-2026-12-01`);
  assert.equal(projectData.filename, `CEP-DASH-${firstProject.code}-2026-12-01.pdf`);
  assert.equal(projectData.scopedProjects.length, 1);
  assert.equal(projectData.scopedProjects[0]?.id, firstProject.id);
});

test('generateDashboardPdfReport produces valid multi-section PDF bytes for portfolio and active project scopes', async () => {
  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db);
  const snapshot = await service.initialize();

  const portfolioPdf = generateDashboardPdfReport({
    snapshot,
    activeProject: null,
    actor: { name: 'Engr. Tariq Mahmood, PE', roleLabel: 'Principal Civil Engineer' },
    exportedAtIso: '2026-12-01T08:30:00.000Z',
  });

  assert.equal(portfolioPdf.filename, 'CEP-DASH-PORTFOLIO-2026-12-01.pdf');
  assert.ok(portfolioPdf.pageCount >= 1);
  assert.ok(portfolioPdf.bytes.byteLength > 2000);
  const headerAscii = new TextDecoder().decode(portfolioPdf.bytes.slice(0, 8));
  assert.ok(headerAscii.startsWith('%PDF-'), `Expected PDF header, got: ${headerAscii}`);

  const activeProject = snapshot.projects.find((p) => p.status === 'Active') ?? snapshot.projects[0]!;
  const projectPdf = generateDashboardPdfReport({
    snapshot,
    activeProject,
    actor: { name: 'Engr. Tariq Mahmood, PE', roleLabel: 'Principal Civil Engineer' },
    exportedAtIso: '2026-12-01T08:30:00.000Z',
  });

  assert.equal(projectPdf.filename, `CEP-DASH-${activeProject.code}-2026-12-01.pdf`);
  assert.ok(projectPdf.pageCount >= 1);
  assert.ok(projectPdf.bytes.byteLength > 2000);
  const projHeaderAscii = new TextDecoder().decode(projectPdf.bytes.slice(0, 8));
  assert.ok(projHeaderAscii.startsWith('%PDF-'));
});

test('generateDashboardPdfReport handles empty projects cleanly without throwing', async () => {
  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db);
  const snapshot = await service.initialize();
  const emptySnapshot = {
    ...snapshot,
    projects: [],
    boqItems: [],
    tasks: [],
    qaqcRecords: [],
    calculations: [],
    documents: [],
  };

  const emptyPdf = generateDashboardPdfReport({
    snapshot: emptySnapshot,
    activeProject: null,
    actor: { name: 'Viewer', roleLabel: 'Viewer' },
    exportedAtIso: '2026-12-01T08:30:00.000Z',
  });

  assert.equal(emptyPdf.filename, 'CEP-DASH-PORTFOLIO-2026-12-01.pdf');
  assert.ok(emptyPdf.pageCount >= 1);
  assert.ok(emptyPdf.bytes.byteLength > 1000);
});
