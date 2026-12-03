/**
 * CIVIL ENGINEER PRO — Rate Analysis & NSI Management Calculation Engine
 *
 * Deterministic engineering calculations for:
 * - Resource cost breakdown (Material, Labour, Equipment, Carriage, Lead & Lift, Other)
 * - Configurable additions & deductions (Overhead, Profit, Tax, Water charges, Wastage)
 * - Final analyzed rate calculation with strict NSI lifecycle safety gates
 * - Versioning and re-approval triggers on rate edit
 */

import {
  roundQuantity,
  convertEngineeringQuantity,
  normalizeUnitSymbol,
} from './measurementUnits';
import type {
  RateAnalysisRecord,
  RateAnalysisResourceEntry,
  RateAnalysisComponent,
  NSILifecycleStatus,
} from '../types/domain';

export interface RateAnalysisCalculationResult {
  directCost: number;
  materialCostTotal: number;
  labourCostTotal: number;
  equipmentCostTotal: number;
  carriageCostTotal: number;
  leadLiftCostTotal: number;
  otherCostTotal: number;
  additionsTotal: number;
  deductionsTotal: number;
  finalAnalyzedRate: number;
  resourcesEvaluated: RateAnalysisResourceEntry[];
  componentsEvaluated: RateAnalysisComponent[];
  isEligibleForCertification: boolean;
  statusNote: string;
}

const VALID_COMPONENT_TYPES = new Set(['percentage', 'fixed']);
const VALID_COMPONENT_OPERATIONS = new Set(['addition', 'deduction']);
const VALID_COMPONENT_BASES = new Set(['direct_cost', 'material_cost', 'labour_cost', 'subtotal']);

function parseStrictNonNegativeNumber(raw: unknown, fieldLabel: string): number {
  if (raw === undefined || raw === null || raw === '') {
    throw new Error(`Invalid rate analysis input: ${fieldLabel} is required.`);
  }
  if (typeof raw === 'boolean' || typeof raw === 'object') {
    throw new Error(`Invalid rate analysis input: ${fieldLabel} must be a valid number.`);
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    throw new Error(`Invalid rate analysis input: ${fieldLabel} cannot be empty.`);
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid rate analysis input: ${fieldLabel} must be a finite number (got '${String(raw)}').`);
  }
  if (num < 0) {
    throw new Error(`Invalid rate analysis input: ${fieldLabel} cannot be negative (got ${num}).`);
  }
  return num;
}

/**
 * Evaluates rate analysis resource costs, additions/deductions, and final analyzed rate deterministically.
 * Strictly validates all inputs, performs dimensional unit conversions when requested, and never mutates caller inputs.
 */
export function evaluateRateAnalysis(
  resources: RateAnalysisResourceEntry[],
  components: RateAnalysisComponent[],
  lifecycleStatus: NSILifecycleStatus
): RateAnalysisCalculationResult {
  if (!Array.isArray(resources)) {
    throw new Error('Invalid rate analysis input: resources must be an array.');
  }
  if (!Array.isArray(components)) {
    throw new Error('Invalid rate analysis input: components must be an array.');
  }

  let materialCostTotal = 0;
  let labourCostTotal = 0;
  let equipmentCostTotal = 0;
  let carriageCostTotal = 0;
  let leadLiftCostTotal = 0;
  let otherCostTotal = 0;

  const resourcesEvaluated: RateAnalysisResourceEntry[] = [];

  for (let idx = 0; idx < resources.length; idx++) {
    const res = resources[idx];
    const label = res.description?.trim() || `Resource #${idx + 1}`;
    const rawQty = parseStrictNonNegativeNumber(res.quantity, `resource '${label}' quantity`);
    const rate = parseStrictNonNegativeNumber(res.unitRate, `resource '${label}' unit rate`);
    const unitRaw = (res.unit ?? '').trim();
    if (!unitRaw) {
      throw new Error(`Invalid rate analysis input: resource '${label}' unit is required.`);
    }

    let effectiveQty = rawQty;
    let effectiveUnit = unitRaw;
    let originalQuantity = res.originalQuantity;
    let originalUnit = res.originalUnit;
    let conversionFactor = res.conversionFactor;

    if (res.targetUnit && res.targetUnit.trim().length > 0) {
      const normCurrent = normalizeUnitSymbol(unitRaw);
      const normTarget = normalizeUnitSymbol(res.targetUnit);
      if (normCurrent !== normTarget) {
        const conv = convertEngineeringQuantity(rawQty, unitRaw, res.targetUnit);
        originalQuantity = rawQty;
        originalUnit = conv.fromUnit;
        effectiveQty = conv.convertedValue;
        effectiveUnit = conv.toUnit;
        conversionFactor = conv.conversionFactor;
      } else {
        // Already normalized to targetUnit; do not double-convert.
        effectiveUnit = normTarget;
        if (conversionFactor === undefined) {
          conversionFactor = 1;
        }
      }
    }

    const computedAmt = roundQuantity(effectiveQty * rate, 2);

    resourcesEvaluated.push({
      ...res,
      unit: effectiveUnit,
      quantity: effectiveQty,
      unitRate: rate,
      originalQuantity,
      originalUnit,
      conversionFactor,
      totalAmount: computedAmt,
    });

    switch (res.category) {
      case 'material':
        materialCostTotal += computedAmt;
        break;
      case 'labour':
        labourCostTotal += computedAmt;
        break;
      case 'equipment':
        equipmentCostTotal += computedAmt;
        break;
      case 'carriage':
        carriageCostTotal += computedAmt;
        break;
      case 'lead_lift':
        leadLiftCostTotal += computedAmt;
        break;
      case 'other':
        otherCostTotal += computedAmt;
        break;
      default:
        throw new Error(`Invalid resource category '${String(res.category)}' for '${label}'.`);
    }
  }

  materialCostTotal = roundQuantity(materialCostTotal, 2);
  labourCostTotal = roundQuantity(labourCostTotal, 2);
  equipmentCostTotal = roundQuantity(equipmentCostTotal, 2);
  carriageCostTotal = roundQuantity(carriageCostTotal, 2);
  leadLiftCostTotal = roundQuantity(leadLiftCostTotal, 2);
  otherCostTotal = roundQuantity(otherCostTotal, 2);

  const directCost = roundQuantity(
    materialCostTotal +
      labourCostTotal +
      equipmentCostTotal +
      carriageCostTotal +
      leadLiftCostTotal +
      otherCostTotal,
    2
  );

  let additionsTotal = 0;
  let deductionsTotal = 0;

  const evaluatedComponents: RateAnalysisComponent[] = [];

  for (let idx = 0; idx < components.length; idx++) {
    const comp = components[idx];
    const label = comp.name?.trim() || `Component #${idx + 1}`;
    if (!VALID_COMPONENT_TYPES.has(comp.type)) {
      throw new Error(`Invalid component type '${String(comp.type)}' for '${label}'.`);
    }
    if (!VALID_COMPONENT_BASES.has(comp.basis)) {
      throw new Error(`Invalid component basis '${String(comp.basis)}' for '${label}'.`);
    }
    const operation: 'addition' | 'deduction' = comp.operation ?? 'addition';
    if (!VALID_COMPONENT_OPERATIONS.has(operation)) {
      throw new Error(`Invalid component operation '${String(comp.operation)}' for '${label}'.`);
    }

    const val = parseStrictNonNegativeNumber(comp.value, `component '${label}' value`);

    let basisAmount = directCost;
    if (comp.basis === 'material_cost') {
      basisAmount = materialCostTotal;
    } else if (comp.basis === 'labour_cost') {
      basisAmount = labourCostTotal;
    } else if (comp.basis === 'subtotal') {
      basisAmount = roundQuantity(directCost + additionsTotal - deductionsTotal, 2);
    }

    const calculatedAmount =
      comp.type === 'percentage'
        ? roundQuantity((basisAmount * val) / 100, 2)
        : roundQuantity(val, 2);

    evaluatedComponents.push({
      ...comp,
      operation,
      value: val,
      calculatedAmount,
    });

    if (operation === 'deduction') {
      deductionsTotal = roundQuantity(deductionsTotal + calculatedAmount, 2);
    } else {
      additionsTotal = roundQuantity(additionsTotal + calculatedAmount, 2);
    }
  }

  additionsTotal = roundQuantity(additionsTotal, 2);
  deductionsTotal = roundQuantity(deductionsTotal, 2);

  const finalAnalyzedRate = roundQuantity(directCost + additionsTotal - deductionsTotal, 2);
  if (finalAnalyzedRate < 0) {
    throw new Error(
      `Invalid rate analysis result: deductions (${deductionsTotal}) exceed direct cost plus additions (${directCost + additionsTotal}), yielding negative rate ${finalAnalyzedRate}.`
    );
  }

  const isApproved = lifecycleStatus === 'Approved';
  let statusNote = 'Rate analysis pending approval.';
  if (isApproved) {
    statusNote = 'Approved Rate Analysis: Certified for BOQ and IPC integration.';
  } else if (lifecycleStatus === 'Rejected') {
    statusNote = 'Rate Analysis Rejected: Excluded from BOQ and certified totals.';
  } else if (lifecycleStatus === 'Superseded') {
    statusNote = 'Rate Analysis Superseded: Inactive version.';
  }

  return {
    directCost,
    materialCostTotal,
    labourCostTotal,
    equipmentCostTotal,
    carriageCostTotal,
    leadLiftCostTotal,
    otherCostTotal,
    additionsTotal,
    deductionsTotal,
    finalAnalyzedRate,
    resourcesEvaluated,
    componentsEvaluated: evaluatedComponents,
    isEligibleForCertification: isApproved,
    statusNote,
  };
}

/**
 * Validates whether modifying an approved/superseded rate analysis requires a new immutable revision and re-approval.
 */
export function checkRateAnalysisEditWorkflow(
  existingRecord: RateAnalysisRecord,
  updatedFields: Partial<RateAnalysisRecord>
): { requiresNewVersion: boolean; resetStatusToDraft: boolean; notes: string } {
  if (existingRecord.lifecycleStatus !== 'Approved' && existingRecord.lifecycleStatus !== 'Superseded') {
    return {
      requiresNewVersion: false,
      resetStatusToDraft: false,
      notes: 'Editing unapproved rate analysis does not require a revision increment.',
    };
  }

  const rateChanged =
    updatedFields.finalAnalyzedRate !== undefined &&
    updatedFields.finalAnalyzedRate !== existingRecord.finalAnalyzedRate;
  const resourcesChanged = updatedFields.resources !== undefined;
  const componentsChanged = updatedFields.components !== undefined;

  if (rateChanged || resourcesChanged || componentsChanged) {
    return {
      requiresNewVersion: true,
      resetStatusToDraft: true,
      notes:
        'Editing an approved rate analysis modifies financial rate terms. Creating a new Draft revision while preserving the prior approved revision immutably.',
    };
  }

  return {
    requiresNewVersion: false,
    resetStatusToDraft: false,
    notes: 'Minor metadata updates on approved rate analysis do not alter rate terms.',
  };
}
