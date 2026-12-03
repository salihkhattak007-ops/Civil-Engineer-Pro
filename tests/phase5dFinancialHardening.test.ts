import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter, type WorkspaceBackupPayload } from '../src/db/storageAdapter';
import { seedInitialWorkspace } from '../src/db/seed';
import { WorkspaceService } from '../src/services/workspaceService';
import { computeDashboardMetrics } from '../src/services/dashboardMetrics';
import { evaluateAutomationWorkflow } from '../src/engineering/ecosystem';
import {
  calculateBoqItemAmount,
  compareBoqRevisionSnapshots,
  summarizeBoqByChapter,
  summarizeBoqValuation,
  validateBoqCertificationEligibility,
} from '../src/engineering/quantitySurveying';
import { createDefaultUsers } from '../src/security/rbac';
import type {
  BOQItemRecord,
  MRSRateRecord,
  ProjectRecord,
  RateAnalysisRecord,
} from '../src/types/domain';

function makeActiveProject(id = 'proj-sec-01', budget = 1_000_000): ProjectRecord {
  const now = '2026-11-17T00:00:00.000Z';
  return {
    id,
    code: `PRJ-${id}`,
    name: `Security Test Project ${id}`,
    clientName: 'Provincial Authority',
    consultantName: 'Khattak Civil & Partners',
    contractorName: 'Frontier Civil Works',
    location: 'Peshawar',
    contractAmount: budget * 1.2,
    budget,
    currency: 'PKR',
    startDate: '2026-01-01',
    completionDate: '2027-01-01',
    status: 'Active',
    progress: 25,
    designCode: 'ACI 318',
    unitSystem: 'SI',
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'synced',
  };
}

function makeApprovedRateAnalysis(
  id: string,
  projectId: string,
  finalRate: number,
  status: RateAnalysisRecord['lifecycleStatus'] = 'Approved'
): RateAnalysisRecord {
  const now = '2026-11-17T00:00:00.000Z';
  return {
    id,
    projectId,
    itemNo: 'NSI-101',
    chapter: 'Chapter 20 — Special',
    description: 'Verified Polymer Sealant Joint',
    unit: 'm³',
    lifecycleStatus: status,
    versionNo: 1,
    resources: [
      {
        id: 'r1',
        category: 'material',
        description: 'Polymer Compound',
        unit: 'm³',
        quantity: 1,
        unitRate: finalRate,
        totalAmount: finalRate,
      },
    ],
    components: [],
    directCost: finalRate,
    additionsTotal: 0,
    deductionsTotal: 0,
    finalAnalyzedRate: finalRate,
    sourceJustification: 'Distributor quotation Q-2026-101',
    approvedBy: status === 'Approved' || status === 'Superseded' ? 'Engr. Tariq Mahmood (principal_engineer)' : null,
    approvedByUserId: status === 'Approved' || status === 'Superseded' ? 'user-principal-01' : null,
    approvedAt: status === 'Approved' || status === 'Superseded' ? now : null,
    approvedRevisionId: status === 'Approved' ? id : null,
    approvalNotes: status === 'Approved' || status === 'Superseded' ? 'Verified quote Q-2026-101.' : '',
    auditTrail: [],
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'synced',
  };
}

function makeVerifiedMrs(
  id: string,
  compositeRate: number,
  status: MRSRateRecord['verificationStatus'] = 'Verified Official MRS Rate'
): MRSRateRecord {
  const now = '2026-11-17T00:00:00.000Z';
  return {
    id,
    edition: '2025 First Bi-Annual',
    district: 'Peshawar',
    department: 'Buildings & Roads',
    chapter: 'Chapter 6: Concrete',
    itemCode: '06-050',
    description: 'PCC 1:2:4 Structural Concrete',
    unit: 'm³',
    rateBasis: 'Per Cubic Metre',
    compositeRate,
    sourceDocument: 'KPK MRS 2025 Official Gazette',
    pageReference: 'Page 88 Table 6.12',
    effectiveDate: '2025-01-01',
    verificationStatus: status,
    verifiedBy: status === 'Verified Official MRS Rate' ? 'Engr. Tariq Mahmood' : null,
    verifiedAt: status === 'Verified Official MRS Rate' ? now : null,
    verificationEvidence: status === 'Verified Official MRS Rate' ? 'Gazette PDF page 88 verified.' : '',
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'synced',
  };
}

test('Phase 5D Second-Round Hardening — Dashboard, Seeding, Backup & Sync Queue', async (t) => {
  await t.test('1. Dashboard Valuation rejects raw qty*rate fallback and unverified/forged BOQ items', () => {
    const project = makeActiveProject('p-dash', 500_000_000);
    const archivedProject = { ...makeActiveProject('p-arch', 10_000_000), status: 'Archived' as const };
    const approvedRa = makeApprovedRateAnalysis('ra-ok', 'p-dash', 15000, 'Approved');
    const rejectedRa = makeApprovedRateAnalysis('ra-rej', 'p-dash', 20000, 'Rejected');
    const supersededRa = makeApprovedRateAnalysis('ra-sup', 'p-dash', 22000, 'Superseded');
    const verifiedMrs = makeVerifiedMrs('mrs-ok', 8000, 'Verified Official MRS Rate');
    const unverifiedMrs = makeVerifiedMrs('mrs-unv', 9000, 'Imported — Not Verified');
    const now = '2026-11-17T00:00:00.000Z';

    const items: BOQItemRecord[] = [
      // Unapproved NSI with stored amount 0 (raw estimate = 97,470,000)
      {
        id: 'boq-nsi-locked',
        projectId: 'p-dash',
        itemNo: '1.01',
        category: 'Concrete',
        description: 'Unapproved NSI',
        unit: 'm³',
        quantity: 3420,
        rate: 28500,
        amount: 0,
        mrsCode: 'NSI-01',
        isNSI: true,
        sourceOfRate: 'NSI — Rate Required',
        rateApprovalStatus: 'Draft',
        isRateLocked: true,
        eligibleForCertification: false,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Imported Not Verified MRS item
      {
        id: 'boq-mrs-unv',
        projectId: 'p-dash',
        itemNo: '1.02',
        category: 'Concrete',
        description: 'Unverified MRS',
        unit: 'm³',
        quantity: 100,
        rate: 9000,
        amount: 900_000, // Even if stale/forged amount is present, must NOT certify
        mrsCode: '06-051',
        isNSI: false,
        sourceOfRate: 'Imported — Not Verified',
        rateApprovalStatus: 'Draft',
        mrsRateId: 'mrs-unv',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
        isRateLocked: true,
        eligibleForCertification: false,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Forged Draft item carrying raw non-zero amount in DB
      {
        id: 'boq-forged-draft',
        projectId: 'p-dash',
        itemNo: '1.03',
        category: 'Special',
        description: 'Forged Draft Amount',
        unit: 'm³',
        quantity: 10,
        rate: 5000,
        amount: 50_000,
        mrsCode: 'NSI-FORGE',
        isNSI: true,
        sourceOfRate: 'NSI — Rate Required',
        rateApprovalStatus: 'Draft',
        isRateLocked: true,
        eligibleForCertification: false,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Linked to Rejected Rate Analysis
      {
        id: 'boq-ra-rej',
        projectId: 'p-dash',
        itemNo: '1.04',
        category: 'Special',
        description: 'Linked Rejected RA',
        unit: 'm³',
        quantity: 5,
        rate: 20000,
        amount: 100_000,
        mrsCode: 'NSI-REJ',
        isNSI: true,
        sourceOfRate: 'Approved Rate Analysis',
        rateApprovalStatus: 'Approved',
        rateAnalysisId: 'ra-rej',
        rateAnalysisRevisionNo: 1,
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Linked to Superseded Rate Analysis
      {
        id: 'boq-ra-sup',
        projectId: 'p-dash',
        itemNo: '1.05',
        category: 'Special',
        description: 'Linked Superseded RA',
        unit: 'm³',
        quantity: 5,
        rate: 22000,
        amount: 110_000,
        mrsCode: 'NSI-SUP',
        isNSI: true,
        sourceOfRate: 'Approved Rate Analysis',
        rateApprovalStatus: 'Approved',
        rateAnalysisId: 'ra-sup',
        rateAnalysisRevisionNo: 1,
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Missing metadata fails closed
      {
        id: 'boq-missing-meta',
        projectId: 'p-dash',
        itemNo: '1.06',
        category: 'General',
        description: 'Missing approval metadata',
        unit: 'LS',
        quantity: 2,
        rate: 10000,
        amount: 20_000,
        mrsCode: '',
        isNSI: false,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Valid Certified NSI Item: 10 * 15,000 = 150,000
      {
        id: 'boq-valid-nsi',
        projectId: 'p-dash',
        itemNo: '2.01',
        category: 'Special',
        description: 'Approved NSI Polymer Joint',
        unit: 'm³',
        quantity: 10,
        rate: 15000,
        amount: 150_000,
        mrsCode: 'NSI-101',
        isNSI: true,
        sourceOfRate: 'Approved Rate Analysis',
        rateApprovalStatus: 'Approved',
        rateAnalysisId: 'ra-ok',
        rateAnalysisRevisionNo: 1,
        rateApprovedBy: approvedRa.approvedBy,
        rateApprovedAt: approvedRa.approvedAt,
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Valid Certified Verified MRS Item: 25 * 8,000 = 200,000
      {
        id: 'boq-valid-mrs',
        projectId: 'p-dash',
        itemNo: '2.02',
        category: 'Concrete',
        description: 'Verified Official PCC',
        unit: 'm³',
        quantity: 25,
        rate: 8000,
        amount: 200_000,
        mrsCode: '06-050',
        isNSI: false,
        sourceOfRate: 'Verified Official MRS Rate',
        rateApprovalStatus: 'Approved',
        mrsRateId: 'mrs-ok',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
        mrsSourceDocument: 'KPK MRS 2025 Official Gazette',
        mrsPageReference: 'Page 88 Table 6.12',
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      // Archived project certified item MUST be excluded
      {
        id: 'boq-arch-ok',
        projectId: 'p-arch',
        itemNo: '9.01',
        category: 'Concrete',
        description: 'Archived Verified PCC',
        unit: 'm³',
        quantity: 50,
        rate: 8000,
        amount: 400_000,
        mrsCode: '06-050',
        isNSI: false,
        sourceOfRate: 'Verified Official MRS Rate',
        rateApprovalStatus: 'Approved',
        mrsRateId: 'mrs-ok',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
    ];

    const metrics = computeDashboardMetrics({
      projects: [project, archivedProject],
      boqItems: items,
      rateAnalyses: [approvedRa, rejectedRa, supersededRa],
      mrsRates: [verifiedMrs, unverifiedMrs],
      tasks: [],
      documents: [],
      agents: [],
      auditLogs: [],
      syncQueue: [],
    });

    assert.equal(metrics.totalBoqValue, 350_000);
    assert.equal(
      metrics.totalRawBoqValue,
      97_470_000 + 900_000 + 50_000 + 100_000 + 110_000 + 20_000 + 150_000 + 200_000
    );
    assert.equal(metrics.totalLockedBoqValue, metrics.totalRawBoqValue - 350_000);

    // calculateBoqItemAmount must align with validateBoqCertificationEligibility and fail closed on missing metadata
    const missingMetaCalc = calculateBoqItemAmount({
      itemNo: '1.06',
      quantity: 2,
      rate: 10000,
      isNSI: false,
    });
    assert.equal(missingMetaCalc.amount, 0);
    assert.equal(missingMetaCalc.isRateLocked, true);
    assert.equal(missingMetaCalc.isApprovedForCertification, false);

    // Ecosystem BOQ_OVER_BUDGET evaluates certified total ONLY, not locked raw estimates
    const lockedOverBudgetItem = items[0]!; // raw 97.47M, certified 0
    const tightProject = makeActiveProject('p-dash', 500_000); // budget 500k < raw 97.47M, > certified 350k
    const ecoOk = evaluateAutomationWorkflow(
      {
        id: 'wf-test',
        name: 'Budget Watch',
        trigger: 'BOQ_OVER_BUDGET',
        conditionSummary: 'certified > budget',
        actionType: 'Flag',
        requiresApproval: true,
        enabled: true,
        runCount: 0,
        lastRunAt: now,
        lastOutcome: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      {
        projects: [tightProject],
        boqItems: [lockedOverBudgetItem, items[6]!, items[7]!],
        tasks: [],
        qaqcRecords: [],
        contractRecords: [],
      }
    );
    assert.equal(ecoOk.triggered, false);
  });

  await t.test('2. Seeded Workspace baseline eliminates contradictory certified amounts on unverified/NSI BOQs', async () => {
    const db = new InMemoryStorageAdapter();
    await seedInitialWorkspace(db, true);
    const service = new WorkspaceService(db);
    const snap = await service.getSnapshot();

    const boq1 = snap.boqItems.find((b) => b.id === 'boq-001')!;
    const boq3 = snap.boqItems.find((b) => b.id === 'boq-003')!;
    const rev1 = snap.boqRevisions.find((r) => r.id === 'rev-001')!;

    assert.equal(boq1.sourceOfRate, 'Imported — Not Verified');
    assert.equal(boq1.rateApprovalStatus, 'Draft');
    assert.equal(boq1.isRateLocked, true);
    assert.equal(boq1.eligibleForCertification, false);
    assert.equal(boq1.amount, 0);

    assert.equal(boq3.sourceOfRate, 'Imported — Not Verified');
    assert.equal(boq3.rateApprovalStatus, 'Draft');
    assert.equal(boq3.isRateLocked, true);
    assert.equal(boq3.eligibleForCertification, false);
    assert.equal(boq3.amount, 0);

    assert.equal(rev1.approvedValue, 0);
    assert.equal(rev1.totalValue, 115_140_000);
    assert.equal(rev1.unapprovedNsiValue, 115_140_000);

    // Portfolio dashboard starts with 0 certified BOQ value until verification/approval
    assert.equal(snap.metrics.totalBoqValue, 0);
    assert.ok(snap.metrics.totalLockedBoqValue > 0);
  });

  await t.test('4. Backup Restore re-validates all items, strips forged flags, rejects cross-project/orphans', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    await service.initialize();

    const users = createDefaultUsers('2026-11-17T00:00:00.000Z');
    const principal = users.find((u) => u.role === 'principal_engineer')!;
    const validProjA = makeActiveProject('proj-bak-a', 10_000_000);
    const validProjB = makeActiveProject('proj-bak-b', 10_000_000);
    const legitRa = makeApprovedRateAnalysis('ra-bak-ok', validProjA.id, 4000, 'Approved');
    const crossRa = makeApprovedRateAnalysis('ra-bak-cross', validProjB.id, 5000, 'Approved');
    const legitMrs = makeVerifiedMrs('mrs-bak-ok', 3000, 'Verified Official MRS Rate');
    const forgedMrs = {
      ...makeVerifiedMrs('mrs-bak-fake', 7777, 'Verified Official MRS Rate'),
      verificationEvidence: '', // Empty evidence must downgrade MRS verification
    };

    const now = '2026-11-17T00:00:00.000Z';
    const craftedBackup: WorkspaceBackupPayload = {
      application: 'CIVIL ENGINEER PRO',
      schemaVersion: 7,
      exportedAt: now,
      data: {
        users,
        projects: [validProjA, validProjB],
        mrs_rates: [legitMrs, forgedMrs],
        rate_analyses: [legitRa, crossRa],
        boq_items: [
          // 1. Forged NSI claiming Approved + non-zero amount + extra isApprovedForCertification without RA link
          {
            id: 'boq-bak-forged-1',
            projectId: validProjA.id,
            itemNo: '1.01',
            category: 'Special',
            description: 'Forged Approved NSI',
            unit: 'm³',
            quantity: 100,
            rate: 9999,
            amount: 999_900,
            mrsCode: 'NSI-F1',
            isNSI: true,
            sourceOfRate: 'Approved Rate Analysis',
            rateApprovalStatus: 'Approved',
            rateAnalysisId: null,
            isRateLocked: false,
            eligibleForCertification: true,
            isApprovedForCertification: true,
            remarks: '',
            createdAt: now,
            updatedAt: now,
            version: 1,
            syncState: 'synced',
          } as unknown as BOQItemRecord,
          // 2. Cross-project NSI linked to Project B's RA inside Project A
          {
            id: 'boq-bak-cross',
            projectId: validProjA.id,
            itemNo: '1.02',
            category: 'Special',
            description: 'Cross-project forged NSI',
            unit: 'm³',
            quantity: 10,
            rate: 5000,
            amount: 50_000,
            mrsCode: 'NSI-CROSS',
            isNSI: true,
            sourceOfRate: 'Approved Rate Analysis',
            rateApprovalStatus: 'Approved',
            rateAnalysisId: crossRa.id,
            rateAnalysisRevisionNo: 1,
            rateApprovedBy: crossRa.approvedBy,
            rateApprovedAt: crossRa.approvedAt,
            isRateLocked: false,
            eligibleForCertification: true,
            remarks: '',
            createdAt: now,
            updatedAt: now,
            version: 1,
            syncState: 'synced',
          },
          // 3. Forged Verified MRS item pointing to MRS with missing evidence
          {
            id: 'boq-bak-fake-mrs',
            projectId: validProjA.id,
            itemNo: '1.03',
            category: 'Concrete',
            description: 'Forged MRS Verification',
            unit: 'm³',
            quantity: 10,
            rate: 7777,
            amount: 77_770,
            mrsCode: '06-050',
            isNSI: false,
            sourceOfRate: 'Verified Official MRS Rate',
            rateApprovalStatus: 'Approved',
            mrsRateId: forgedMrs.id,
            mrsEdition: '2025 First Bi-Annual',
            mrsDistrict: 'Peshawar',
            isRateLocked: false,
            eligibleForCertification: true,
            remarks: '',
            createdAt: now,
            updatedAt: now,
            version: 1,
            syncState: 'synced',
          },
          // 4. Orphan project BOQ item (must be dropped)
          {
            id: 'boq-bak-orphan',
            projectId: 'proj-non-existent',
            itemNo: '9.99',
            category: 'Concrete',
            description: 'Orphan BOQ',
            unit: 'm³',
            quantity: 10,
            rate: 1000,
            amount: 10_000,
            mrsCode: 'X',
            isNSI: false,
            remarks: '',
            createdAt: now,
            updatedAt: now,
            version: 1,
            syncState: 'synced',
          },
          // 5. Legitimate Approved NSI: 5 * 4,000 = 20,000
          {
            id: 'boq-bak-legit-nsi',
            projectId: validProjA.id,
            itemNo: '2.01',
            category: 'Special',
            description: 'Legitimate Approved NSI',
            unit: 'm³',
            quantity: 5,
            rate: 4000,
            amount: 20_000,
            mrsCode: 'NSI-101',
            isNSI: true,
            sourceOfRate: 'Approved Rate Analysis',
            rateApprovalStatus: 'Approved',
            rateAnalysisId: legitRa.id,
            rateAnalysisRevisionNo: 1,
            rateApprovedBy: legitRa.approvedBy,
            rateApprovedAt: legitRa.approvedAt,
            isRateLocked: false,
            eligibleForCertification: true,
            remarks: '',
            createdAt: now,
            updatedAt: now,
            version: 1,
            syncState: 'synced',
          },
          // 6. Legitimate Verified MRS: 10 * 3,000 = 30,000
          {
            id: 'boq-bak-legit-mrs',
            projectId: validProjA.id,
            itemNo: '2.02',
            category: 'Concrete',
            description: 'Legitimate Verified MRS',
            unit: 'm³',
            quantity: 10,
            rate: 3000,
            amount: 30_000,
            mrsCode: '06-050',
            isNSI: false,
            sourceOfRate: 'Verified Official MRS Rate',
            rateApprovalStatus: 'Approved',
            mrsRateId: legitMrs.id,
            mrsEdition: '2025 First Bi-Annual',
            mrsDistrict: 'Peshawar',
            isRateLocked: false,
            eligibleForCertification: true,
            remarks: '',
            createdAt: now,
            updatedAt: now,
            version: 1,
            syncState: 'synced',
          },
        ],
        boq_revisions: [
          {
            id: 'rev-bak-1',
            projectId: validProjA.id,
            revisionNo: 0,
            revisionLabel: 'R0',
            title: 'Restored Rev',
            description: 'Tampered revision totals',
            createdBy: 'Test',
            totalValue: 999_999_999,
            approvedValue: 999_999_999,
            unapprovedNsiValue: 0,
            itemCount: 99,
            changesSummary: 'tampered',
            itemsSnapshot: [],
            createdAt: now,
            updatedAt: now,
            version: 1,
            syncState: 'synced',
          },
        ],
        measurement_sheets: [],
        tasks: [],
        documents: [],
        calculations: [],
        survey_points: [],
        qaqc_records: [],
        cad_records: [],
        contract_records: [],
        business_entries: [],
        knowledge_notes: [],
        gis_layers: [],
        studio_scenes: [],
        automation_workflows: [],
        plugins: [],
        agents: [],
        audit_logs: [],
        sync_queue: [],
        settings: [],
        schema_migrations: [],
      },
    };

    await service.importBackup(principal, craftedBackup);
    const snap = await service.getSnapshot();

    // Orphan dropped
    assert.equal(snap.boqItems.some((b) => b.id === 'boq-bak-orphan'), false);

    // Forged NSI & cross-project & fake MRS all fail closed with amount === 0
    for (const badId of ['boq-bak-forged-1', 'boq-bak-cross', 'boq-bak-fake-mrs']) {
      const rec = snap.boqItems.find((b) => b.id === badId)!;
      assert.equal(rec.amount, 0, `${badId} must reset to amount 0`);
      assert.equal(rec.isRateLocked, true, `${badId} must be locked`);
      assert.equal(rec.eligibleForCertification, false, `${badId} must be ineligible`);
      assert.equal('isApprovedForCertification' in rec, false, `${badId} must strip forged flag`);
    }

    // Legitimate records remain certified
    assert.equal(snap.boqItems.find((b) => b.id === 'boq-bak-legit-nsi')?.amount, 20_000);
    assert.equal(snap.boqItems.find((b) => b.id === 'boq-bak-legit-mrs')?.amount, 30_000);
    assert.equal(snap.metrics.totalBoqValue, 50_000);

    // Restored revision totals recomputed cleanly
    const restoredRev = snap.boqRevisions.find((r) => r.id === 'rev-bak-1')!;
    assert.equal(restoredRev.approvedValue, 0);
    assert.equal(restoredRev.itemCount, 0);
  });

  await t.test('5. Offline-first sync queue coalescing, BOQ triggers, and local-only store protection', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();

    const qs = init.users.find((u) => u.role === 'quantity_surveyor')!;
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;
    const project = init.projects[0]!;

    // Create NSI BOQ item -> enqueues 1 CREATE entry in sync_queue
    const boq = await service.createBoqItem(qs, {
      projectId: project.id,
      itemNo: '7.01',
      category: 'Special',
      description: 'Sync Coalesce NSI Item',
      unit: 'm²',
      quantity: 10,
      rate: 0,
      isNSI: true,
    });

    // Save + Submit + Approve Rate Analysis -> must update linked BOQ item and coalesce without duplicate pending entries
    const draftRa = await service.saveRateAnalysis(qs, {
      projectId: project.id,
      boqItemId: boq.id,
      itemNo: '7.01',
      chapter: 'Chapter 20 — Special',
      description: 'Sync Coalesce NSI Item',
      unit: 'm²',
      sourceJustification: 'Supplier quote #S-701',
      resources: [
        {
          id: 'r1',
          category: 'material',
          description: 'Composite Sheet',
          unit: 'm²',
          quantity: 1,
          unitRate: 2500,
          totalAmount: 0,
        },
      ],
      components: [],
    });
    const subRa = await service.submitRateAnalysis(qs, draftRa.id);
    await service.approveRateAnalysis(principal, subRa.id, 'Approved supplier quote #S-701.');

    const pendingForBoqAfterApprove = (await db.getAll('sync_queue')).filter(
      (q) => q.entityType === 'boq_items' && q.entityId === boq.id && q.status === 'pending'
    );
    assert.equal(pendingForBoqAfterApprove.length, 1);
    assert.equal(pendingForBoqAfterApprove[0]!.operation, 'CREATE'); // Coalesced CREATE + UPDATE preserves CREATE

    const updatedBoqAfterApprove = await db.getById('boq_items', boq.id);
    assert.equal(updatedBoqAfterApprove?.amount, 25_000);
    assert.equal(updatedBoqAfterApprove?.syncState, 'pending');

    // Create & delete measurement sheet -> updates linked BOQ item syncState & coalesces sync queue
    const sheet = await service.createMeasurementSheet(qs, {
      projectId: project.id,
      boqItemId: boq.id,
      sheetNo: 'MS-701',
      title: 'Sheet 701',
      unit: 'm²',
      entries: [
        {
          id: 'e1',
          itemRef: 'A1',
          location: 'Zone 1',
          description: 'Panel',
          count: 1,
          lengthM: 5,
          widthM: 2,
          heightDepthM: 1,
          multiplier: 1,
          isDeduction: false,
          quantity: 10,
          unit: 'm²',
        },
      ],
    });
    const pendingAfterSheetCreate = (await db.getAll('sync_queue')).filter(
      (q) => q.entityType === 'boq_items' && q.entityId === boq.id && q.status === 'pending'
    );
    assert.equal(pendingAfterSheetCreate.length, 1);

    await service.deleteMeasurementSheet(qs, sheet.id);
    const boqAfterSheetDel = await db.getById('boq_items', boq.id);
    assert.equal(boqAfterSheetDel?.linkedMeasurementSheetId, null);
    assert.equal(boqAfterSheetDel?.syncState, 'pending');

    // Rejecting a newly submitted v2 draft MUST NOT clobber already-approved v1 on BOQ item
    const rev2Draft = await service.saveRateAnalysis(qs, {
      id: subRa.id,
      projectId: project.id,
      boqItemId: boq.id,
      itemNo: '7.01',
      chapter: 'Chapter 20 — Special',
      description: 'Sync Coalesce NSI Item Rev2',
      unit: 'm²',
      sourceJustification: 'Updated supplier quote #S-702',
      resources: [
        {
          id: 'r1',
          category: 'material',
          description: 'Composite Sheet',
          unit: 'm²',
          quantity: 1,
          unitRate: 3000,
          totalAmount: 0,
        },
      ],
      components: [],
    });
    const rev2Sub = await service.submitRateAnalysis(qs, rev2Draft.id);
    await service.rejectRateAnalysis(principal, rev2Sub.id, 'Rev2 rate exceeds benchmark; keep v1.');
    const boqV1Preserved = await db.getById('boq_items', boq.id);
    assert.equal(boqV1Preserved?.amount, 25_000);
    assert.equal(boqV1Preserved?.rateApprovalStatus, 'Approved');

    // Rejecting a submitted RA on an unapproved NSI BOQ item locks it at 0 and enqueues BOQ sync
    const boqPendingRej = await service.createBoqItem(qs, {
      projectId: project.id,
      itemNo: '7.02',
      category: 'Special',
      description: 'Rejected Pending NSI Item',
      unit: 'm²',
      quantity: 10,
      rate: 0,
      isNSI: true,
    });
    const rejDraft = await service.saveRateAnalysis(qs, {
      projectId: project.id,
      boqItemId: boqPendingRej.id,
      itemNo: '7.02',
      chapter: 'Chapter 20 — Special',
      description: 'Rejected Pending NSI Item',
      unit: 'm²',
      sourceJustification: 'Unverified quote #S-703',
      resources: [
        {
          id: 'r2',
          category: 'material',
          description: 'Sealant',
          unit: 'm²',
          quantity: 1,
          unitRate: 3000,
          totalAmount: 0,
        },
      ],
      components: [],
    });
    const rejSub = await service.submitRateAnalysis(qs, rejDraft.id);
    await service.rejectRateAnalysis(principal, rejSub.id, 'Rate unverified; hold certification.');
    const boqAfterReject = await db.getById('boq_items', boqPendingRej.id);
    assert.equal(boqAfterReject?.amount, 0);
    assert.equal(boqAfterReject?.isRateLocked, true);
    assert.equal(boqAfterReject?.rateApprovalStatus, 'Rejected');
    assert.equal(boqAfterReject?.rateApprovedBy, null);
    assert.equal(boqAfterReject?.rateApprovedAt, null);
    const pendingForRejectedBoq = (await db.getAll('sync_queue')).filter(
      (q) => q.entityType === 'boq_items' && q.entityId === boqPendingRej.id && q.status === 'pending'
    );
    assert.equal(pendingForRejectedBoq.length, 1);

    // summarizeBoqValuation integrity check
    const summary = summarizeBoqValuation([boqAfterReject!]);
    assert.equal(summary.certifiedBoqAmount, 0);
    assert.equal(summary.lockedItemsCount, 1);
  });

  await t.test('6. D2 & D3: updateBoqItem() MRS provenance tampering invalidates approval & verifyBoqItemCertification enforces MRS linkage', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();
    const qs = init.users.find((u) => u.role === 'quantity_surveyor')!;
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;
    const project = init.projects[0]!;

    const csv = `itemCode,department,chapter,description,unit,rateBasis,compositeRate,labourRate,pageReference
06-950,Buildings & Roads,Chapter 6: Concrete,Verified RCC Pier Concrete,m³,Per Cubic Metre,26000,5200,Page 112
06-951,Buildings & Roads,Chapter 6: Concrete,Unverified Alternate Concrete,m³,Per Cubic Metre,26000,5200,Page 113`;
    await service.importMRSRatesCSV(csv, '2025 First Bi-Annual', 'Peshawar', 'KPK Gazette 2025', qs);

    const allMrs = (await service.getSnapshot()).mrsRates;
    const mrsVerified = allMrs.find((m) => m.itemCode === '06-950')!;
    const mrsUnverified = allMrs.find((m) => m.itemCode === '06-951')!;
    await service.verifyMRSRate(
      mrsVerified.id,
      'Verified Official MRS Rate',
      principal.name,
      'Gazette Page 112 verified.',
      principal
    );

    const certifiedMrsBoq = await service.insertMRSRateIntoBOQ(
      project.id,
      mrsVerified.id,
      10,
      'Peshawar',
      '2025 First Bi-Annual',
      qs
    );
    assert.equal(certifiedMrsBoq.amount, 260_000);
    assert.equal(certifiedMrsBoq.eligibleForCertification, true);

    // Legitimate non-provenance quantity update preserves verified MRS certification & recalculates cleanly
    const qtyUpdated = await service.updateBoqItem(qs, certifiedMrsBoq.id, { quantity: 15 });
    assert.equal(qtyUpdated.amount, 390_000);
    assert.equal(qtyUpdated.eligibleForCertification, true);
    assert.equal(qtyUpdated.rateApprovalStatus, 'Approved');

    // Forging rateApprovalStatus: 'Approved' while changing mrsDistrict is blocked
    await assert.rejects(
      () =>
        service.updateBoqItem(qs, qtyUpdated.id, {
          mrsDistrict: 'Mardan',
          rateApprovalStatus: 'Approved',
        }),
      /Security violation/i
    );

    // Changing mrsRateId on an Approved MRS BOQ item invalidates approval & locks at amount 0
    const swappedMrs = await service.updateBoqItem(qs, qtyUpdated.id, {
      mrsRateId: mrsUnverified.id,
    });
    assert.equal(swappedMrs.amount, 0);
    assert.equal(swappedMrs.isRateLocked, true);
    assert.equal(swappedMrs.eligibleForCertification, false);
    assert.equal(swappedMrs.rateApprovalStatus, 'Draft');
    assert.equal(swappedMrs.rateApprovedBy, null);
    assert.equal(swappedMrs.rateApprovedAt, null);

    // Re-insert verified MRS item and test mrsEdition / mrsPageReference / mrsSourceDocument / mrsCode edits invalidate approval
    for (const [label, patch] of [
      ['mrsEdition', { mrsEdition: '2024 Second Bi-Annual' }],
      ['mrsDistrict', { mrsDistrict: 'Mardan' }],
      ['mrsSourceDocument', { mrsSourceDocument: 'Tampered Gazette' }],
      ['mrsPageReference', { mrsPageReference: 'Page 999' }],
      ['mrsCode', { mrsCode: '06-999' }],
    ] as const) {
      const fresh = await service.insertMRSRateIntoBOQ(
        project.id,
        mrsVerified.id,
        5,
        'Peshawar',
        '2025 First Bi-Annual',
        qs
      );
      assert.equal(fresh.amount, 130_000);
      const tampered = await service.updateBoqItem(qs, fresh.id, patch);
      assert.equal(tampered.amount, 0, `${label} edit must zero amount`);
      assert.equal(tampered.isRateLocked, true, `${label} edit must lock item`);
      assert.equal(tampered.eligibleForCertification, false, `${label} edit must revoke eligibility`);
      assert.equal(tampered.rateApprovalStatus, 'Draft', `${label} edit must reset approval status`);
    }

    // D3: Schedule BOQ item claiming Verified Official MRS Rate WITHOUT mrsRateId fails closed across all validators
    const forgedNoMrsLink: BOQItemRecord = {
      ...certifiedMrsBoq,
      id: 'boq-no-mrs-id',
      mrsRateId: null,
    };
    await db.put('boq_items', forgedNoMrsLink);
    const certCheckNoId = await service.verifyBoqItemCertification(forgedNoMrsLink.id);
    assert.equal(certCheckNoId.eligible, false);
    assert.equal(certCheckNoId.amount, 0);

    // D3: Rate tampering vs MRSRateRecord.compositeRate fails closed even if MRS is verified
    const tamperedMrsRateVal: BOQItemRecord = {
      ...certifiedMrsBoq,
      id: 'boq-mrs-rate-mismatch',
      rate: 99_000,
      amount: 990_000,
    };
    await db.put('boq_items', tamperedMrsRateVal);
    const certCheckRateMismatch = await service.verifyBoqItemCertification(tamperedMrsRateVal.id);
    assert.equal(certCheckRateMismatch.eligible, false);
    assert.equal(certCheckRateMismatch.amount, 0);

    // D3: summarizeBoqValuation with mrsRates supplied rejects Verified Official MRS item missing mrsRateId
    const valMissingId = summarizeBoqValuation([forgedNoMrsLink], {
      mrsRates: [mrsVerified],
    });
    assert.equal(valMissingId.certifiedBoqAmount, 0);
    assert.equal(valMissingId.lockedItemsCount, 1);

    // D3: MRSRateRecord missing documentary evidence fails validateBoqCertificationEligibility
    const incompleteEvidenceMrs: MRSRateRecord = {
      ...mrsVerified,
      verificationEvidence: '',
    };
    const evCheck = validateBoqCertificationEligibility(certifiedMrsBoq, {
      mrsRecord: incompleteEvidenceMrs,
      requireLinkedMrs: true,
      requireApprovalEvidence: true,
    });
    assert.equal(evCheck.eligible, false);
    assert.equal(evCheck.amount, 0);
  });

  await t.test('7. D4: Automation BOQ_OVER_BUDGET strictly verifies linked RA/MRS records and ignores unlinked/forged items', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;

    const now = '2026-11-17T00:00:00.000Z';
    const proj = makeActiveProject('proj-auto-budget', 100_000);
    await db.put('projects', proj);

    // Forged Approved NSI claiming 500,000 (> budget 100k) with NO matching RateAnalysisRecord in DB
    const forgedNsi: BOQItemRecord = {
      id: 'boq-auto-forged',
      projectId: proj.id,
      itemNo: '8.01',
      category: 'Special',
      description: 'Forged Approved NSI without RA record',
      unit: 'm³',
      quantity: 10,
      rate: 50_000,
      amount: 500_000,
      mrsCode: 'NSI-FORGED',
      isNSI: true,
      sourceOfRate: 'Approved Rate Analysis',
      rateApprovalStatus: 'Approved',
      rateAnalysisId: 'ra-missing-id',
      rateAnalysisRevisionNo: 1,
      rateApprovedBy: 'Forged Signer',
      rateApprovedAt: now,
      isRateLocked: false,
      eligibleForCertification: true,
      remarks: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    };
    await db.put('boq_items', forgedNsi);

    const wf = {
      id: 'wf-over-budget',
      name: 'Budget Ceiling Monitor',
      trigger: 'BOQ_OVER_BUDGET' as const,
      conditionSummary: 'certified > budget',
      actionType: 'Escalate',
      requiresApproval: true,
      enabled: true,
      runCount: 0,
      lastRunAt: now,
      lastOutcome: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced' as const,
    };
    await db.put('automation_workflows', wf);

    // Both direct evaluateAutomationWorkflow (without RA/MRS arrays) and service.runAutomationWorkflow must NOT trigger on forged item
    const directResForged = evaluateAutomationWorkflow(wf, {
      projects: [proj],
      boqItems: [forgedNsi],
      tasks: [],
      qaqcRecords: [],
      contractRecords: [],
    });
    assert.equal(directResForged.triggered, false);

    const serviceResForged = await service.runAutomationWorkflow(principal, wf.id);
    assert.equal(serviceResForged.triggered, false);

    // Now add a legitimate Approved RateAnalysisRecord & BOQ item exceeding 100k budget -> MUST trigger accurately
    const legitRa = makeApprovedRateAnalysis('ra-auto-ok', proj.id, 15_000, 'Approved');
    await db.put('rate_analyses', legitRa);
    const legitNsi: BOQItemRecord = {
      ...forgedNsi,
      id: 'boq-auto-legit',
      rate: 15_000,
      amount: 150_000,
      rateAnalysisId: legitRa.id,
      rateAnalysisRevisionNo: 1,
      rateApprovedBy: legitRa.approvedBy,
      rateApprovedAt: legitRa.approvedAt,
    };
    await db.put('boq_items', legitNsi);

    const serviceResLegit = await service.runAutomationWorkflow(principal, wf.id);
    assert.equal(serviceResLegit.triggered, true);
    assert.match(serviceResLegit.outcomeSummary, new RegExp(proj.code));
  });

  await t.test('8. D6: summarizeBoqByChapter and compareBoqRevisionSnapshots match strict summarizeBoqValuation rules', () => {
    const now = '2026-11-17T00:00:00.000Z';
    const approvedRa = makeApprovedRateAnalysis('ra-d6-ok', 'proj-d6', 2000, 'Approved');
    const rejectedRa = makeApprovedRateAnalysis('ra-d6-rej', 'proj-d6', 5000, 'Rejected');
    const verifiedMrs = makeVerifiedMrs('mrs-d6-ok', 1000, 'Verified Official MRS Rate');

    const rev0Items: BOQItemRecord[] = [
      {
        id: 'b-d6-1',
        projectId: 'proj-d6',
        itemNo: '1.01',
        chapter: 'Chapter 06 — Concrete',
        category: 'Concrete',
        description: 'Verified MRS Concrete',
        unit: 'm³',
        quantity: 10,
        rate: 1000,
        amount: 10_000,
        mrsCode: '06-050',
        isNSI: false,
        sourceOfRate: 'Verified Official MRS Rate',
        rateApprovalStatus: 'Approved',
        mrsRateId: verifiedMrs.id,
        mrsEdition: verifiedMrs.edition,
        mrsDistrict: verifiedMrs.district,
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      {
        id: 'b-d6-2',
        projectId: 'proj-d6',
        itemNo: '2.01',
        chapter: 'Chapter 20 — Special',
        category: 'Special',
        description: 'Tampered Zero-Locked Item',
        unit: 'm³',
        quantity: 10,
        rate: 2000,
        amount: 0,
        mrsCode: 'NSI-101',
        isNSI: true,
        sourceOfRate: 'Approved Rate Analysis',
        rateApprovalStatus: 'Approved',
        rateAnalysisId: approvedRa.id,
        rateAnalysisRevisionNo: 1,
        isRateLocked: true, // Explicit lock MUST exclude from certified totals!
        eligibleForCertification: false,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
      {
        id: 'b-d6-3',
        projectId: 'proj-d6',
        itemNo: '2.02',
        chapter: 'Chapter 20 — Special',
        category: 'Special',
        description: 'Linked Rejected RA',
        unit: 'm³',
        quantity: 10,
        rate: 5000,
        amount: 50_000,
        mrsCode: 'NSI-REJ',
        isNSI: true,
        sourceOfRate: 'Approved Rate Analysis',
        rateApprovalStatus: 'Approved',
        rateAnalysisId: rejectedRa.id,
        rateAnalysisRevisionNo: 1,
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
    ];

    const rev1Items: BOQItemRecord[] = [
      { ...rev0Items[0]!, quantity: 15, amount: 15_000 },
      rev0Items[1]!,
      rev0Items[2]!,
      {
        id: 'b-d6-4',
        projectId: 'proj-d6',
        itemNo: '2.03',
        chapter: 'Chapter 20 — Special',
        category: 'Special',
        description: 'Valid Approved NSI',
        unit: 'm³',
        quantity: 5,
        rate: 2000,
        amount: 10_000,
        mrsCode: 'NSI-101',
        isNSI: true,
        sourceOfRate: 'Approved Rate Analysis',
        rateApprovalStatus: 'Approved',
        rateAnalysisId: approvedRa.id,
        rateAnalysisRevisionNo: 1,
        rateApprovedBy: approvedRa.approvedBy,
        rateApprovedAt: approvedRa.approvedAt,
        isRateLocked: false,
        eligibleForCertification: true,
        remarks: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
    ];

    const ctx = {
      rateAnalyses: [approvedRa, rejectedRa],
      mrsRates: [verifiedMrs],
    };

    const chapSummary = summarizeBoqByChapter(rev1Items, ctx);
    assert.equal(chapSummary.approvedItemsCount, 2); // Only b-d6-1 (15k) and b-d6-4 (10k)
    assert.equal(chapSummary.unapprovedNsiCount, 2); // Locked b-d6-2 and Rejected-RA b-d6-3
    assert.equal(chapSummary.grandTotalApproved, 25_000);

    const revDiff = compareBoqRevisionSnapshots(rev0Items, rev1Items, ctx);
    assert.equal(revDiff.oldGrandTotal, 10_000);
    assert.equal(revDiff.newGrandTotal, 25_000);
    assert.equal(revDiff.netCostVariance, 15_000);
  });
});
