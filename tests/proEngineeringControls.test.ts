import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  BOQItemRecord,
  ContractRecord,
  ProjectRecord,
  QaqcRecord,
  TaskRecord,
} from '../src/types/domain';
import {
  buildEngineeringRiskRegister,
  buildPortfolioEvmCsv,
  computeConcreteRebarTakeoff,
  computeEvmForecast,
} from '../src/services/proEngineeringControls';

function makeProject(
  overrides: Partial<ProjectRecord> & { id: string; code: string; name: string }
): ProjectRecord {
  return {
    id: overrides.id,
    code: overrides.code,
    name: overrides.name,
    clientName: overrides.clientName ?? 'Highway Authority',
    consultantName: overrides.consultantName ?? 'Civil Consultants',
    contractorName: overrides.contractorName ?? 'Heavy Civil Works',
    location: overrides.location ?? 'Peshawar',
    status: overrides.status ?? 'Active',
    startDate: overrides.startDate ?? '2026-01-15',
    completionDate: overrides.completionDate ?? '2027-06-30',
    budget: overrides.budget ?? 100_000_000,
    contractAmount: overrides.contractAmount ?? 110_000_000,
    currency: overrides.currency ?? 'PKR',
    progress: overrides.progress ?? 50,
    designCode: overrides.designCode ?? 'ACI 318',
    unitSystem: overrides.unitSystem ?? 'SI',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-06-01T00:00:00Z',
    version: 1,
    syncState: 'synced',
  };
}

function makeTask(
  overrides: Partial<TaskRecord> & { id: string; projectId: string; title: string }
): TaskRecord {
  return {
    id: overrides.id,
    projectId: overrides.projectId,
    title: overrides.title,
    discipline: overrides.discipline ?? 'Structural Engineering',
    assignee: overrides.assignee ?? 'Bridge Team',
    status: overrides.status ?? 'In Progress',
    priority: overrides.priority ?? 'High',
    startOffsetDays: 0,
    durationDays: 10,
    dueDate: '2026-11-30',
    progress: overrides.progress ?? 50,
    plannedValue: overrides.plannedValue ?? 40_000_000,
    actualCost: overrides.actualCost ?? 25_000_000,
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-06-01T00:00:00Z',
    version: 1,
    syncState: 'synced',
  };
}

test('computeEvmForecast calculates CPI/Composite/Atypical EAC, escalation impact, and pending VO exposure', () => {
  const projects = [makeProject({ id: 'p1', code: 'PRJ-01', name: 'Flyover', budget: 100_000_000 })];
  // PV 40M, progress 50% -> EV 20M, AC 25M -> CPI = 0.80, SPI = 0.50
  const tasks = [
    makeTask({
      id: 't1',
      projectId: 'p1',
      title: 'Pier Caps',
      plannedValue: 40_000_000,
      actualCost: 25_000_000,
      progress: 50,
    }),
  ];
  const contracts: ContractRecord[] = [
    {
      id: 'vo-1',
      projectId: 'p1',
      refNo: 'VO-01',
      kind: 'VO',
      title: 'Deepened Piles',
      counterparty: 'Contractor',
      amount: 10_000_000,
      status: 'Pending Approval',
      dueDate: '2026-12-01',
      notes: '',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
      version: 1,
      syncState: 'synced',
    },
  ];

  // Typical CPI EAC = 100M / 0.80 = 125M
  const cpiForecast = computeEvmForecast({
    scope: 'all_projects',
    activeProjectId: 'p1',
    projects,
    tasks,
    contractRecords: contracts,
    method: 'cpi',
    materialEscalationPct: 0,
    contingencyReservePct: 0,
    includePendingVos: false,
  });
  assert.equal(cpiForecast.cpi, 0.8);
  assert.equal(cpiForecast.baseEac, 125_000_000);
  assert.equal(cpiForecast.simulatedEac, 125_000_000);
  assert.equal(cpiForecast.vac, -25_000_000);
  assert.equal(cpiForecast.riskLevel, 'Critical');

  // With +10% escalation on ETC (100M * 10% = +10M) + Pending VO (+10M) = 145M
  const stressed = computeEvmForecast({
    scope: 'all_projects',
    activeProjectId: 'p1',
    projects,
    tasks,
    contractRecords: contracts,
    method: 'cpi',
    materialEscalationPct: 10,
    contingencyReservePct: 0,
    includePendingVos: true,
  });
  assert.equal(stressed.escalationImpact, 10_000_000);
  assert.equal(stressed.voImpact, 10_000_000);
  assert.equal(stressed.simulatedEac, 145_000_000);

  // Atypical EAC = AC + (BAC - EV) = 25M + 80M = 105M
  const atypical = computeEvmForecast({
    scope: 'all_projects',
    activeProjectId: 'p1',
    projects,
    tasks,
    contractRecords: contracts,
    method: 'atypical',
    materialEscalationPct: 0,
    contingencyReservePct: 0,
    includePendingVos: false,
  });
  assert.equal(atypical.baseEac, 105_000_000);
});

test('computeConcreteRebarTakeoff computes wet/dry volumes, cement bags, aggregates, rebar tonnage, and validates inputs', () => {
  // 6m x 4m x 0.5m slab, count 1, M25, 1.0% steel, 0% wastage => 12 m³ wet, 18.48 m³ dry
  const slab = computeConcreteRebarTakeoff({
    elementType: 'slab_footing',
    unitSystem: 'SI',
    length: 6,
    width: 4,
    depth: 0.5,
    count: 1,
    grade: 'M25',
    rebarPct: 1.0,
    wastagePct: 0,
  });
  assert.equal(slab.valid, true);
  assert.equal(slab.wetVolumeM3, 12);
  assert.equal(slab.dryVolumeM3, 18.48);
  assert.equal(slab.cementKg, 12 * 440); // 5280 kg
  assert.equal(slab.cementBags50Kg, Math.ceil(5280 / 50)); // 106 bags
  assert.equal(slab.rebarKg, Math.round(12 * 78.5)); // 942 kg

  // Imperial check: 10 ft x 10 ft x 1 ft = 100 ft³ ≈ 2.83 m³
  const imp = computeConcreteRebarTakeoff({
    elementType: 'slab_footing',
    unitSystem: 'Imperial',
    length: 10,
    width: 10,
    depth: 1,
    count: 1,
    grade: 'M20',
    rebarPct: 0.8,
    wastagePct: 0,
  });
  assert.equal(imp.valid, true);
  assert.ok(Math.abs(imp.wetVolumeFt3 - 100) <= 0.2);

  // Invalid dimensions rejected cleanly
  const bad = computeConcreteRebarTakeoff({
    elementType: 'beam',
    unitSystem: 'SI',
    length: 0,
    width: 0.4,
    depth: 0.6,
    count: 1,
    grade: 'M25',
    rebarPct: 1.5,
    wastagePct: 5,
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.error);
});

test('buildEngineeringRiskRegister prioritizes cross-module risks and buildPortfolioEvmCsv escapes commas/quotes', () => {
  const projects = [
    makeProject({ id: 'p1', code: 'KPR-01', name: 'Ring Road, Phase "A"', budget: 100_000_000 }),
  ];
  const boqItems: BOQItemRecord[] = [
    {
      id: 'b1',
      projectId: 'p1',
      itemNo: '1.01',
      chapter: 'Concrete',
      category: 'Concrete',
      description: 'RCC Pier Cap',
      unit: 'm³',
      quantity: 100,
      rate: 30_000,
      amount: 0,
      mrsCode: 'NSI-01',
      isNSI: true,
      sourceOfRate: 'NSI — Rate Required',
      rateApprovalStatus: 'Draft',
      isRateLocked: true,
      eligibleForCertification: false,
      revision: 0,
      sortOrder: 1,
      remarks: '',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      syncState: 'synced',
    },
  ];
  const tasks = [
    makeTask({
      id: 't1',
      projectId: 'p1',
      title: 'Girder Erection',
      priority: 'Critical',
      status: 'Delayed',
      plannedValue: 10_000_000,
      actualCost: 12_000_000,
      progress: 40,
    }),
  ];
  const qaqcRecords: QaqcRecord[] = [
    {
      id: 'q1',
      projectId: 'p1',
      recordNo: 'QA-01',
      recordType: 'CUBE_TEST',
      title: '28-day Cylinder Check',
      location: 'Pier P4 Cap',
      inspector: 'Lab Lead',
      measuredValue: 21.5,
      targetValue: 28,
      unit: 'MPa',
      status: 'Failed',
      notes: 'Low compressive strength',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      syncState: 'synced',
    },
  ];

  const risk = buildEngineeringRiskRegister({
    projects,
    boqItems,
    contractRecords: [],
    tasks,
    qaqcRecords,
    currency: 'PKR',
  });

  assert.ok(risk.criticalCount >= 3);
  assert.equal(risk.items[0].severity, 'Critical');
  assert.ok(risk.items.some((i) => i.targetModule === 'quantity-surveying'));
  assert.ok(risk.items.some((i) => i.targetModule === 'qaqc-hse'));

  const csv = buildPortfolioEvmCsv({ projects, tasks, currency: 'PKR' });
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Approved Budget (BAC)'));
  assert.ok(lines[1].includes('"Ring Road, Phase ""A"""'));
});
