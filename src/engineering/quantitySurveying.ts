/**
 * CIVIL ENGINEER PRO — Quantity Surveying & Cost Estimation Engine
 *
 * Deterministic engineering calculations for:
 * - BOQ item amount evaluation with strict NSI rate-lock rules
 * - Chapter grouping and subtotal aggregation (separating approved vs unapproved amounts)
 * - Measurement Sheet calculation (Length × Width × Height, multipliers, additions & deductions)
 * - Revision delta comparison (added, modified, removed items, and financial variance)
 */

import { roundQuantity } from './measurementUnits';
import {
  isValidZeroRateNsiGovernance,
  parseStrictFiniteNumber,
  type FinancialAnomalyRecord,
  type ZeroRateNSIClassification,
} from './financialIntegrity';
import type { MRSRateRecord, NSILifecycleStatus, RateAnalysisRecord } from '../types/domain';

export type RateSourceType =
  | 'Verified Official MRS Rate'
  | 'Imported — Not Verified'
  | 'NSI — Rate Required'
  | 'Market Rate'
  | 'User Entered'
  | 'Approved Rate Analysis'
  | 'Rejected'
  | 'Superseded';

export type RateApprovalStatusType = 'Draft' | 'Submitted' | 'Approved' | 'Rejected';

export interface BoqItemCalcInput {
  id?: string;
  projectId?: string;
  itemNo: string;
  chapter?: string;
  quantity: number;
  rate: number;
  amount?: number;
  isNSI: boolean;
  rateApprovalStatus?: RateApprovalStatusType;
  sourceOfRate?: RateSourceType;
  rateAnalysisId?: string | null;
  rateAnalysisRevisionNo?: number | null;
  rateAnalysisStatus?: NSILifecycleStatus;
  rateAnalysisProjectId?: string;
  mrsRateId?: string | null;
  mrsEdition?: string;
  mrsDistrict?: string;
  mrsSourceDocument?: string;
  mrsPageReference?: string;
  mrsCode?: string;
  isRateLocked?: boolean;
  eligibleForCertification?: boolean;
  parentItemId?: string | null;
  zeroRateClassification?: ZeroRateNSIClassification | null;
  zeroRateJustification?: string | null;
  financialAnomaly?: FinancialAnomalyRecord | null;
}

export interface BoqItemAmountResult {
  amount: number;
  isApprovedForCertification: boolean;
  isRateLocked: boolean;
  statusNote: string;
}

export interface BoqValuationContextOptions {
  rateAnalyses?: RateAnalysisRecord[];
  mrsRates?: MRSRateRecord[];
  requireLinkedRateAnalysis?: boolean;
  requireLinkedMrs?: boolean;
  requireApprovalEvidence?: boolean;
}

export interface BoqEligibilityValidationOptions {
  rateAnalysisRecord?: RateAnalysisRecord | null;
  mrsRecord?: MRSRateRecord | null;
  requireLinkedRateAnalysis?: boolean;
  requireLinkedMrs?: boolean;
  requireApprovalEvidence?: boolean;
  respectExplicitZeroLock?: boolean;
}

export interface BoqEligibilityValidationResult {
  eligible: boolean;
  amount: number;
  isRateLocked: boolean;
  reasons: string[];
}

export interface BoqItemValuationDetail {
  rawAmount: number;
  certifiedAmount: number;
  lockedAmount: number;
  eligible: boolean;
  isRateLocked: boolean;
  statusLabel: string;
  reasons: string[];
  quarantined?: boolean;
}

export interface BoqQuarantinedItemSummary {
  id: string;
  itemNo: string;
  reason: string;
  rawQuantity: unknown;
  rawRate: unknown;
}

export interface BoqPortfolioValuationSummary {
  totalItems: number;
  certifiedItemsCount: number;
  lockedItemsCount: number;
  rawBoqAmount: number;
  validRawBoqAmount: number;
  certifiedBoqAmount: number;
  lockedBoqAmount: number;
  quarantinedItemsCount: number;
  quarantinedSignedRawDelta: number;
  quarantinedItems: BoqQuarantinedItemSummary[];
  byItemId: Record<string, BoqItemValuationDetail>;
}

const DISALLOWED_RATE_SOURCES: ReadonlySet<string> = new Set([
  'Imported — Not Verified',
  'NSI — Rate Required',
  'Market Rate',
  'User Entered',
  'Rejected',
  'Superseded',
]);

/**
 * Central service-layer validator determining whether a BOQ item is legally eligible
 * for certified BOQ totals and future IPC valuation. Fails closed when metadata,
 * strict numeric bounds, zero-rate NSI governance, or linked verification records
 * are missing or invalid.
 */
export function validateBoqCertificationEligibility(
  item: BoqItemCalcInput,
  options: BoqEligibilityValidationOptions = {}
): BoqEligibilityValidationResult {
  const reasons: string[] = [];

  if (item.financialAnomaly) {
    reasons.push(
      `Quarantined financial anomaly (${item.financialAnomaly.code}) on ${item.financialAnomaly.field}: raw=${item.financialAnomaly.rawValueDescription}`
    );
  }

  const qtyParsed = parseStrictFiniteNumber(item.quantity, {
    field: 'quantity',
    allowNegative: false,
    allowZero: true,
    negativeCode: 'NEGATIVE_QUANTITY',
  });
  const rateParsed = parseStrictFiniteNumber(item.rate, {
    field: 'rate',
    allowNegative: false,
    allowZero: true,
    negativeCode: 'NEGATIVE_RATE',
  });

  if (!qtyParsed.ok) {
    reasons.push(`Invalid quantity: ${qtyParsed.reason}`);
  }
  if (!rateParsed.ok) {
    reasons.push(`Invalid rate: ${rateParsed.reason}`);
  }

  const qty = qtyParsed.ok ? qtyParsed.value : 0;
  const rawRate = rateParsed.ok ? rateParsed.value : 0;

  if (item.sourceOfRate && DISALLOWED_RATE_SOURCES.has(item.sourceOfRate)) {
    reasons.push(`Rate source '${item.sourceOfRate}' is not eligible for certification.`);
  }

  if (options.respectExplicitZeroLock) {
    if (item.isRateLocked === true || item.eligibleForCertification === false) {
      reasons.push('BOQ item is explicitly marked locked or ineligible for certification.');
    }
    if (typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount <= 0 && qty * rawRate > 0) {
      reasons.push('BOQ item carries a locked zero stored amount.');
    }
  }

  if (item.isNSI) {
    if (item.rateApprovalStatus !== 'Approved') {
      reasons.push(`NSI item approval status is '${item.rateApprovalStatus ?? 'Draft'}', expected 'Approved'.`);
    }
    if (item.sourceOfRate !== 'Approved Rate Analysis') {
      reasons.push(`NSI item sourceOfRate must be 'Approved Rate Analysis' (got '${item.sourceOfRate ?? 'Unspecified'}').`);
    }
    if (!item.rateAnalysisId || !item.rateAnalysisId.trim()) {
      reasons.push('Approved NSI item requires a linked rateAnalysisId reference.');
    }
    if (item.rateAnalysisStatus && item.rateAnalysisStatus !== 'Approved') {
      reasons.push(`Linked rate analysis status is '${item.rateAnalysisStatus}', expected 'Approved'.`);
    }
    if (item.projectId && item.rateAnalysisProjectId && item.projectId !== item.rateAnalysisProjectId) {
      reasons.push('Project ID mismatch between BOQ item and linked rate analysis.');
    }

    const ra = options.rateAnalysisRecord;
    const requireLinked = options.requireLinkedRateAnalysis ?? false;
    if (requireLinked && !ra) {
      reasons.push('Linked approved RateAnalysisRecord could not be found.');
    }

    if (rateParsed.ok && rawRate === 0) {
      const zeroRateGovernance = isValidZeroRateNsiGovernance({
        rate: rawRate,
        zeroRateClassification: item.zeroRateClassification ?? ra?.zeroRateClassification,
        zeroRateJustification: item.zeroRateJustification ?? ra?.zeroRateJustification,
        approvedBy: ra?.approvedBy ?? (options.requireApprovalEvidence ? undefined : 'verified'),
        approvedAt: ra?.approvedAt ?? (options.requireApprovalEvidence ? undefined : 'verified'),
        approvalNotes: ra?.approvalNotes ?? (options.requireApprovalEvidence ? undefined : 'verified'),
      });
      if (!zeroRateGovernance.valid) {
        reasons.push(...zeroRateGovernance.reasons);
      }
    }

    if (ra) {
      if (ra.financialAnomaly) {
        reasons.push(`Linked RateAnalysisRecord '${ra.id}' is quarantined (${ra.financialAnomaly.code}).`);
      }
      if (item.rateAnalysisId && ra.id !== item.rateAnalysisId) {
        reasons.push(`BOQ item rateAnalysisId '${item.rateAnalysisId}' does not match record '${ra.id}'.`);
      }
      if (ra.lifecycleStatus !== 'Approved') {
        reasons.push(`RateAnalysisRecord '${ra.id}' lifecycleStatus is '${ra.lifecycleStatus}', expected 'Approved'.`);
      }
      if (item.projectId && ra.projectId !== item.projectId) {
        reasons.push(`Cross-project violation: BOQ project '${item.projectId}' !== RateAnalysis project '${ra.projectId}'.`);
      }
      if (
        item.rateAnalysisRevisionNo !== undefined &&
        item.rateAnalysisRevisionNo !== null &&
        ra.versionNo !== item.rateAnalysisRevisionNo
      ) {
        reasons.push(
          `Revision mismatch: BOQ references v${item.rateAnalysisRevisionNo}, record is v${ra.versionNo}.`
        );
      }
      if (options.requireApprovalEvidence) {
        if (!ra.approvedBy?.trim() || !ra.approvedAt?.trim() || !ra.approvalNotes?.trim()) {
          reasons.push('Approved RateAnalysisRecord is missing mandatory approval evidence (approvedBy/approvedAt/approvalNotes).');
        }
      }
      const raRateParsed = parseStrictFiniteNumber(ra.finalAnalyzedRate, {
        field: 'finalAnalyzedRate',
        allowNegative: false,
        allowZero: true,
        negativeCode: 'NEGATIVE_RATE',
      });
      if (!raRateParsed.ok) {
        reasons.push(`Linked RateAnalysis final rate is invalid: ${raRateParsed.reason}`);
      } else if (Math.abs(roundQuantity(raRateParsed.value, 2) - roundQuantity(rawRate, 2)) > 0.01) {
        reasons.push(`BOQ rate (${rawRate}) does not match approved RateAnalysis final rate (${ra.finalAnalyzedRate}).`);
      }
    }
  } else {
    // Schedule item: fail closed if approval status, linked MRS reference, or official MRS verification is missing/unverified
    if (item.rateApprovalStatus !== 'Approved') {
      reasons.push(`Schedule item approval status is '${item.rateApprovalStatus ?? 'Draft'}', expected 'Approved'.`);
    }
    if (item.sourceOfRate !== 'Verified Official MRS Rate') {
      reasons.push(`Schedule item requires 'Verified Official MRS Rate' (got '${item.sourceOfRate ?? 'Unspecified'}').`);
    }
    if (!item.mrsRateId || !item.mrsRateId.trim()) {
      reasons.push("Verified Official MRS BOQ item requires a linked 'mrsRateId' reference.");
    }
    if (options.requireApprovalEvidence) {
      if (!item.mrsEdition?.trim() || !item.mrsDistrict?.trim()) {
        reasons.push("Verified Official MRS BOQ item requires 'mrsEdition' and 'mrsDistrict' provenance.");
      }
    }
    const mrs = options.mrsRecord;
    const requireLinkedMrs = options.requireLinkedMrs ?? false;
    if (requireLinkedMrs && !mrs) {
      reasons.push('Linked Verified Official MRS record could not be found.');
    }
    if (mrs) {
      if (mrs.financialAnomaly) {
        reasons.push(`Linked MRS record '${mrs.itemCode}' is quarantined (${mrs.financialAnomaly.code}).`);
      }
      if (item.mrsRateId && mrs.id !== item.mrsRateId) {
        reasons.push(`BOQ mrsRateId '${item.mrsRateId}' does not match MRS record '${mrs.id}'.`);
      }
      if (mrs.verificationStatus !== 'Verified Official MRS Rate') {
        reasons.push(`Linked MRS record '${mrs.itemCode}' status is '${mrs.verificationStatus}', not verified.`);
      }
      const mrsRateParsed = parseStrictFiniteNumber(mrs.compositeRate, {
        field: 'compositeRate',
        allowNegative: false,
        allowZero: false,
        negativeCode: 'NEGATIVE_COMPOSITE_RATE',
      });
      if (!mrsRateParsed.ok) {
        reasons.push(`Linked MRS record '${mrs.itemCode}' has invalid compositeRate (${mrs.compositeRate}).`);
      } else if (Math.abs(roundQuantity(mrsRateParsed.value, 2) - roundQuantity(rawRate, 2)) > 0.01) {
        reasons.push(`BOQ rate (${rawRate}) does not match verified MRS compositeRate (${mrs.compositeRate}).`);
      }
      if (item.mrsEdition && mrs.edition !== item.mrsEdition) {
        reasons.push(`MRS edition mismatch: BOQ '${item.mrsEdition}' !== MRS '${mrs.edition}'.`);
      }
      if (item.mrsDistrict && mrs.district !== 'All Districts' && mrs.district !== item.mrsDistrict) {
        reasons.push(`MRS district mismatch: BOQ '${item.mrsDistrict}' !== MRS '${mrs.district}'.`);
      }
      if (
        item.mrsSourceDocument?.trim() &&
        mrs.sourceDocument?.trim() &&
        item.mrsSourceDocument.trim() !== mrs.sourceDocument.trim()
      ) {
        reasons.push(
          `MRS source document mismatch: BOQ '${item.mrsSourceDocument}' !== MRS '${mrs.sourceDocument}'.`
        );
      }
      if (
        item.mrsPageReference?.trim() &&
        mrs.pageReference?.trim() &&
        item.mrsPageReference.trim() !== mrs.pageReference.trim()
      ) {
        reasons.push(
          `MRS page reference mismatch: BOQ '${item.mrsPageReference}' !== MRS '${mrs.pageReference}'.`
        );
      }
      if (
        item.mrsCode?.trim() &&
        mrs.itemCode?.trim() &&
        item.mrsCode.trim() !== mrs.itemCode.trim()
      ) {
        reasons.push(`MRS itemCode mismatch: BOQ '${item.mrsCode}' !== MRS '${mrs.itemCode}'.`);
      }
      if (options.requireApprovalEvidence) {
        if (
          !mrs.edition?.trim() ||
          !mrs.district?.trim() ||
          !mrs.sourceDocument?.trim() ||
          !mrs.pageReference?.trim() ||
          !mrs.verifiedBy?.trim() ||
          !mrs.verifiedAt?.trim() ||
          !mrs.verificationEvidence?.trim()
        ) {
          reasons.push(
            'Linked Verified Official MRS record is missing mandatory verification or documentary evidence.'
          );
        }
      }
    }
  }

  const eligible = reasons.length === 0;
  const computed = eligible ? roundQuantity(qty * rawRate, 2) : 0;
  return {
    eligible,
    amount: computed,
    isRateLocked: !eligible,
    reasons,
  };
}

/**
 * Calculates the line amount of a BOQ item.
 * STRICT FAIL-CLOSED RULES:
 * - Unapproved, rejected, or superseded NSI items ALWAYS yield amount=0 and isApprovedForCertification=false.
 * - Unverified, rejected, or superseded MRS/schedule rates NEVER certify (amount=0, isRateLocked=true).
 * - Missing rateApprovalStatus or missing official sourceOfRate ALWAYS fails closed (amount=0, isRateLocked=true).
 * - NSI items with missing rateAnalysisId or non-Approved linked analysis yield amount=0.
 * - Quarantined/anomalous or zero-rate NSI items lacking governance fail closed.
 */
export function calculateBoqItemAmount(item: BoqItemCalcInput): BoqItemAmountResult {
  const eligibility = validateBoqCertificationEligibility(item, {
    respectExplicitZeroLock: false,
  });

  if (!eligibility.eligible) {
    return {
      amount: 0,
      isApprovedForCertification: false,
      isRateLocked: true,
      statusNote: eligibility.reasons[0] ?? 'Rate is locked pending verification or approval.',
    };
  }

  return {
    amount: eligibility.amount,
    isApprovedForCertification: true,
    isRateLocked: false,
    statusNote: item.isNSI ? 'Approved Rate Analysis' : 'Verified Official MRS Rate',
  };
}

/**
 * Evaluates a collection of BOQ items into distinct Raw, Certified/Approved, Locked/Unverified,
 * and Quarantined forensic totals. Links actual RateAnalysisRecord and MRSRateRecord collections
 * when supplied so disconnected or invalid approval claims never count toward certified valuation.
 */
export function summarizeBoqValuation(
  items: BoqItemCalcInput[],
  options: BoqValuationContextOptions = {}
): BoqPortfolioValuationSummary {
  const raMap = options.rateAnalyses
    ? new Map(options.rateAnalyses.map((r) => [r.id, r]))
    : null;
  const mrsMap = options.mrsRates
    ? new Map(options.mrsRates.map((m) => [m.id, m]))
    : null;

  let rawBoqAmount = 0;
  let certifiedBoqAmount = 0;
  let lockedBoqAmount = 0;
  let certifiedItemsCount = 0;
  let lockedItemsCount = 0;
  let quarantinedItemsCount = 0;
  let quarantinedSignedRawDelta = 0;
  const quarantinedItems: BoqQuarantinedItemSummary[] = [];
  const byItemId: Record<string, BoqItemValuationDetail> = {};

  items.forEach((item, index) => {
    const key = item.id ?? `${item.itemNo}-${index}`;
    const qtyParsed = parseStrictFiniteNumber(item.quantity, {
      field: 'quantity',
      allowNegative: false,
      allowZero: true,
      negativeCode: 'NEGATIVE_QUANTITY',
    });
    const rateParsed = parseStrictFiniteNumber(item.rate, {
      field: 'rate',
      allowNegative: false,
      allowZero: true,
      negativeCode: 'NEGATIVE_RATE',
    });

    const isQuarantined = Boolean(item.financialAnomaly) || !qtyParsed.ok || !rateParsed.ok;
    const rawAmount =
      !isQuarantined && qtyParsed.ok && rateParsed.ok
        ? roundQuantity(qtyParsed.value * rateParsed.value, 2)
        : 0;

    if (isQuarantined) {
      quarantinedItemsCount += 1;
      const reason = item.financialAnomaly
        ? `Quarantined ${item.financialAnomaly.code} on ${item.financialAnomaly.field}: raw=${item.financialAnomaly.rawValueDescription}`
        : !qtyParsed.ok
        ? qtyParsed.reason
        : !rateParsed.ok
        ? rateParsed.reason
        : 'Quarantined financial record';
      quarantinedItems.push({
        id: key,
        itemNo: item.itemNo,
        reason,
        rawQuantity: item.quantity,
        rawRate: item.rate,
      });
      if (
        typeof item.quantity === 'number' &&
        Number.isFinite(item.quantity) &&
        typeof item.rate === 'number' &&
        Number.isFinite(item.rate)
      ) {
        quarantinedSignedRawDelta = roundQuantity(
          quarantinedSignedRawDelta + roundQuantity(item.quantity * item.rate, 2),
          2
        );
      }
    }

    const ra =
      raMap && item.rateAnalysisId ? raMap.get(item.rateAnalysisId) ?? null : null;
    const mrs =
      mrsMap && item.mrsRateId ? mrsMap.get(item.mrsRateId) ?? null : null;

    const eligibility = validateBoqCertificationEligibility(item, {
      rateAnalysisRecord: ra,
      mrsRecord: mrs,
      requireLinkedRateAnalysis:
        options.requireLinkedRateAnalysis ?? (item.isNSI && raMap !== null),
      requireLinkedMrs:
        options.requireLinkedMrs ?? (!item.isNSI && mrsMap !== null),
      requireApprovalEvidence:
        options.requireApprovalEvidence ?? (raMap !== null || mrsMap !== null),
      respectExplicitZeroLock: true,
    });

    const certifiedAmount = eligibility.eligible
      ? typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount >= 0
        ? roundQuantity(Math.min(item.amount, eligibility.amount), 2)
        : eligibility.amount
      : 0;
    const isActuallyEligible = !isQuarantined && eligibility.eligible && (rawAmount === 0 || certifiedAmount > 0);
    const finalCertified = isActuallyEligible ? certifiedAmount : 0;
    const lockedAmount = roundQuantity(Math.max(0, rawAmount - finalCertified), 2);

    rawBoqAmount += rawAmount;
    certifiedBoqAmount += finalCertified;
    lockedBoqAmount += lockedAmount;
    if (isActuallyEligible) {
      certifiedItemsCount += 1;
    } else {
      lockedItemsCount += 1;
    }

    const statusLabel = isQuarantined
      ? 'Quarantined Anomaly'
      : isActuallyEligible
      ? 'Approved'
      : item.sourceOfRate && DISALLOWED_RATE_SOURCES.has(item.sourceOfRate)
      ? item.sourceOfRate
      : item.rateApprovalStatus ?? 'Draft';

    byItemId[key] = {
      rawAmount,
      certifiedAmount: finalCertified,
      lockedAmount,
      eligible: isActuallyEligible,
      isRateLocked: !isActuallyEligible,
      statusLabel,
      reasons: eligibility.reasons,
      quarantined: isQuarantined || undefined,
    };
  });

  const roundedRaw = roundQuantity(rawBoqAmount, 2);

  return {
    totalItems: items.length,
    certifiedItemsCount,
    lockedItemsCount,
    rawBoqAmount: roundedRaw,
    validRawBoqAmount: roundedRaw,
    certifiedBoqAmount: roundQuantity(certifiedBoqAmount, 2),
    lockedBoqAmount: roundQuantity(lockedBoqAmount, 2),
    quarantinedItemsCount,
    quarantinedSignedRawDelta: roundQuantity(quarantinedSignedRawDelta, 2),
    quarantinedItems,
    byItemId,
  };
}

export interface ChapterSummary {
  chapter: string;
  itemsCount: number;
  approvedAmount: number;
  unapprovedNsiAmount: number;
  totalPotentialAmount: number;
}

export interface BoqGrandSummary {
  totalItems: number;
  approvedItemsCount: number;
  unapprovedNsiCount: number;
  grandTotalApproved: number;
  grandTotalPotential: number;
  chapters: ChapterSummary[];
}

/**
 * Summarizes BOQ items by chapter using the central strict valuation engine.
 * Separates certified/approved amounts from locked/unapproved raw estimates.
 */
export function summarizeBoqByChapter(
  items: BoqItemCalcInput[],
  options: BoqValuationContextOptions = {}
): BoqGrandSummary {
  const valuation = summarizeBoqValuation(items, options);
  const chapterMap = new Map<string, Array<{ item: BoqItemCalcInput; detail: BoqItemValuationDetail }>>();

  items.forEach((item, index) => {
    const ch = (item.chapter || 'Chapter 00 — General').trim();
    const key = item.id ?? `${item.itemNo}-${index}`;
    const detail = valuation.byItemId[key];
    const list = chapterMap.get(ch) ?? [];
    list.push({ item, detail });
    chapterMap.set(ch, list);
  });

  const chapters: ChapterSummary[] = [];

  for (const [ch, chEntries] of chapterMap.entries()) {
    let chApproved = 0;
    let chUnapprovedPotential = 0;

    for (const { detail } of chEntries) {
      if (detail.eligible) {
        chApproved += detail.certifiedAmount;
      } else {
        chUnapprovedPotential += detail.rawAmount;
      }
    }

    chapters.push({
      chapter: ch,
      itemsCount: chEntries.length,
      approvedAmount: roundQuantity(chApproved, 2),
      unapprovedNsiAmount: roundQuantity(chUnapprovedPotential, 2),
      totalPotentialAmount: roundQuantity(chApproved + chUnapprovedPotential, 2),
    });
  }

  // Sort chapters numerically / alphabetically
  chapters.sort((a, b) => a.chapter.localeCompare(b.chapter, undefined, { numeric: true }));

  return {
    totalItems: valuation.totalItems,
    approvedItemsCount: valuation.certifiedItemsCount,
    unapprovedNsiCount: valuation.lockedItemsCount,
    grandTotalApproved: valuation.certifiedBoqAmount,
    grandTotalPotential: valuation.rawBoqAmount,
    chapters,
  };
}

export interface MeasurementEntryInput {
  id?: string;
  itemRef: string;
  location: string;
  description: string;
  count: number;
  lengthM: number;
  widthM: number;
  heightDepthM: number;
  multiplier: number;
  isDeduction: boolean;
  unit?: string;
  remarks?: string;
}

export interface MeasurementSheetEvaluation {
  ok: boolean;
  errors: string[];
  grossQuantity: number;
  deductionQuantity: number;
  netQuantity: number;
  entriesEvaluated: number;
}

/**
 * Calculates net quantity from measurement sheet entries.
 * Evaluates: Qty = Count × Length × Width × Height × Multiplier
 * Deductions subtract from net quantity.
 */
export function evaluateMeasurementEntries(entries: MeasurementEntryInput[]): MeasurementSheetEvaluation {
  const errors: string[] = [];
  let gross = 0;
  let deductions = 0;

  entries.forEach((entry, idx) => {
    const c = Number(entry.count);
    const l = Number(entry.lengthM);
    const w = Number(entry.widthM);
    const h = Number(entry.heightDepthM);
    const m = Number(entry.multiplier) || 1;

    if (!Number.isFinite(c) || c <= 0) {
      errors.push(`Row ${idx + 1}: Count must be a positive number (got ${entry.count}).`);
      return;
    }
    if (!Number.isFinite(l) || l < 0) {
      errors.push(`Row ${idx + 1}: Length must be non-negative.`);
      return;
    }
    if (!Number.isFinite(w) || w < 0) {
      errors.push(`Row ${idx + 1}: Width must be non-negative.`);
      return;
    }
    if (!Number.isFinite(h) || h < 0) {
      errors.push(`Row ${idx + 1}: Height/Depth must be non-negative.`);
      return;
    }

    // Single or multi-dimensional volume / area / linear evaluation
    // If w and h are 1 (e.g. linear), quantity reflects length.
    // Standard rule: Product of specified dimensions
    const product = c * l * w * h * m;

    if (entry.isDeduction) {
      deductions += product;
    } else {
      gross += product;
    }
  });

  const net = Math.max(0, gross - deductions);

  return {
    ok: errors.length === 0,
    errors,
    grossQuantity: roundQuantity(gross, 3),
    deductionQuantity: roundQuantity(deductions, 3),
    netQuantity: roundQuantity(net, 3),
    entriesEvaluated: entries.length,
  };
}

export interface BoqRevisionChange {
  itemNo: string;
  field: string;
  oldValue: string | number;
  newValue: string | number;
  costDelta: number;
}

export interface BoqRevisionComparisonResult {
  addedItems: string[];
  removedItems: string[];
  modifiedItems: BoqRevisionChange[];
  oldGrandTotal: number;
  newGrandTotal: number;
  netCostVariance: number;
}

/**
 * Compares two BOQ revisions using the central strict valuation engine.
 */
export function compareBoqRevisionSnapshots(
  oldItems: BoqItemCalcInput[],
  newItems: BoqItemCalcInput[],
  options: BoqValuationContextOptions = {}
): BoqRevisionComparisonResult {
  const oldValuation = summarizeBoqValuation(oldItems, options);
  const newValuation = summarizeBoqValuation(newItems, options);

  const oldMap = new Map<string, { item: BoqItemCalcInput; detail: BoqItemValuationDetail }>();
  const newMap = new Map<string, { item: BoqItemCalcInput; detail: BoqItemValuationDetail }>();

  oldItems.forEach((item, index) => {
    const key = item.id ?? `${item.itemNo}-${index}`;
    oldMap.set(item.itemNo, { item, detail: oldValuation.byItemId[key] });
  });
  newItems.forEach((item, index) => {
    const key = item.id ?? `${item.itemNo}-${index}`;
    newMap.set(item.itemNo, { item, detail: newValuation.byItemId[key] });
  });

  const addedItems: string[] = [];
  const removedItems: string[] = [];
  const modifiedItems: BoqRevisionChange[] = [];

  for (const item of oldItems) {
    if (!newMap.has(item.itemNo)) {
      removedItems.push(item.itemNo);
    }
  }

  newItems.forEach((item, index) => {
    const key = item.id ?? `${item.itemNo}-${index}`;
    const newDetail = newValuation.byItemId[key];
    const oldEntry = oldMap.get(item.itemNo);
    if (!oldEntry) {
      addedItems.push(item.itemNo);
    } else {
      const { item: oldItem, detail: oldDetail } = oldEntry;
      const costDelta = roundQuantity(newDetail.certifiedAmount - oldDetail.certifiedAmount, 2);
      // Compare quantities
      if (item.quantity !== oldItem.quantity) {
        modifiedItems.push({
          itemNo: item.itemNo,
          field: 'quantity',
          oldValue: oldItem.quantity,
          newValue: item.quantity,
          costDelta,
        });
      }
      // Compare rates
      if (item.rate !== oldItem.rate) {
        modifiedItems.push({
          itemNo: item.itemNo,
          field: 'rate',
          oldValue: oldItem.rate,
          newValue: item.rate,
          costDelta,
        });
      }
    }
  });

  return {
    addedItems,
    removedItems,
    modifiedItems,
    oldGrandTotal: oldValuation.certifiedBoqAmount,
    newGrandTotal: newValuation.certifiedBoqAmount,
    netCostVariance: roundQuantity(
      newValuation.certifiedBoqAmount - oldValuation.certifiedBoqAmount,
      2
    ),
  };
}

export interface RateBasisConversionResult {
  originalRate: number;
  originalBasis: string;
  targetBasis: string;
  normalizedRate: number;
  conversionFactor: number;
  explanation: string;
}

/**
 * Converts and normalizes MRS rates between bases (e.g. Per 100 CFT to Per CFT, or Per 100 m3 to Per m3).
 * Incompatible unit bases throw an explicit engineering error.
 */
export function normalizeRateBasis(
  rate: number,
  fromBasis: string,
  toBasis: string
): RateBasisConversionResult {
  const cleanFrom = fromBasis.trim().toLowerCase();
  const cleanTo = toBasis.trim().toLowerCase();

  let factor = 1.0;
  let explanation = 'Direct unit rate (1:1 basis).';

  if ((cleanFrom.includes('100 cft') || cleanFrom.includes('%cft')) && cleanTo.includes('cft')) {
    factor = 0.01;
    explanation = 'Converted from Per 100 CFT to Per CFT (multiplied by 0.01).';
  } else if (cleanFrom.includes('cft') && (cleanTo.includes('100 cft') || cleanTo.includes('%cft'))) {
    factor = 100.0;
    explanation = 'Converted from Per CFT to Per 100 CFT (multiplied by 100.0).';
  } else if ((cleanFrom.includes('100 m³') || cleanFrom.includes('100 m3') || cleanFrom.includes('%m³')) && (cleanTo.includes('m³') || cleanTo.includes('m3'))) {
    factor = 0.01;
    explanation = 'Converted from Per 100 m³ to Per m³ (multiplied by 0.01).';
  } else if ((cleanFrom.includes('m³') || cleanFrom.includes('m3')) && (cleanTo.includes('100 m³') || cleanTo.includes('100 m3'))) {
    factor = 100.0;
    explanation = 'Converted from Per m³ to Per 100 m³ (multiplied by 100.0).';
  } else if (cleanFrom !== cleanTo) {
    throw new Error(`Incompatible rate basis conversion: Cannot convert '${fromBasis}' to '${toBasis}'. Check rate unit basis.`);
  }

  const normalized = roundQuantity(rate * factor, 2);
  return {
    originalRate: rate,
    originalBasis: fromBasis,
    targetBasis: toBasis,
    normalizedRate: normalized,
    conversionFactor: factor,
    explanation,
  };
}

