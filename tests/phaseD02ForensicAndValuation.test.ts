import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter, type WorkspaceBackupPayload } from '../src/db/storageAdapter';
import { WorkspaceService } from '../src/services/workspaceService';
import {
  FinancialAnomalyError,
  MIN_ZERO_RATE_JUSTIFICATION_LENGTH,
  isValidZeroRateNsiGovernance,
  parseStrictFiniteNumber,
} from '../src/engineering/financialIntegrity';
import {
  assertJsonSafeValue,
  computeCanonicalDigest,
  decodeForensicValue,
  encodeForensicValue,
} from '../src/engineering/forensicJsonCodec';
import {
  summarizeBoqValuation,
  validateBoqCertificationEligibility,
} from '../src/engineering/quantitySurveying';
import type { RateAnalysisRecord } from '../src/types/domain';

test('Phase D0.2 — Forensic Parsing, Lossless Codec, Valuation Quarantine & Zero-Rate NSI Governance', async (t) => {
  await t.test('1. parseStrictFiniteNumber rejects all implicit JS coercions and negative/non-finite inputs', () => {
    const badValues: unknown[] = [
      null,
      undefined,
      '',
      '   ',
      '0x10',
      'abc',
      false,
      true,
      [],
      [1],
      {},
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -0.01,
      -500,
    ];
    for (const raw of badValues) {
      const res = parseStrictFiniteNumber(raw, {
        field: 'rate',
      });
      assert.equal(res.ok, false, `Expected strict rejection for ${String(raw)}`);
      if (!res.ok) {
        assert.ok(res.code.length > 0);
        assert.ok(res.reason.includes('rate'));
      }
    }

    const okStringNum = parseStrictFiniteNumber('42', { field: 'rate' });
    assert.equal(okStringNum.ok, true);
    if (okStringNum.ok) assert.equal(okStringNum.value, 42);

    const okZero = parseStrictFiniteNumber(0, { field: 'rate', allowZero: true });
    assert.equal(okZero.ok, true);
    if (okZero.ok) assert.equal(okZero.value, 0);

    const rejectZero = parseStrictFiniteNumber(0, { field: 'compositeRate', allowZero: false });
    assert.equal(rejectZero.ok, false);

    const okPos = parseStrictFiniteNumber(1234.56, { field: 'rate' });
    assert.equal(okPos.ok, true);
    if (okPos.ok) assert.equal(okPos.value, 1234.56);
  });

  await t.test('2. cep-forensic-value/v1 codec round-trips special JS values & produces key-order-independent digests', async () => {
    const original = {
      nanVal: Number.NaN,
      posInf: Number.POSITIVE_INFINITY,
      negInf: Number.NEGATIVE_INFINITY,
      negZero: -0,
      undefVal: undefined,
      nested: { b: 2, a: 1 },
    };
    const encoded = encodeForensicValue(original);
    const json = JSON.stringify(encoded);
    const decoded = decodeForensicValue(JSON.parse(json)) as typeof original;

    assert.ok(Number.isNaN(decoded.nanVal));
    assert.equal(decoded.posInf, Number.POSITIVE_INFINITY);
    assert.equal(decoded.negInf, Number.NEGATIVE_INFINITY);
    assert.ok(Object.is(decoded.negZero, -0));
    assert.equal(decoded.undefVal, undefined);
    assert.deepEqual(decoded.nested, { a: 1, b: 2 });

    // Key-order independent canonical SHA-256 digest
    const d1 = await computeCanonicalDigest({ z: 1, a: { y: 2, x: 3 } });
    const d2 = await computeCanonicalDigest({ a: { x: 3, y: 2 }, z: 1 });
    assert.equal(d1.sha256, d2.sha256);

    // Reject circular references & BigInt
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    assert.throws(() => assertJsonSafeValue(circular), /Circular reference|depth/i);
    assert.throws(() => assertJsonSafeValue({ big: BigInt(10) }), /Unsupported/i);
  });

  await t.test('3. FinancialAnomalyError preserves structured forensic metadata and valuation quarantine computes forensic deltas', async () => {
    const anomalyErr = new FinancialAnomalyError({
      code: 'NEGATIVE_AMOUNT',
      entityType: 'project',
      entityId: 'proj-bad-01',
      field: 'contractAmount',
      rawValueDescription: '-100000',
    });
    assert.equal(anomalyErr.field, 'contractAmount');
    assert.equal(anomalyErr.rawValueDescription, '-100000');

    const summary = summarizeBoqValuation([
      {
        id: 'boq-neg-1',
        projectId: 'proj-1',
        itemNo: '9.01',
        quantity: -50,
        rate: 1000,
        amount: 0,
        isNSI: false,
        sourceOfRate: 'Verified Official MRS Rate',
        rateApprovalStatus: 'Approved',
      },
      {
        id: 'boq-good-1',
        projectId: 'proj-1',
        itemNo: '9.02',
        quantity: 10,
        rate: 200,
        amount: 0,
        isNSI: true,
        rateApprovalStatus: 'Draft',
        sourceOfRate: 'NSI — Rate Required',
      },
    ]);
    assert.equal(summary.validRawBoqAmount, 2000);
    assert.equal(summary.rawBoqAmount, 2000);
    assert.equal(summary.certifiedBoqAmount, 0);
    assert.equal(summary.quarantinedItemsCount, 1);
    assert.equal(summary.quarantinedSignedRawDelta, -50_000);
    assert.equal(summary.quarantinedItems[0]?.id, 'boq-neg-1');

    // Restore backup with negative BOQ rate and negative MRS compositeRate -> quarantined + audit log emitted
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;
    const exported = await service.exportBackup(principal);

    const poisoned: WorkspaceBackupPayload = structuredClone(exported);
    delete poisoned.integrity;
    poisoned.data.boq_items[0] = {
      ...poisoned.data.boq_items[0],
      rate: -420,
      rateApprovalStatus: 'Approved',
      isRateLocked: false,
      eligibleForCertification: true,
    };
    poisoned.data.mrs_rates[0] = {
      ...poisoned.data.mrs_rates[0],
      compositeRate: -99,
      verificationStatus: 'Verified Official MRS Rate',
    };

    await service.importBackup(principal, poisoned);
    const snap = await service.getSnapshot();
    const restoredBoq = snap.boqItems.find((b) => b.id === poisoned.data.boq_items[0].id)!;
    const restoredMrs = snap.mrsRates.find((m) => m.id === poisoned.data.mrs_rates[0].id)!;

    assert.equal(restoredBoq.rate, -420, 'Negative BOQ rate must NOT be silently clamped to 0');
    assert.equal(restoredBoq.amount, 0);
    assert.equal(restoredBoq.isRateLocked, true);
    assert.ok(restoredBoq.financialAnomaly);

    assert.equal(restoredMrs.compositeRate, -99, 'Negative MRS rate must NOT be silently clamped to 0');
    assert.equal(restoredMrs.verificationStatus, 'Imported — Not Verified');
    assert.ok(restoredMrs.financialAnomaly);

    const anomalyAudits = snap.auditLogs.filter((a) => a.entityType === 'financial_anomaly');
    assert.ok(anomalyAudits.length >= 2, 'Restore must emit Tier-2 financial_anomaly audit records');
  });

  await t.test('4. Zero-rate NSI governance: approval and restore persistence (DEF-07)', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();
    const qs = init.users.find((u) => u.role === 'quantity_surveyor')!;
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;
    const project = init.projects[0]!;

    const boq = await service.createBoqItem(qs, {
      projectId: project.id,
      itemNo: '12.01',
      category: 'Employer Supplied',
      description: 'Employer supplied steel girders installation included in item 12.02',
      unit: 'MT',
      quantity: 25,
      rate: 0,
      isNSI: true,
    });

    const raDraft = await service.saveRateAnalysis(qs, {
      projectId: project.id,
      boqItemId: boq.id,
      itemNo: '12.01',
      chapter: 'Chapter 12',
      description: 'Employer supplied steel girders',
      unit: 'MT',
      sourceJustification: 'Contract Special Conditions Clause 4.12',
      resources: [
        {
          id: 'res-zero-1',
          category: 'material',
          description: 'Employer supplied girder stock',
          unit: 'MT',
          quantity: 1,
          unitRate: 0,
          totalAmount: 0,
        },
      ],
      components: [],
    });
    await service.submitRateAnalysis(qs, raDraft.id);

    // Reject approval without zero-rate classification / justification
    await assert.rejects(
      () => service.approveRateAnalysis(principal, raDraft.id, 'Approved by principal'),
      /Zero-rate NSI governance failure/i
    );

    // Reject short justification (< 20 chars)
    await assert.rejects(
      () =>
        service.approveRateAnalysis(principal, raDraft.id, 'Approved by principal', {
          zeroRateClassification: 'EMPLOYER_SUPPLIED_MATERIAL',
          zeroRateJustification: 'Too short',
        }),
      /Zero-rate NSI governance failure/i
    );

    const justification =
      'Steel girders procured and delivered to site directly by Employer per Clause 4.12.';
    assert.ok(justification.length >= MIN_ZERO_RATE_JUSTIFICATION_LENGTH);

    const approvedRa = await service.approveRateAnalysis(
      principal,
      raDraft.id,
      'Verified against Contract Clause 4.12 employer supply schedule.',
      {
        zeroRateClassification: 'EMPLOYER_SUPPLIED_MATERIAL',
        zeroRateJustification: justification,
      }
    );
    assert.equal(approvedRa.lifecycleStatus, 'Approved');
    assert.equal(approvedRa.finalAnalyzedRate, 0);
    assert.equal(approvedRa.zeroRateClassification, 'EMPLOYER_SUPPLIED_MATERIAL');

    const snapAfterApprove = await service.getSnapshot();
    const approvedBoq = snapAfterApprove.boqItems.find((b) => b.id === boq.id)!;
    assert.equal(approvedBoq.rateApprovalStatus, 'Approved');
    assert.equal(approvedBoq.eligibleForCertification, true);
    assert.equal(approvedBoq.isRateLocked, false);
    assert.equal(approvedBoq.zeroRateClassification, 'EMPLOYER_SUPPLIED_MATERIAL');

    // Direct eligibility check passes with governance and fails without it
    const validCheck = validateBoqCertificationEligibility(approvedBoq, {
      rateAnalysisRecord: approvedRa,
      requireLinkedRateAnalysis: true,
      requireApprovalEvidence: true,
    });
    assert.equal(validCheck.eligible, true);

    const strippedCheck = validateBoqCertificationEligibility(
      { ...approvedBoq, zeroRateClassification: undefined, zeroRateJustification: undefined },
      {
        rateAnalysisRecord: {
          ...approvedRa,
          zeroRateClassification: undefined,
          zeroRateJustification: undefined,
        } as RateAnalysisRecord,
        requireLinkedRateAnalysis: true,
        requireApprovalEvidence: true,
      }
    );
    assert.equal(strippedCheck.eligible, false);
    assert.equal(
      isValidZeroRateNsiGovernance({
        rate: 0,
        zeroRateClassification: 'INCLUDED_IN_OTHER_ITEM',
        zeroRateJustification: justification,
      }).valid,
      true
    );

    // DEF-07: Export & restore preserves Approved zero-rate NSI rate analysis & BOQ item
    const backup = await service.exportBackup(principal);
    await service.importBackup(principal, backup);
    const snapAfterRestore = await service.getSnapshot();
    const restoredRa = snapAfterRestore.rateAnalyses.find((r) => r.id === approvedRa.id)!;
    const restoredBoq = snapAfterRestore.boqItems.find((b) => b.id === boq.id)!;
    assert.equal(restoredRa.lifecycleStatus, 'Approved');
    assert.equal(restoredBoq.rateApprovalStatus, 'Approved');
    assert.equal(restoredBoq.eligibleForCertification, true);
  });
});
