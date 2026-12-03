import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import { WorkspaceService } from '../src/services/workspaceService';
import { createDefaultUsers, hasPermission } from '../src/security/rbac';
import { calculateBoqItemAmount, validateBoqCertificationEligibility } from '../src/engineering/quantitySurveying';
import type { UserProfile } from '../src/types/domain';

function makeRoleUser(role: UserProfile['role'], id: string, name: string): UserProfile {
  const now = new Date().toISOString();
  return {
    id,
    name,
    email: `${id}@cep-test.local`,
    role,
    licenseNo: `LIC-${id.toUpperCase()}`,
    organization: 'Test Engineering Practice',
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'pending',
  };
}

test('Phase 5D Hardening — Financial Security, Immutable Revisions, RBAC & Isolation', async (t) => {
  await t.test('1. RBAC matrix isolates rate_analysis:approve to principal_engineer while preserving doc:approve', () => {
    assert.equal(hasPermission('principal_engineer', 'rate_analysis:approve'), true);
    assert.equal(hasPermission('quantity_surveyor', 'rate_analysis:approve'), false);
    assert.equal(hasPermission('qaqc_inspector', 'rate_analysis:approve'), false);
    assert.equal(hasPermission('land_surveyor', 'rate_analysis:approve'), false);
    assert.equal(hasPermission('viewer', 'rate_analysis:approve'), false);

    // Non-regression: doc:approve remains on QS and QA/QC
    assert.equal(hasPermission('quantity_surveyor', 'doc:approve'), true);
    assert.equal(hasPermission('qaqc_inspector', 'doc:approve'), true);
  });

  await t.test('2. Forged BOQ creation & update flags/sources are blocked at service layer', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    await service.initialize();

    const users = createDefaultUsers(new Date().toISOString());
    const qs = users.find((u) => u.role === 'quantity_surveyor')!;
    const principal = users.find((u) => u.role === 'principal_engineer')!;
    const snap = await service.getSnapshot();
    const project = snap.projects[0]!;

    // Block forged rateApprovalStatus: 'Approved'
    await assert.rejects(
      () =>
        service.createBoqItem(qs, {
          projectId: project.id,
          itemNo: '9.01',
          description: 'Forged Approved NSI',
          unit: 'm³',
          quantity: 10,
          rate: 25000,
          isNSI: true,
          rateApprovalStatus: 'Approved',
        }),
      /Security violation/i
    );

    // Block forged eligibleForCertification / rateApprovedBy / rateAnalysisId
    await assert.rejects(
      () =>
        service.createBoqItem(qs, {
          projectId: project.id,
          itemNo: '9.02',
          description: 'Forged Eligibility Flag',
          unit: 'm³',
          quantity: 10,
          rate: 25000,
          isNSI: true,
          eligibleForCertification: true,
        } as Parameters<typeof service.createBoqItem>[1]),
      /Security violation/i
    );

    // Block forged sourceOfRate on manual create
    await assert.rejects(
      () =>
        service.createBoqItem(qs, {
          projectId: project.id,
          itemNo: '9.03',
          description: 'Forged Verified MRS',
          unit: 'm³',
          quantity: 10,
          rate: 12000,
          isNSI: false,
          sourceOfRate: 'Verified Official MRS Rate',
        }),
      /Security violation/i
    );

    // Valid unapproved NSI BOQ item starts locked with amount === 0
    const nsiBoq = await service.createBoqItem(qs, {
      projectId: project.id,
      itemNo: '9.04',
      description: 'Valid Pending NSI Item',
      unit: 'm²',
      quantity: 20,
      rate: 5000,
      isNSI: true,
    });
    assert.equal(nsiBoq.amount, 0);
    assert.equal(nsiBoq.rateApprovalStatus, 'Draft');
    assert.equal(nsiBoq.eligibleForCertification, false);
    assert.equal(nsiBoq.isRateLocked, true);

    const certBefore = await service.verifyBoqItemCertification(nsiBoq.id);
    assert.equal(certBefore.eligible, false);
    assert.equal(certBefore.amount, 0);

    // Even Principal Engineer cannot bypass Rate Analysis workflow via updateBoqItem()
    await assert.rejects(
      () =>
        service.updateBoqItem(principal, nsiBoq.id, {
          rateApprovalStatus: 'Approved',
        }),
      /Security violation/i
    );
    await assert.rejects(
      () =>
        service.updateBoqItem(principal, nsiBoq.id, {
          eligibleForCertification: true,
        }),
      /Security violation/i
    );
    await assert.rejects(
      () =>
        service.updateBoqItem(principal, nsiBoq.id, {
          sourceOfRate: 'Approved Rate Analysis',
        }),
      /Security violation/i
    );
  });

  await t.test('3. MRS BOQ insertion blocks Rejected/Superseded/Mismatched & locks Imported — Not Verified', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    await service.initialize();

    const users = createDefaultUsers(new Date().toISOString());
    const qs = users.find((u) => u.role === 'quantity_surveyor')!;
    const principal = users.find((u) => u.role === 'principal_engineer')!;
    const snap = await service.getSnapshot();
    const project = snap.projects[0]!;

    const csv = `itemCode,department,chapter,description,unit,rateBasis,compositeRate,labourRate,pageReference
06-901,Buildings & Roads,Chapter 6: Concrete,Unverified Concrete Item,m³,Per Cubic Metre,22000,4500,Page 99
06-902,Buildings & Roads,Chapter 6: Concrete,Rejected Concrete Item,m³,Per Cubic Metre,23000,4600,Page 100
06-903,Buildings & Roads,Chapter 6: Concrete,Verified Concrete Item,m³,Per Cubic Metre,24000,4700,Page 101`;

    const count = await service.importMRSRatesCSV(csv, '2025 First Bi-Annual', 'Peshawar', 'KPK Gazette Test', qs);
    assert.equal(count, 3);

    const snap2 = await service.getSnapshot();
    const unverified = snap2.mrsRates.find((r) => r.itemCode === '06-901')!;
    const rejected = snap2.mrsRates.find((r) => r.itemCode === '06-902')!;
    const verified = snap2.mrsRates.find((r) => r.itemCode === '06-903')!;

    // Reject & Verify
    await service.verifyMRSRate(rejected.id, 'Rejected', principal.name, 'Superseded errata notice.', principal);
    await service.verifyMRSRate(verified.id, 'Verified Official MRS Rate', principal.name, 'Verified Gazette Page 101.', principal);

    // Rejected MRS cannot be inserted
    await assert.rejects(
      () => service.insertMRSRateIntoBOQ(project.id, rejected.id, 10, 'Peshawar', '2025 First Bi-Annual', qs),
      /Security restriction.*Rejected/i
    );

    // District / edition mismatch rejected
    await assert.rejects(
      () => service.insertMRSRateIntoBOQ(project.id, verified.id, 10, 'Mardan', '2025 First Bi-Annual', qs),
      /district mismatch/i
    );
    await assert.rejects(
      () => service.insertMRSRateIntoBOQ(project.id, verified.id, 10, 'Peshawar', '2024 Second Bi-Annual', qs),
      /edition mismatch/i
    );

    // Imported — Not Verified can insert for estimation ONLY, locked & excluded from certification
    const boqUnverified = await service.insertMRSRateIntoBOQ(
      project.id,
      unverified.id,
      10,
      'Peshawar',
      '2025 First Bi-Annual',
      qs
    );
    assert.equal(boqUnverified.rateApprovalStatus, 'Draft');
    assert.equal(boqUnverified.isRateLocked, true);
    assert.equal(boqUnverified.eligibleForCertification, false);
    assert.equal(boqUnverified.amount, 0);

    const certUnv = await service.verifyBoqItemCertification(boqUnverified.id);
    assert.equal(certUnv.eligible, false);
    assert.equal(certUnv.amount, 0);

    // Verified Official MRS Rate inserts as certified with full provenance
    const boqVerified = await service.insertMRSRateIntoBOQ(
      project.id,
      verified.id,
      10,
      'Peshawar',
      '2025 First Bi-Annual',
      qs
    );
    assert.equal(boqVerified.rateApprovalStatus, 'Approved');
    assert.equal(boqVerified.eligibleForCertification, true);
    assert.equal(boqVerified.amount, 240000);
    assert.equal(boqVerified.mrsRateId, verified.id);
    assert.equal(boqVerified.mrsEdition, '2025 First Bi-Annual');
    assert.equal(boqVerified.mrsDistrict, 'Peshawar');
    assert.equal(boqVerified.mrsSourceDocument, 'KPK Gazette Test');
    assert.equal(boqVerified.mrsPageReference, 'Page 101');

    const certVer = await service.verifyBoqItemCertification(boqVerified.id);
    assert.equal(certVer.eligible, true);
    assert.equal(certVer.amount, 240000);
  });

  await t.test('4. Separation of duties, lifecycle transitions, immutable revisions, deletion block & cross-project isolation', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    await service.initialize();

    const users = createDefaultUsers(new Date().toISOString());
    const qs = users.find((u) => u.role === 'quantity_surveyor')!;
    const principal = users.find((u) => u.role === 'principal_engineer')!;
    const viewer = users.find((u) => u.role === 'viewer')!;
    const qaqc = makeRoleUser('qaqc_inspector', 'user-qaqc-01', 'QAQC Inspector');
    const surveyor = makeRoleUser('land_surveyor', 'user-surv-01', 'Land Surveyor');

    const snap = await service.getSnapshot();
    const projA = snap.projects[0]!;
    const projB =
      snap.projects[1] ??
      (await service.createProject(principal, {
        code: 'PRJ-ISO-B',
        name: 'Isolation Project B',
        location: 'Swat',
        clientName: 'Test Client',
        contractAmount: 10_000_000,
        budget: 9_000_000,
        currency: 'PKR',
        status: 'Active',
        progress: 0,
        designCode: 'ACI 318',
        unitSystem: 'SI',
        startDate: '2025-01-01',
        completionDate: '2025-12-31',
      }));

    // Create BOQ NSI item in Project A
    const nsiBoqA = await service.createBoqItem(qs, {
      projectId: projA.id,
      itemNo: 'NSI-77',
      description: 'Special Polymer Joint Sealant',
      unit: 'm',
      quantity: 100,
      rate: 0,
      isNSI: true,
    });

    // Cross-project link rejected on saveRateAnalysis
    await assert.rejects(
      () =>
        service.saveRateAnalysis(qs, {
          projectId: projB.id,
          boqItemId: nsiBoqA.id,
          itemNo: 'NSI-77',
          chapter: 'Chapter 20 — Special',
          description: 'Cross-project violation',
          unit: 'm',
          sourceJustification: 'Vendor quote #12',
          resources: [{ id: 'r1', category: 'material', description: 'Sealant', unit: 'm', quantity: 1, unitRate: 500, totalAmount: 0 }],
          components: [],
        }),
      /Project isolation error/i
    );

    // Non-existent project rejected
    await assert.rejects(
      () =>
        service.saveRateAnalysis(qs, {
          projectId: 'non-existent-project',
          itemNo: 'NSI-404',
          chapter: 'Chapter 20',
          description: 'Missing project',
          unit: 'm',
          sourceJustification: 'Quote',
          resources: [{ id: 'r1', category: 'material', description: 'Sealant', unit: 'm', quantity: 1, unitRate: 500, totalAmount: 0 }],
          components: [],
        }),
      /Project isolation error/i
    );

    // Create valid Draft Rev 1 as QS
    const rev1Draft = await service.saveRateAnalysis(qs, {
      projectId: projA.id,
      boqItemId: nsiBoqA.id,
      itemNo: 'NSI-77',
      chapter: 'Chapter 20 — Special',
      description: 'Special Polymer Joint Sealant',
      unit: 'm',
      unitBasis: 'Per Linear Metre',
      sourceJustification: 'Sika vendor quotation #Q-2025-09',
      resources: [{ id: 'r1', category: 'material', description: 'Polymer Sealant', unit: 'm', quantity: 1, unitRate: 1000, totalAmount: 0 }],
      components: [{ id: 'c1', name: 'OH&P', type: 'percentage', operation: 'addition', value: 10, basis: 'direct_cost', calculatedAmount: 0 }],
    });
    assert.equal(rev1Draft.versionNo, 1);
    assert.equal(rev1Draft.finalAnalyzedRate, 1100);
    assert.equal(rev1Draft.syncState, 'pending');

    // Cannot approve Draft directly
    await assert.rejects(
      () => service.approveRateAnalysis(principal, rev1Draft.id, 'Attempted Draft bypass'),
      /Invalid lifecycle transition/i
    );

    // Submit Rev 1 as QS
    const rev1Submitted = await service.submitRateAnalysis(qs, rev1Draft.id);
    assert.equal(rev1Submitted.lifecycleStatus, 'Submitted for Review');

    // Non-Principal roles cannot approve or reject
    for (const nonApprover of [qs, qaqc, surveyor, viewer]) {
      await assert.rejects(
        () => service.approveRateAnalysis(nonApprover, rev1Submitted.id, 'Unauthorized approval attempt'),
        /Permission denied.*rate_analysis:approve/i
      );
      await assert.rejects(
        () => service.rejectRateAnalysis(nonApprover, rev1Submitted.id, 'Unauthorized rejection attempt'),
        /Permission denied.*rate_analysis:approve/i
      );
    }

    // Approval requires non-empty notes
    await assert.rejects(
      () => service.approveRateAnalysis(principal, rev1Submitted.id, '   '),
      /Mandatory approval notes/i
    );

    // Separation of duties: Principal cannot self-approve own authored/submitted rate analysis
    const selfDraft = await service.saveRateAnalysis(principal, {
      projectId: projA.id,
      itemNo: 'NSI-SELF',
      chapter: 'Chapter 20',
      description: 'PE Authored Item',
      unit: 'm',
      sourceJustification: 'Market survey quote #88',
      resources: [{ id: 'rs', category: 'material', description: 'Mat', unit: 'm', quantity: 1, unitRate: 200, totalAmount: 0 }],
      components: [],
    });
    const selfSub = await service.submitRateAnalysis(principal, selfDraft.id);
    await assert.rejects(
      () => service.approveRateAnalysis(principal, selfSub.id, 'Self approval attempt'),
      /Separation of duties violation/i
    );

    // Principal Engineer approves QS's submitted Rev 1
    const rev1Approved = await service.approveRateAnalysis(
      principal,
      rev1Submitted.id,
      'Verified against Sika distributor quotation Q-2025-09.'
    );
    assert.equal(rev1Approved.lifecycleStatus, 'Approved');
    assert.equal(rev1Approved.approvedRevisionId, rev1Approved.id);

    // Linked BOQ item is now certified at 1,100 × 100 = 110,000
    const boqAfterRev1 = (await service.getSnapshot()).boqItems.find((b) => b.id === nsiBoqA.id)!;
    assert.equal(boqAfterRev1.rateApprovalStatus, 'Approved');
    assert.equal(boqAfterRev1.rate, 1100);
    assert.equal(boqAfterRev1.amount, 110000);
    assert.equal(boqAfterRev1.rateAnalysisId, rev1Approved.id);
    assert.equal(boqAfterRev1.rateAnalysisRevisionNo, 1);

    // Cannot delete Approved rate analysis
    await assert.rejects(
      () => service.deleteRateAnalysis(principal, rev1Approved.id),
      /Immutable audit policy/i
    );

    // Editing Approved Rev 1 creates immutable Draft Rev 2 with NEW ID, keeping Rev 1 intact & BOQ unchanged!
    const rev2Draft = await service.saveRateAnalysis(qs, {
      id: rev1Approved.id,
      projectId: projA.id,
      boqItemId: nsiBoqA.id,
      itemNo: 'NSI-77',
      chapter: 'Chapter 20 — Special',
      description: 'Special Polymer Joint Sealant (Revised)',
      unit: 'm',
      sourceJustification: 'Updated vendor quote #Q-2025-18',
      resources: [{ id: 'r1', category: 'material', description: 'Polymer Sealant', unit: 'm', quantity: 1, unitRate: 1200, totalAmount: 0 }],
      components: [{ id: 'c1', name: 'OH&P', type: 'percentage', operation: 'addition', value: 10, basis: 'direct_cost', calculatedAmount: 0 }],
    });
    assert.notEqual(rev2Draft.id, rev1Approved.id);
    assert.equal(rev2Draft.versionNo, 2);
    assert.equal(rev2Draft.lifecycleStatus, 'Draft');
    assert.equal(rev2Draft.previousRevisionId, rev1Approved.id);
    assert.equal(rev2Draft.finalAnalyzedRate, 1320);

    // Rev 1 MUST still be Approved with original 1,100 rate and BOQ still pointing to Rev 1 (110,000)
    const snapMid = await service.getSnapshot();
    const rev1Preserved = snapMid.rateAnalyses.find((r) => r.id === rev1Approved.id)!;
    assert.equal(rev1Preserved.lifecycleStatus, 'Approved');
    assert.equal(rev1Preserved.finalAnalyzedRate, 1100);
    const boqMid = snapMid.boqItems.find((b) => b.id === nsiBoqA.id)!;
    assert.equal(boqMid.rateAnalysisId, rev1Approved.id);
    assert.equal(boqMid.amount, 110000);

    // Direct rate edit on BOQ clears approval immediately
    const editedBoq = await service.updateBoqItem(qs, nsiBoqA.id, { rate: 9999 });
    assert.equal(editedBoq.rateApprovalStatus, 'Draft');
    assert.equal(editedBoq.eligibleForCertification, false);
    assert.equal(editedBoq.amount, 0);

    // Submit & Approve Rev 2 -> Rev 1 transitions to Superseded (preserving original snapshot + approval evidence!), BOQ updates to Rev 2
    const rev2Sub = await service.submitRateAnalysis(qs, rev2Draft.id);
    const rev2Approved = await service.approveRateAnalysis(principal, rev2Sub.id, 'Approved revised vendor quotation Q-2025-18.');
    assert.equal(rev2Approved.lifecycleStatus, 'Approved');
    assert.equal(rev2Approved.versionNo, 2);

    const snapFinal = await service.getSnapshot();
    const rev1Superseded = snapFinal.rateAnalyses.find((r) => r.id === rev1Approved.id)!;
    assert.equal(rev1Superseded.lifecycleStatus, 'Superseded');
    assert.equal(rev1Superseded.supersededByRevisionId, rev2Approved.id);
    assert.equal(rev1Superseded.finalAnalyzedRate, 1100);
    assert.equal(rev1Superseded.approvedBy, rev1Approved.approvedBy);

    // Superseded revision cannot be deleted either
    await assert.rejects(
      () => service.deleteRateAnalysis(principal, rev1Superseded.id),
      /Immutable audit policy/i
    );

    const boqFinal = snapFinal.boqItems.find((b) => b.id === nsiBoqA.id)!;
    assert.equal(boqFinal.rate, 1320);
    assert.equal(boqFinal.amount, 132000);
    assert.equal(boqFinal.rateAnalysisId, rev2Approved.id);
    assert.equal(boqFinal.rateAnalysisRevisionNo, 2);

    const finalCheck = await service.verifyBoqItemCertification(boqFinal.id);
    assert.equal(finalCheck.eligible, true);
    assert.equal(finalCheck.amount, 132000);

    // Pure calculation check rejects Superseded status explicitly
    const supersededCheck = validateBoqCertificationEligibility(boqFinal, {
      rateAnalysisRecord: rev1Superseded,
      requireLinkedRateAnalysis: true,
      requireApprovalEvidence: true,
    });
    assert.equal(supersededCheck.eligible, false);
    assert.equal(supersededCheck.amount, 0);

    // Check reject lifecycle & dedicated rejectedBy/rejectionNotes fields
    const draftForReject = await service.saveRateAnalysis(qs, {
      projectId: projA.id,
      itemNo: 'NSI-REJ',
      chapter: 'Chapter 20',
      description: 'Test Rejection Item',
      unit: 'm²',
      sourceJustification: 'Initial unverified quote',
      resources: [{ id: 'rr', category: 'material', description: 'Tile', unit: 'm²', quantity: 1, unitRate: 4000, totalAmount: 0 }],
      components: [],
    });
    await service.submitRateAnalysis(qs, draftForReject.id);
    const rejected = await service.rejectRateAnalysis(principal, draftForReject.id, 'Rate exceeds regional benchmark.');
    assert.equal(rejected.lifecycleStatus, 'Rejected');
    assert.ok(rejected.rejectedBy?.includes(principal.name));
    assert.equal(rejected.rejectionNotes, 'Rate exceeds regional benchmark.');

    // Editing Rejected record creates a new Draft revision without overwriting rejected history
    const afterRejectDraft = await service.saveRateAnalysis(qs, {
      id: rejected.id,
      projectId: projA.id,
      itemNo: 'NSI-REJ',
      chapter: 'Chapter 20',
      description: 'Corrected Rejection Item',
      unit: 'm²',
      sourceJustification: 'Revised wholesale quote',
      resources: [{ id: 'rr', category: 'material', description: 'Tile', unit: 'm²', quantity: 1, unitRate: 2500, totalAmount: 0 }],
      components: [],
    });
    assert.notEqual(afterRejectDraft.id, rejected.id);
    assert.equal(afterRejectDraft.lifecycleStatus, 'Draft');
    assert.equal(afterRejectDraft.previousRevisionId, rejected.id);

    // Draft item CAN be deleted cleanly
    await service.deleteRateAnalysis(qs, afterRejectDraft.id);
    const afterDel = (await service.getSnapshot()).rateAnalyses.find((r) => r.id === afterRejectDraft.id);
    assert.equal(afterDel, undefined);

    // Non-Approved BOQ statuses in calculateBoqItemAmount always return 0
    const draftAmt = calculateBoqItemAmount({
      itemNo: 'X1',
      quantity: 10,
      rate: 500,
      isNSI: true,
      rateApprovalStatus: 'Draft',
      rateAnalysisId: 'ra-x',
    });
    assert.equal(draftAmt.amount, 0);
  });
});
