import test from 'node:test';
import assert from 'node:assert/strict';
import { CURRENT_SCHEMA_VERSION, InMemoryStorageAdapter } from '../src/db/storageAdapter';
import { MODULES_REGISTRY } from '../src/modules/registry';
import { hasPermission, validateProjectInput } from '../src/security/rbac';
import { computeDashboardMetrics, formatCompactCurrency } from '../src/services/dashboardMetrics';
import { WorkspaceService } from '../src/services/workspaceService';

test('MODULES_REGISTRY contains all 25 unique modules', () => {
  assert.equal(MODULES_REGISTRY.length, 25);
  const ids = new Set(MODULES_REGISTRY.map((m) => m.id));
  assert.equal(ids.size, 25);
});

test('RBAC permissions enforce role boundaries', () => {
  assert.equal(hasPermission('principal_engineer', 'project:delete'), true);
  assert.equal(hasPermission('principal_engineer', 'backup:restore'), true);
  assert.equal(hasPermission('quantity_surveyor', 'boq:edit'), true);
  assert.equal(hasPermission('quantity_surveyor', 'project:delete'), false);
  assert.equal(hasPermission('viewer', 'project:create'), false);
  assert.equal(hasPermission('viewer', 'calc:run'), true);
});

test('validateProjectInput rejects invalid dates and empty names', () => {
  const errors = validateProjectInput({
    code: '',
    name: 'AB',
    contractAmount: -100,
    budget: 500,
    startDate: '2026-12-01',
    completionDate: '2026-11-01',
  });
  assert.equal(errors.length, 4);
});

test('WorkspaceService initializes current schema, persists projects, logs audit/sync, and restores backups', async () => {
  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db);

  const snap1 = await service.initialize();
  assert.equal(snap1.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(snap1.projects.length, 4);
  assert.equal(snap1.metrics.totalProjects, 4);
  assert.equal(snap1.metrics.activeProjects, 2);
  assert.equal(snap1.metrics.completedProjects, 1);
  assert.equal(snap1.metrics.pendingProjects, 1);

  const principal = snap1.users.find((u) => u.role === 'principal_engineer')!;
  const viewer = snap1.users.find((u) => u.role === 'viewer')!;

  // Viewer cannot create projects
  await assert.rejects(
    () =>
      service.createProject(viewer, {
        code: 'TEST-01',
        name: 'Unauthorized Project',
        clientName: 'Client',
        location: 'Site',
        contractAmount: 1000,
        budget: 900,
        currency: 'PKR',
        startDate: '2026-11-15',
        completionDate: '2027-01-15',
        status: 'Active',
        progress: 0,
        designCode: 'ACI 318',
        unitSystem: 'SI',
      }),
    /Permission denied/
  );

  // Principal creates project -> metrics, consultant, dates & sync queue update
  const created = await service.createProject(principal, {
    code: 'HYD-2026-099',
    name: 'Mardan Canal Lining & Head Regulator',
    clientName: 'Irrigation Dept',
    consultantName: 'NESPAK Hydraulic Consultants',
    contractorName: 'Frontier Civil Works',
    location: 'Mardan',
    contractAmount: 100_000_000,
    budget: 95_000_000,
    currency: 'PKR',
    startDate: '2026-11-15',
    completionDate: '2027-06-30',
    status: 'Active',
    progress: 12,
    designCode: 'ACI 318',
    unitSystem: 'SI',
  });
  assert.equal(created.consultantName, 'NESPAK Hydraulic Consultants');
  assert.equal(created.contractorName, 'Frontier Civil Works');
  assert.equal(created.startDate, '2026-11-15');
  assert.equal(created.completionDate, '2027-06-30');

  // Viewer cannot edit projects
  await assert.rejects(
    () =>
      service.updateProject(viewer, created.id, {
        code: created.code,
        name: created.name,
        clientName: created.clientName,
        consultantName: 'Unauthorized Consultant',
        contractorName: created.contractorName,
        location: created.location,
        contractAmount: created.contractAmount,
        budget: created.budget,
        currency: created.currency,
        startDate: '2026-12-01',
        completionDate: '2027-09-30',
        status: created.status,
        progress: created.progress,
        designCode: created.designCode,
        unitSystem: created.unitSystem,
      }),
    /Permission denied/
  );

  // Principal updates consultant, start date, and finish date
  const updated = await service.updateProject(principal, created.id, {
    code: created.code,
    name: created.name,
    clientName: created.clientName,
    consultantName: 'Khyber Engineering Consultants',
    contractorName: 'Frontier Civil Works',
    location: created.location,
    contractAmount: created.contractAmount,
    budget: created.budget,
    currency: created.currency,
    startDate: '2027-01-10',
    completionDate: '2028-02-20',
    status: created.status,
    progress: 25,
    designCode: created.designCode,
    unitSystem: created.unitSystem,
  });
  assert.equal(updated.consultantName, 'Khyber Engineering Consultants');
  assert.equal(updated.startDate, '2027-01-10');
  assert.equal(updated.completionDate, '2028-02-20');
  assert.equal(updated.version, 2);

  // Invalid date formats and missing dates are rejected
  const badDateErrors = validateProjectInput({
    code: 'DT-01',
    name: 'Date Validation Check',
    contractAmount: 1000,
    budget: 900,
    startDate: '2026-02-31',
    completionDate: '',
  });
  assert.equal(badDateErrors.length, 2);

  const snap2 = await service.getSnapshot();
  assert.equal(snap2.metrics.totalProjects, 5);
  assert.equal(snap2.metrics.activeProjects, 3);
  assert.equal(snap2.metrics.pendingSyncCount, 1);
  assert.ok(snap2.auditLogs.some((l) => l.entityId === created.id && l.action === 'CREATE'));
  assert.ok(snap2.auditLogs.some((l) => l.entityId === created.id && l.action === 'UPDATE'));

  // Export & restore backup
  const backup = await service.exportBackup(principal);
  assert.equal(backup.data.projects.length, 5);

  await service.deleteProject(principal, created.id);
  const snap3 = await service.getSnapshot();
  assert.equal(snap3.metrics.totalProjects, 4);

  await service.importBackup(principal, backup);
  const snap4 = await service.getSnapshot();
  assert.equal(snap4.metrics.totalProjects, 5);
});

test('computeDashboardMetrics excludes Archived projects and sums BOQ accurately', () => {
  const metrics = computeDashboardMetrics({
    projects: [
      {
        id: 'p1',
        code: 'P1',
        name: 'Active Proj',
        clientName: 'C',
        consultantName: 'Co',
        contractorName: 'Con',
        location: 'L',
        contractAmount: 1000,
        budget: 800,
        currency: 'USD',
        startDate: '2026-01-01',
        completionDate: '2026-12-31',
        status: 'Active',
        progress: 50,
        designCode: 'ACI 318',
        unitSystem: 'SI',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-02T00:00:00Z',
        version: 1,
        syncState: 'synced',
      },
      {
        id: 'p2',
        code: 'P2',
        name: 'Archived Proj',
        clientName: 'C',
        consultantName: 'Co',
        contractorName: 'Con',
        location: 'L',
        contractAmount: 9999,
        budget: 9999,
        currency: 'USD',
        startDate: '2025-01-01',
        completionDate: '2025-12-31',
        status: 'Archived',
        progress: 100,
        designCode: 'ACI 318',
        unitSystem: 'SI',
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-02T00:00:00Z',
        version: 1,
        syncState: 'synced',
      },
    ],
    boqItems: [
      {
        id: 'b1',
        projectId: 'p1',
        itemNo: '1',
        category: 'Concrete',
        description: 'PCC',
        unit: 'm3',
        quantity: 10,
        rate: 25,
        amount: 250,
        mrsCode: 'M1',
        isNSI: false,
        sourceOfRate: 'Verified Official MRS Rate',
        rateApprovalStatus: 'Approved',
        mrsRateId: 'mrs-1',
        mrsEdition: '2025',
        mrsDistrict: 'Peshawar',
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
        syncState: 'synced',
      },
      {
        id: 'b2',
        projectId: 'p2',
        itemNo: '2',
        category: 'Concrete',
        description: 'Archived BOQ',
        unit: 'm3',
        quantity: 10,
        rate: 500,
        amount: 5000,
        mrsCode: 'M2',
        isNSI: false,
        sourceOfRate: 'Verified Official MRS Rate',
        rateApprovalStatus: 'Approved',
        mrsRateId: 'mrs-2',
        mrsEdition: '2025',
        mrsDistrict: 'Peshawar',
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
        version: 1,
        syncState: 'synced',
      },
      {
        id: 'b3',
        projectId: 'p1',
        itemNo: '3',
        category: 'Special',
        description: 'Unapproved NSI Item',
        unit: 'm3',
        quantity: 10,
        rate: 90,
        amount: 900, // Even if a forged amount were present in raw data, certified total must ignore it
        mrsCode: 'NSI-3',
        isNSI: true,
        sourceOfRate: 'NSI — Rate Required',
        rateApprovalStatus: 'Draft',
        isRateLocked: true,
        eligibleForCertification: false,
        remarks: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
        syncState: 'synced',
      },
    ],
    tasks: [],
    documents: [],
    agents: [],
    auditLogs: [],
    syncQueue: [],
  });

  assert.equal(metrics.totalProjects, 1);
  assert.equal(metrics.totalContractAmount, 1000);
  assert.equal(metrics.totalBoqValue, 250);
  assert.equal(metrics.totalLockedBoqValue, 900);
  assert.equal(metrics.totalRawBoqValue, 1150);
  assert.equal(formatCompactCurrency(1_500_000, 'PKR'), 'PKR 1.50M');
});
