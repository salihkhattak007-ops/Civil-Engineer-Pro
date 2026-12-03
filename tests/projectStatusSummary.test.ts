import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import { WorkspaceService } from '../src/services/workspaceService';
import { computeProjectStatusSummary } from '../src/services/projectStatusSummary';
import type { BOQItemRecord, CadRecord, CalculationRecord, QaqcRecord, TaskRecord } from '../src/types/domain';

test('Project Status Summary — Multi-Module Aggregation Engine', async (t) => {
  await t.test('1. Aggregates live seeded WorkspaceSnapshot cleanly for Active Project vs All Active Portfolio', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const snap = await service.initialize();

    const activeProjects = snap.projects.filter((p) => p.status === 'Active');
    assert.ok(activeProjects.length >= 2, 'Seed workspace should include at least 2 Active projects');
    const primaryActive = activeProjects[0]!;

    // Single active project scope
    const singleSummary = computeProjectStatusSummary({
      scope: 'active_project',
      activeProjectId: primaryActive.id,
      currency: snap.settings.currency,
      projects: snap.projects,
      boqItems: snap.boqItems,
      rateAnalyses: snap.rateAnalyses,
      mrsRates: snap.mrsRates,
      measurementSheets: snap.measurementSheets,
      calculations: snap.calculations,
      tasks: snap.tasks,
      qaqcRecords: snap.qaqcRecords,
      surveyPoints: snap.surveyPoints,
      gisLayers: snap.gisLayers,
      studioScenes: snap.studioScenes,
      cadRecords: snap.cadRecords,
      contractRecords: snap.contractRecords,
      documents: snap.documents,
    });

    assert.equal(singleSummary.includedProjects.length, 1);
    assert.equal(singleSummary.includedProjects[0].id, primaryActive.id);
    assert.equal(singleSummary.modules.length, 7);
    assert.equal(singleSummary.totalContractAmount, primaryActive.contractAmount);
    assert.equal(singleSummary.overallProgress, primaryActive.progress);
    assert.ok(singleSummary.activeModulesCount >= 1);
    assert.ok(singleSummary.totalEngineeringRecords >= 1);

    // Active portfolio scope (excludes Completed, Planning, Archived projects)
    const portfolioSummary = computeProjectStatusSummary({
      scope: 'active_portfolio',
      activeProjectId: primaryActive.id,
      currency: snap.settings.currency,
      projects: snap.projects,
      boqItems: snap.boqItems,
      rateAnalyses: snap.rateAnalyses,
      mrsRates: snap.mrsRates,
      measurementSheets: snap.measurementSheets,
      calculations: snap.calculations,
      tasks: snap.tasks,
      qaqcRecords: snap.qaqcRecords,
      surveyPoints: snap.surveyPoints,
      gisLayers: snap.gisLayers,
      studioScenes: snap.studioScenes,
      cadRecords: snap.cadRecords,
      contractRecords: snap.contractRecords,
      documents: snap.documents,
    });

    assert.equal(portfolioSummary.includedProjects.length, activeProjects.length);
    assert.equal(
      portfolioSummary.includedProjects.every((p) => p.status === 'Active'),
      true
    );
    const expectedContractSum = activeProjects.reduce((s, p) => s + p.contractAmount, 0);
    assert.equal(portfolioSummary.totalContractAmount, expectedContractSum);
    assert.ok(portfolioSummary.totalEngineeringRecords >= singleSummary.totalEngineeringRecords);
  });

  await t.test('2. Surfaces critical blockers across QA/QC failures, delayed tasks, CAD clashes, and quarantined BOQ anomalies', async () => {
    const now = '2026-11-30T12:00:00.000Z';
    const projId = 'proj-critical-1';

    const quarantinedBoq: BOQItemRecord = {
      id: 'boq-quar-1',
      projectId: projId,
      itemNo: '1.01',
      category: 'Concrete',
      description: 'Anomalous Rate Item',
      unit: 'm³',
      quantity: 10,
      rate: -500,
      amount: 0,
      mrsCode: 'NSI-1',
      isNSI: true,
      sourceOfRate: 'NSI — Rate Required',
      rateApprovalStatus: 'Draft',
      isRateLocked: true,
      eligibleForCertification: false,
      financialAnomaly: {
        code: 'NEGATIVE_RATE',
        field: 'rate',
        rawValueDescription: 'number(-500)',
        detectedAt: now,
        source: 'backup_restore',
        quarantined: true,
      },
      remarks: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    const delayedTask: TaskRecord = {
      id: 'task-del-1',
      projectId: projId,
      title: 'Pier Cap Reinforcement Pour',
      discipline: 'Structural',
      dueDate: '2026-11-25',
      status: 'Delayed',
      priority: 'Critical',
      assignee: 'Site Engineer',
      progress: 40,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    };

    const failedQaqc: QaqcRecord = {
      id: 'qaqc-fail-1',
      projectId: projId,
      recordNo: 'NCR-001',
      recordType: 'NCR',
      title: '28-day Cylinder Below f\'c',
      location: 'Pier P3',
      inspector: 'QA Inspector',
      measuredValue: 22,
      targetValue: 28,
      unit: 'MPa',
      status: 'Failed',
      notes: 'Requires core test verification',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    };

    const clashCad: CadRecord = {
      id: 'cad-clash-1',
      projectId: projId,
      modelNo: 'BIM-STR-01',
      kind: 'BIM_CLASH',
      title: 'Deck Duct Clash with Girder Tendon',
      discipline: 'Structural',
      layerCount: 18,
      entityCount: 1420,
      metrics: { clashes: 3 },
      status: 'Clash Flagged',
      notes: 'Resolve sleeve clearance',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    };

    const warnCalc: CalculationRecord = {
      id: 'calc-warn-1',
      projectId: projId,
      module: 'Structural',
      title: 'Beam Shear Check',
      code: 'ACI 318',
      inputs: { vu: 450 },
      results: { utilization: 1.05 },
      status: 'Warning',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    };

    const result = computeProjectStatusSummary({
      scope: 'active_project',
      activeProjectId: projId,
      currency: 'PKR',
      projects: [
        {
          id: projId,
          code: 'CRIT-01',
          name: 'Critical Viaduct Package',
          clientName: 'NHA',
          consultantName: 'CEC',
          contractorName: 'Builders',
          location: 'Peshawar',
          contractAmount: 250_000_000,
          budget: 240_000_000,
          currency: 'PKR',
          startDate: '2026-01-01',
          completionDate: '2027-06-30',
          status: 'Active',
          progress: 35,
          designCode: 'ACI 318',
          unitSystem: 'SI',
          createdAt: now,
          updatedAt: now,
          version: 1,
          syncState: 'synced',
        },
      ],
      boqItems: [quarantinedBoq],
      rateAnalyses: [],
      mrsRates: [],
      measurementSheets: [],
      calculations: [warnCalc],
      tasks: [delayedTask],
      qaqcRecords: [failedQaqc],
      surveyPoints: [],
      gisLayers: [],
      studioScenes: [],
      cadRecords: [clashCad],
      contractRecords: [],
      documents: [],
    });

    assert.equal(result.overallHealth, 'critical');
    assert.equal(result.criticalCount, 4, 'QS quarantined + Schedule delayed + QA/QC failed + CAD clash = 4 critical');
    assert.equal(result.attentionCount, 1, 'Design calculation warning = 1 attention');
    assert.equal(result.certifiedBoqAmount, 0, 'Quarantined BOQ must never inflate certified valuation');
    assert.equal(result.quarantinedBoqCount, 1);
    assert.ok(result.actionItems.length >= 3);
    assert.equal(result.modules.find((m) => m.id === 'mod-qs')?.statusLabel, 'Quarantined');
    assert.equal(result.modules.find((m) => m.id === 'mod-qaqc')?.health, 'critical');
    assert.equal(result.modules.find((m) => m.id === 'mod-cad')?.health, 'critical');
    assert.equal(result.modules.find((m) => m.id === 'mod-schedule')?.health, 'critical');
  });

  await t.test('3. Handles empty workspace with zero NaN and clean idle state', () => {
    const empty = computeProjectStatusSummary({
      scope: 'active_portfolio',
      activeProjectId: null,
      currency: 'PKR',
      projects: [],
      boqItems: [],
      rateAnalyses: [],
      mrsRates: [],
      measurementSheets: [],
      calculations: [],
      tasks: [],
      qaqcRecords: [],
      surveyPoints: [],
      gisLayers: [],
      studioScenes: [],
      cadRecords: [],
      contractRecords: [],
      documents: [],
    });

    assert.equal(empty.includedProjects.length, 0);
    assert.equal(empty.overallProgress, 0);
    assert.equal(empty.totalContractAmount, 0);
    assert.equal(empty.certifiedBoqAmount, 0);
    assert.equal(empty.overallHealth, 'idle');
    assert.equal(empty.activeModulesCount, 0);
    assert.equal(empty.totalEngineeringRecords, 0);
    assert.equal(empty.actionItems.length, 0);
  });
});
