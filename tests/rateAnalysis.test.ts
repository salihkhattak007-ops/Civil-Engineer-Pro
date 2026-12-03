import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { roundQuantity } from '../src/engineering/measurementUnits';
import { evaluateRateAnalysis, checkRateAnalysisEditWorkflow } from '../src/engineering/rateAnalysis';
import type { RateAnalysisRecord, RateAnalysisResourceEntry, RateAnalysisComponent } from '../src/types/domain';

describe('Phase 5D — Rate Analysis & NSI Management Engine', () => {
  it('1. Deterministic Resource Breakdown & Rate Calculation', () => {
    const resources: RateAnalysisResourceEntry[] = [
      {
        id: 'res-1',
        category: 'material',
        description: 'Portland Cement (OPC)',
        unit: 'Bag',
        quantity: 10,
        unitRate: 1550,
        totalAmount: 0,
      },
      {
        id: 'res-2',
        category: 'labour',
        description: 'Mason (Skilled)',
        unit: 'Day',
        quantity: 2,
        unitRate: 2500,
        totalAmount: 0,
      },
      {
        id: 'res-3',
        category: 'equipment',
        description: 'Concrete Mixer 10/7 CFT',
        unit: 'Day',
        quantity: 1,
        unitRate: 4000,
        totalAmount: 0,
      },
    ];

    const components: RateAnalysisComponent[] = [
      {
        id: 'comp-1',
        name: 'Contractor Overhead & Profit',
        type: 'percentage',
        operation: 'addition',
        value: 15, // 15%
        basis: 'direct_cost',
        calculatedAmount: 0,
      },
      {
        id: 'comp-2',
        name: 'Provincial Sales Tax (PST)',
        type: 'percentage',
        operation: 'addition',
        value: 5, // 5%
        basis: 'direct_cost',
        calculatedAmount: 0,
      },
    ];

    const evalRes = evaluateRateAnalysis(resources, components, 'Approved');

    // Material = 10 * 1550 = 15,500
    // Labour = 2 * 2500 = 5,000
    // Equipment = 1 * 4000 = 4,000
    // Direct Cost = 24,500
    // Overhead & Profit (15% of 24,500) = 3,675
    // PST (5% of 24,500) = 1,225
    // Additions Total = 4,900
    // Final Analyzed Rate = 24,500 + 4,900 = 29,400

    assert.equal(evalRes.directCost, 24500);
    assert.equal(evalRes.materialCostTotal, 15500);
    assert.equal(evalRes.labourCostTotal, 5000);
    assert.equal(evalRes.equipmentCostTotal, 4000);
    assert.equal(evalRes.additionsTotal, 4900);
    assert.equal(evalRes.finalAnalyzedRate, 29400);
    assert.equal(evalRes.isEligibleForCertification, true);

    // Caller inputs must NOT be mutated
    assert.equal(resources[0].totalAmount, 0);
    assert.equal(components[0].calculatedAmount, 0);
    assert.equal(evalRes.resourcesEvaluated[0].totalAmount, 15500);
    assert.equal(evalRes.componentsEvaluated[0].calculatedAmount, 3675);
  });

  it('2. NSI Lifecycle Safety & Certification Gates', () => {
    const resources: RateAnalysisResourceEntry[] = [
      {
        id: 'res-1',
        category: 'material',
        description: 'Specialist Polymer Membrane',
        unit: 'm²',
        quantity: 1,
        unitRate: 8500,
        totalAmount: 8500,
      },
    ];

    // Draft / unapproved rate analysis
    const draftEval = evaluateRateAnalysis(resources, [], 'Submitted for Review');
    assert.equal(draftEval.isEligibleForCertification, false);
    assert.match(draftEval.statusNote, /pending approval/i);

    // Rejected rate analysis
    const rejectedEval = evaluateRateAnalysis(resources, [], 'Rejected');
    assert.equal(rejectedEval.isEligibleForCertification, false);
    assert.match(rejectedEval.statusNote, /rejected/i);

    // Superseded rate analysis
    const supersededEval = evaluateRateAnalysis(resources, [], 'Superseded');
    assert.equal(supersededEval.isEligibleForCertification, false);
    assert.match(supersededEval.statusNote, /superseded/i);

    // Approved rate analysis
    const approvedEval = evaluateRateAnalysis(resources, [], 'Approved');
    assert.equal(approvedEval.isEligibleForCertification, true);
    assert.match(approvedEval.statusNote, /approved/i);
  });

  it('3. Rate Analysis Edit Versioning Workflow', () => {
    const existingRecord: RateAnalysisRecord = {
      id: 'ra-1',
      projectId: 'proj-1',
      itemNo: 'NSI-01',
      chapter: 'Chapter 20 — Special Items',
      description: 'Special waterproofing membrane',
      unit: 'm²',
      lifecycleStatus: 'Approved',
      versionNo: 1,
      resources: [],
      components: [],
      directCost: 10000,
      additionsTotal: 1000,
      deductionsTotal: 0,
      finalAnalyzedRate: 11000,
      sourceJustification: 'Approved per consultant review.',
      auditTrail: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 1,
      syncState: 'pending',
    };

    // Editing rate or components on an approved item triggers version increment and draft reset
    const workflow = checkRateAnalysisEditWorkflow(existingRecord, {
      finalAnalyzedRate: 12500,
    });
    assert.equal(workflow.requiresNewVersion, true);
    assert.equal(workflow.resetStatusToDraft, true);

    const compWorkflow = checkRateAnalysisEditWorkflow(existingRecord, {
      components: [
        {
          id: 'c-1',
          name: 'Overhead',
          type: 'percentage',
          operation: 'addition',
          value: 12,
          basis: 'direct_cost',
          calculatedAmount: 1200,
        },
      ],
    });
    assert.equal(compWorkflow.requiresNewVersion, true);
    assert.equal(compWorkflow.resetStatusToDraft, true);

    // Editing non-rate metadata does not trigger version increment
    const metaWorkflow = checkRateAnalysisEditWorkflow(existingRecord, {
      description: 'Updated description for waterproofing membrane',
    });

    assert.equal(metaWorkflow.requiresNewVersion, false);
    assert.equal(metaWorkflow.resetStatusToDraft, false);
  });

  it('4. Sequential Subtotal, Explicit Deductions, Strict Numeric Validation, and Unit Conversion', () => {
    assert.equal(roundQuantity(1.005, 2), 1.01);

    // Sequential subtotal + explicit deduction
    const resources: RateAnalysisResourceEntry[] = [
      {
        id: 'r-base',
        category: 'material',
        description: 'Base Aggregate',
        unit: 'm³',
        quantity: 10,
        unitRate: 1000,
        totalAmount: 0,
      },
    ];
    const seqComponents: RateAnalysisComponent[] = [
      {
        id: 'c-1',
        name: 'Site Overhead',
        type: 'percentage',
        operation: 'addition',
        value: 10,
        basis: 'direct_cost',
        calculatedAmount: 0,
      },
      {
        id: 'c-2',
        name: 'WHT / Levy on Running Subtotal',
        type: 'percentage',
        operation: 'addition',
        value: 5,
        basis: 'subtotal',
        calculatedAmount: 0,
      },
    ];
    const seqResult = evaluateRateAnalysis(resources, seqComponents, 'Draft');
    // Direct Cost = 10,000; 10% addition = 1,000 -> Subtotal = 11,000; 5% of 11,000 = 550 -> Final = 11,550
    assert.equal(seqResult.directCost, 10000);
    assert.equal(seqResult.additionsTotal, 1550);
    assert.equal(seqResult.finalAnalyzedRate, 11550);

    // Deduction reduces final analyzed rate cleanly
    const withDeduction = evaluateRateAnalysis(
      resources,
      [
        ...seqComponents,
        {
          id: 'c-3',
          name: 'Employer Salvage Credit',
          type: 'fixed',
          operation: 'deduction',
          value: 550,
          basis: 'subtotal',
          calculatedAmount: 0,
        },
      ],
      'Draft'
    );
    assert.equal(withDeduction.deductionsTotal, 550);
    assert.equal(withDeduction.finalAnalyzedRate, 11000);

    // Strict rejection of NaN, Infinity, negative, and missing values (0 remains valid)
    const zeroQty = evaluateRateAnalysis(
      [{ id: 'r-0', category: 'other', description: 'Zero Allowance', unit: 'Item', quantity: 0, unitRate: 500, totalAmount: 0 }],
      [],
      'Draft'
    );
    assert.equal(zeroQty.finalAnalyzedRate, 0);

    assert.throws(
      () =>
        evaluateRateAnalysis(
          [{ id: 'r-nan', category: 'material', description: 'Bad', unit: 'm', quantity: Number.NaN, unitRate: 100, totalAmount: 0 }],
          [],
          'Draft'
        ),
      /finite number/i
    );
    assert.throws(
      () =>
        evaluateRateAnalysis(
          [{ id: 'r-neg', category: 'material', description: 'Neg', unit: 'm', quantity: 1, unitRate: -50, totalAmount: 0 }],
          [],
          'Draft'
        ),
      /cannot be negative/i
    );
    assert.throws(
      () =>
        evaluateRateAnalysis(
          [{ id: 'r-inf', category: 'material', description: 'Inf', unit: 'm', quantity: Number.POSITIVE_INFINITY, unitRate: 10, totalAmount: 0 }],
          [],
          'Draft'
        ),
      /finite number/i
    );

    // Unit conversion with provenance and idempotence (no double conversion)
    const converted = evaluateRateAnalysis(
      [
        {
          id: 'r-conv',
          category: 'material',
          description: 'Length Bar',
          unit: 'ft',
          targetUnit: 'm',
          quantity: 100,
          unitRate: 100,
          totalAmount: 0,
        },
      ],
      [],
      'Draft'
    );
    assert.equal(converted.resourcesEvaluated[0].unit, 'm');
    assert.equal(converted.resourcesEvaluated[0].quantity, 30.48);
    assert.equal(converted.resourcesEvaluated[0].originalQuantity, 100);
    assert.equal(converted.resourcesEvaluated[0].originalUnit, 'ft');
    assert.equal(converted.directCost, 3048);

    // Re-evaluating already converted resources must not double-convert
    const reEvaluated = evaluateRateAnalysis(converted.resourcesEvaluated, [], 'Draft');
    assert.equal(reEvaluated.resourcesEvaluated[0].quantity, 30.48);
    assert.equal(reEvaluated.directCost, 3048);
  });
});

