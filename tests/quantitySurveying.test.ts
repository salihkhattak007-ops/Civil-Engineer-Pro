import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { convertEngineeringQuantity, roundQuantity } from '../src/engineering/measurementUnits';
import {
  calculateBoqItemAmount,
  validateBoqCertificationEligibility,
  summarizeBoqByChapter,
  evaluateMeasurementEntries,
  compareBoqRevisionSnapshots,
  type BoqItemCalcInput,
  type RateApprovalStatusType,
} from '../src/engineering/quantitySurveying';

describe('Phase 5B — Quantity Surveying & BOQ Engineering Validation', () => {
  it('1. BOQ Arithmetic & Amount Calculation', () => {
    // Verified Official Schedule item
    const res1 = calculateBoqItemAmount({
      itemNo: '1.01',
      quantity: 100,
      rate: 550,
      isNSI: false,
      rateApprovalStatus: 'Approved',
      sourceOfRate: 'Verified Official MRS Rate',
      mrsRateId: 'mrs-1.01',
      mrsEdition: '2025 First Bi-Annual',
      mrsDistrict: 'Peshawar',
    });
    assert.equal(res1.amount, 55000);
    assert.equal(res1.isApprovedForCertification, true);
    assert.equal(res1.isRateLocked, false);

    // Schedule item with omitted approval/source metadata MUST fail closed
    const missingMeta = calculateBoqItemAmount({
      itemNo: '1.01b',
      quantity: 100,
      rate: 550,
      isNSI: false,
    });
    assert.equal(missingMeta.amount, 0);
    assert.equal(missingMeta.isApprovedForCertification, false);
    assert.equal(missingMeta.isRateLocked, true);

    // Unapproved NSI item (Rule 1: rate=0, amount=0, locked)
    const res2 = calculateBoqItemAmount({
      itemNo: '2.01',
      quantity: 50,
      rate: 12000,
      isNSI: true,
      rateApprovalStatus: 'Draft',
    });
    assert.equal(res2.amount, 0);
    assert.equal(res2.isApprovedForCertification, false);
    assert.equal(res2.isRateLocked, true);

    // Approved NSI item WITHOUT linked rateAnalysisId must fail closed
    const resNoLink = calculateBoqItemAmount({
      itemNo: '2.01b',
      quantity: 50,
      rate: 12000,
      isNSI: true,
      rateApprovalStatus: 'Approved',
    });
    assert.equal(resNoLink.amount, 0);
    assert.equal(resNoLink.isApprovedForCertification, false);
    assert.equal(resNoLink.isRateLocked, true);

    // Approved NSI item WITH valid rateAnalysisId
    const res3 = calculateBoqItemAmount({
      itemNo: '2.01',
      quantity: 50,
      rate: 12000,
      isNSI: true,
      rateApprovalStatus: 'Approved',
      sourceOfRate: 'Approved Rate Analysis',
      rateAnalysisId: 'ra-test-01',
    });
    assert.equal(res3.amount, 600000);
    assert.equal(res3.isApprovedForCertification, true);
    assert.equal(res3.isRateLocked, false);

    // Unverified MRS or Market Rate must never certify
    const unverifiedMrs = calculateBoqItemAmount({
      itemNo: '1.05',
      quantity: 20,
      rate: 5000,
      isNSI: false,
      sourceOfRate: 'Imported — Not Verified',
    });
    assert.equal(unverifiedMrs.amount, 0);
    assert.equal(unverifiedMrs.isApprovedForCertification, false);
    assert.equal(unverifiedMrs.isRateLocked, true);

    // Rounding edge case: 1.005 -> 1.01
    assert.equal(roundQuantity(1.005, 2), 1.01);

    // Central certification validator rejects disallowed sources and mismatched projects
    const eligCheck = validateBoqCertificationEligibility({
      projectId: 'proj-a',
      itemNo: '2.02',
      quantity: 10,
      rate: 1500,
      isNSI: true,
      rateApprovalStatus: 'Approved',
      sourceOfRate: 'Approved Rate Analysis',
      rateAnalysisId: 'ra-1',
      rateAnalysisProjectId: 'proj-b',
    });
    assert.equal(eligCheck.eligible, false);
    assert.equal(eligCheck.amount, 0);
  });

  it('2. Chapter Subtotals & Grand Totals', () => {
    const items: BoqItemCalcInput[] = [
      {
        id: 'boq-ch-101',
        itemNo: '1.01',
        chapter: 'Chapter 03 — Earthwork',
        quantity: 1000,
        rate: 500,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        mrsRateId: 'mrs-ch-101',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
      },
      {
        id: 'boq-ch-102',
        itemNo: '1.02',
        chapter: 'Chapter 03 — Earthwork',
        quantity: 500,
        rate: 800,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        mrsRateId: 'mrs-ch-102',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
      },
      { id: 'boq-ch-201', itemNo: '2.01', chapter: 'Chapter 05 — Concrete', quantity: 200, rate: 25000, isNSI: true, rateApprovalStatus: 'Draft' as RateApprovalStatusType }, // unapproved
      {
        id: 'boq-ch-202',
        itemNo: '2.02',
        chapter: 'Chapter 05 — Concrete',
        quantity: 100,
        rate: 28000,
        isNSI: true,
        rateApprovalStatus: 'Approved' as RateApprovalStatusType,
        sourceOfRate: 'Approved Rate Analysis',
        rateAnalysisId: 'ra-test-02',
      }, // approved
    ];

    const summary = summarizeBoqByChapter(items);
    assert.equal(summary.totalItems, 4);
    assert.equal(summary.approvedItemsCount, 3);
    assert.equal(summary.unapprovedNsiCount, 1);
    assert.equal(summary.grandTotalApproved, 500000 + 400000 + 2800000); // 1.01 (500k) + 1.02 (400k) + 2.02 (2.8M) = 3,700,000
    assert.equal(summary.chapters.length, 2);

    // D3 & D6: Missing mrsRateId or explicit zero-lock must fail closed in summarizeBoqByChapter
    const missingMrsLink = calculateBoqItemAmount({
      itemNo: '1.99',
      quantity: 10,
      rate: 500,
      isNSI: false,
      rateApprovalStatus: 'Approved',
      sourceOfRate: 'Verified Official MRS Rate',
    });
    assert.equal(missingMrsLink.amount, 0);
    assert.equal(missingMrsLink.isApprovedForCertification, false);

    const lockedTamperSummary = summarizeBoqByChapter([
      {
        id: 'boq-locked-tamper',
        itemNo: '3.01',
        chapter: 'Chapter 06',
        quantity: 10,
        rate: 500,
        amount: 5000,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        isRateLocked: true,
        eligibleForCertification: false,
      },
    ]);
    assert.equal(lockedTamperSummary.approvedItemsCount, 0);
    assert.equal(lockedTamperSummary.grandTotalApproved, 0);
  });

  it('3. Measurement Sheets Arithmetic & Void Deductions', () => {
    const evalRes = evaluateMeasurementEntries([
      {
        itemRef: 'Footing F1',
        location: 'Grid A-1',
        description: 'Foundation excavation',
        count: 4,
        lengthM: 3.0,
        widthM: 3.0,
        heightDepthM: 1.5,
        multiplier: 1,
        isDeduction: false,
      },
      {
        itemRef: 'Pipe Void',
        location: 'Grid A-1',
        description: 'Deduction for utility sleeve',
        count: 2,
        lengthM: 3.0,
        widthM: 0.5,
        heightDepthM: 0.5,
        multiplier: 1,
        isDeduction: true,
      },
    ]);

    // Gross = 4 * 3 * 3 * 1.5 = 54.0 m³
    // Deduction = 2 * 3 * 0.5 * 0.5 = 1.5 m³
    // Net = 52.5 m³
    assert.equal(evalRes.grossQuantity, 54.0);
    assert.equal(evalRes.deductionQuantity, 1.5);
    assert.equal(evalRes.netQuantity, 52.5);
    assert.equal(evalRes.ok, true);
  });

  it('4. Unit Conversions & Dimensional Validation', () => {
    const conv = convertEngineeringQuantity(100, 'ft', 'm');
    assert.equal(conv.convertedValue, 30.48);
    assert.equal(conv.dimension, 'length');

    // Incompatible dimension test
    assert.throws(() => {
      convertEngineeringQuantity(50, 'm²', 'm³');
    }, /Incompatible unit conversion/i);
  });

  it('5. BOQ Revision Snapshot Comparison', () => {
    const rev0: BoqItemCalcInput[] = [
      {
        id: 'rev-101',
        itemNo: '1.01',
        chapter: 'Chapter 03',
        quantity: 1000,
        rate: 500,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        mrsRateId: 'mrs-101',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
      },
      {
        id: 'rev-102',
        itemNo: '1.02',
        chapter: 'Chapter 03',
        quantity: 200,
        rate: 1000,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        mrsRateId: 'mrs-102',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
      },
    ];
    const rev1: BoqItemCalcInput[] = [
      {
        id: 'rev-101',
        itemNo: '1.01',
        chapter: 'Chapter 03',
        quantity: 1200,
        rate: 500,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        mrsRateId: 'mrs-101',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
      }, // quantity changed
      {
        id: 'rev-102',
        itemNo: '1.02',
        chapter: 'Chapter 03',
        quantity: 200,
        rate: 1000,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        mrsRateId: 'mrs-102',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
      },
      {
        id: 'rev-103',
        itemNo: '1.03',
        chapter: 'Chapter 05',
        quantity: 50,
        rate: 25000,
        isNSI: false,
        rateApprovalStatus: 'Approved',
        sourceOfRate: 'Verified Official MRS Rate',
        mrsRateId: 'mrs-103',
        mrsEdition: '2025 First Bi-Annual',
        mrsDistrict: 'Peshawar',
      }, // added item
    ];

    const diff = compareBoqRevisionSnapshots(rev0, rev1);
    assert.equal(diff.addedItems.length, 1);
    assert.equal(diff.addedItems[0], '1.03');
    assert.equal(diff.modifiedItems.length, 1);
    assert.equal(diff.modifiedItems[0].field, 'quantity');
    assert.equal(diff.netCostVariance, 50 * 25000 /* added 1.03 */ + 200 * 500 /* 1.01 qty delta */);

    // D6: When supplied empty mrsRates context, unlinked MRS items fail closed to 0
    const strictContextDiff = compareBoqRevisionSnapshots(rev0, rev1, { mrsRates: [] });
    assert.equal(strictContextDiff.oldGrandTotal, 0);
    assert.equal(strictContextDiff.newGrandTotal, 0);
    assert.equal(strictContextDiff.netCostVariance, 0);
  });
});
