import type {
  BOQItemRecord,
  ContractRecord,
  ModuleId,
  ProjectRecord,
  QaqcRecord,
  TaskRecord,
  UnitSystem,
} from '../types/domain';
import { computeDashboardAnalytics, type AnalyticsScope } from './dashboardAnalytics';

export type EvmForecastMethod = 'cpi' | 'composite' | 'atypical';
export type EvmRiskLevel = 'Nominal' | 'Watch' | 'Critical';

export interface EvmForecastInput {
  scope: AnalyticsScope;
  activeProjectId: string | null;
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  contractRecords: ContractRecord[];
  currency?: string;
  method: EvmForecastMethod;
  materialEscalationPct: number; // -10 to +30
  contingencyReservePct: number; // 0 to +20
  includePendingVos: boolean;
}

export interface EvmForecastResult {
  scope: AnalyticsScope;
  scopeLabel: string;
  currency: string;
  method: EvmForecastMethod;
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  cpi: number;
  spi: number;
  pendingVosCount: number;
  pendingVosAmount: number;
  baseEac: number;
  escalationImpact: number;
  voImpact: number;
  contingencyAmount: number;
  simulatedEac: number;
  etc: number;
  vac: number; // BAC - simulatedEac (negative = projected overrun)
  tcpi: number | null; // (BAC - EV) / (BAC - AC)
  projectedUtilizationPct: number;
  riskLevel: EvmRiskLevel;
}

export type ConcreteGradeId = 'M15' | 'M20' | 'M25' | 'M30' | 'M35';
export type StructuralElementPreset = 'slab_footing' | 'column' | 'beam';

export interface ConcreteGradeSpec {
  id: ConcreteGradeId;
  label: string;
  fcMpa: number;
  ratioLabel: string;
  cementKgPerM3: number;
  sandRatioParts: number;
  aggRatioParts: number;
  cementRatioParts: number;
  waterCementRatio: number;
}

export const CONCRETE_GRADE_SPECS: Record<ConcreteGradeId, ConcreteGradeSpec> = {
  M15: {
    id: 'M15',
    label: 'M15 (15 MPa · Lean / Blinding)',
    fcMpa: 15,
    ratioLabel: '1 : 2 : 4',
    cementKgPerM3: 315,
    cementRatioParts: 1,
    sandRatioParts: 2,
    aggRatioParts: 4,
    waterCementRatio: 0.58,
  },
  M20: {
    id: 'M20',
    label: 'M20 (20 MPa · General RCC)',
    fcMpa: 20,
    ratioLabel: '1 : 1.5 : 3',
    cementKgPerM3: 400,
    cementRatioParts: 1,
    sandRatioParts: 1.5,
    aggRatioParts: 3,
    waterCementRatio: 0.52,
  },
  M25: {
    id: 'M25',
    label: 'M25 (25 MPa · Structural Frame)',
    fcMpa: 25,
    ratioLabel: '1 : 1 : 2',
    cementKgPerM3: 440,
    cementRatioParts: 1,
    sandRatioParts: 1,
    aggRatioParts: 2,
    waterCementRatio: 0.48,
  },
  M30: {
    id: 'M30',
    label: 'M30 (30 MPa · Heavy Civil / Piers)',
    fcMpa: 30,
    ratioLabel: 'Design Mix (30 MPa)',
    cementKgPerM3: 465,
    cementRatioParts: 1,
    sandRatioParts: 1.25,
    aggRatioParts: 2.25,
    waterCementRatio: 0.44,
  },
  M35: {
    id: 'M35',
    label: 'M35 (35 MPa · Precast / Bridge Deck)',
    fcMpa: 35,
    ratioLabel: 'Design Mix (35 MPa)',
    cementKgPerM3: 490,
    cementRatioParts: 1,
    sandRatioParts: 1.15,
    aggRatioParts: 2.1,
    waterCementRatio: 0.42,
  },
};

export interface ConcreteRebarInput {
  elementType: StructuralElementPreset;
  unitSystem: UnitSystem;
  length: number; // m or ft
  width: number; // m or ft
  depth: number; // m or ft
  count: number;
  grade: ConcreteGradeId;
  rebarPct: number; // % of gross concrete volume (typical 0.8% slab, 1.5% beam, 2.5% column)
  wastagePct: number; // % allowance (typical 5%)
}

export interface ConcreteRebarResult {
  valid: boolean;
  error: string | null;
  wetVolumeM3: number;
  wetVolumeFt3: number;
  dryVolumeM3: number;
  cementBags50Kg: number;
  cementKg: number;
  sandM3: number;
  sandTonnes: number;
  aggregateM3: number;
  aggregateTonnes: number;
  waterLiters: number;
  rebarKg: number;
  rebarTonnes: number;
  steelRateKgPerM3: number;
  gradeSpec: ConcreteGradeSpec;
}

export type RiskSeverity = 'Critical' | 'High' | 'Medium';

export interface EngineeringRiskItem {
  id: string;
  category: 'Commercial & BOQ' | 'Contracts & Claims' | 'Schedule & CPM' | 'QA/QC & HSE' | 'Budget Control';
  severity: RiskSeverity;
  title: string;
  detail: string;
  exposureAmount: number;
  itemCount: number;
  targetModule: ModuleId;
  actionLabel: string;
}

export interface EngineeringRiskSummary {
  currency: string;
  items: EngineeringRiskItem[];
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  totalFinancialExposure: number;
}

const FT_TO_M = 0.3048;
const M3_TO_FT3 = 35.31466672148859;
const DRY_CONCRETE_FACTOR = 1.54;
const CEMENT_BAG_KG = 50;
const SAND_BULK_DENSITY_T_PER_M3 = 1.6;
const AGG_BULK_DENSITY_T_PER_M3 = 1.55;
const STEEL_DENSITY_KG_PER_M3 = 7850;

function roundTo(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeEvmForecast(input: EvmForecastInput): EvmForecastResult {
  const analytics = computeDashboardAnalytics({
    scope: input.scope,
    activeProjectId: input.activeProjectId,
    projects: input.projects,
    tasks: input.tasks,
    currency: input.currency,
  });

  const scopedProjectIds = new Set(analytics.projectBurns.map((p) => p.projectId));
  const pendingVos = input.contractRecords.filter(
    (c) =>
      scopedProjectIds.has(c.projectId) &&
      c.kind === 'VO' &&
      (c.status === 'Pending Approval' || c.status === 'Draft')
  );
  const pendingVosAmount = Math.round(
    pendingVos.reduce((sum, vo) => sum + Math.max(0, Number(vo.amount) || 0), 0)
  );

  const bac = analytics.totalBudget;
  const pv = analytics.totalPlannedValue;
  const ev = analytics.totalEarnedValue;
  const ac = analytics.totalActualSpend;

  // Guard indices cleanly when AC or PV is 0
  const rawCpi = ac > 0 && ev > 0 ? ev / ac : 1;
  const rawSpi = pv > 0 && ev > 0 ? ev / pv : 1;
  const cpi = roundTo(clamp(rawCpi, 0.25, 2.5), 2);
  const spi = roundTo(clamp(rawSpi, 0.25, 2.5), 2);

  const remainingWork = Math.max(0, bac - ev);

  let baseEac: number;
  if (bac <= 0) {
    baseEac = ac;
  } else if (input.method === 'atypical') {
    baseEac = ac + remainingWork;
  } else if (input.method === 'composite') {
    const compositeFactor = Math.max(0.2, rawCpi * rawSpi);
    baseEac = ac + remainingWork / compositeFactor;
  } else {
    // Typical CPI method: BAC / CPI
    baseEac = bac / Math.max(0.25, rawCpi);
  }

  baseEac = Math.max(ac, Math.round(baseEac));
  const baseEtc = Math.max(0, baseEac - ac);

  const escalationPct = clamp(input.materialEscalationPct, -10, 30);
  const contingencyPct = clamp(input.contingencyReservePct, 0, 20);

  const escalationImpact = Math.round(baseEtc * (escalationPct / 100));
  const voImpact = input.includePendingVos ? pendingVosAmount : 0;
  const preContingencyEac = Math.max(ac, baseEac + escalationImpact + voImpact);
  const contingencyAmount = Math.round(
    Math.max(0, preContingencyEac - ac) * (contingencyPct / 100)
  );

  const simulatedEac = Math.round(preContingencyEac + contingencyAmount);
  const etc = Math.max(0, simulatedEac - ac);
  const vac = Math.round(bac - simulatedEac);

  const remainingFunds = bac - ac;
  const tcpi =
    remainingWork > 0 && remainingFunds > 0
      ? roundTo(remainingWork / remainingFunds, 2)
      : null;

  const projectedUtilizationPct =
    bac > 0 ? roundTo((simulatedEac / bac) * 100, 1) : 0;

  let riskLevel: EvmRiskLevel = 'Nominal';
  if (projectedUtilizationPct > 108 || cpi < 0.85 || (tcpi !== null && tcpi > 1.15)) {
    riskLevel = 'Critical';
  } else if (projectedUtilizationPct > 98 || cpi < 0.95 || (tcpi !== null && tcpi > 1.05)) {
    riskLevel = 'Watch';
  }

  return {
    scope: analytics.scope,
    scopeLabel: analytics.scopeLabel,
    currency: analytics.currency,
    method: input.method,
    bac,
    pv,
    ev,
    ac,
    cpi,
    spi,
    pendingVosCount: pendingVos.length,
    pendingVosAmount,
    baseEac,
    escalationImpact,
    voImpact,
    contingencyAmount,
    simulatedEac,
    etc,
    vac,
    tcpi,
    projectedUtilizationPct,
    riskLevel,
  };
}

export function computeConcreteRebarTakeoff(input: ConcreteRebarInput): ConcreteRebarResult {
  const gradeSpec = CONCRETE_GRADE_SPECS[input.grade];
  const empty: ConcreteRebarResult = {
    valid: false,
    error: null,
    wetVolumeM3: 0,
    wetVolumeFt3: 0,
    dryVolumeM3: 0,
    cementBags50Kg: 0,
    cementKg: 0,
    sandM3: 0,
    sandTonnes: 0,
    aggregateM3: 0,
    aggregateTonnes: 0,
    waterLiters: 0,
    rebarKg: 0,
    rebarTonnes: 0,
    steelRateKgPerM3: 0,
    gradeSpec,
  };

  if (
    !Number.isFinite(input.length) ||
    !Number.isFinite(input.width) ||
    !Number.isFinite(input.depth) ||
    input.length <= 0 ||
    input.width <= 0 ||
    input.depth <= 0
  ) {
    return { ...empty, error: 'Length, width, and depth must be positive numbers.' };
  }

  if (!Number.isFinite(input.count) || input.count < 1 || input.count > 1000) {
    return { ...empty, error: 'Element count must be between 1 and 1,000.' };
  }

  const rebarPct = clamp(input.rebarPct, 0, 8);
  const wastagePct = clamp(input.wastagePct, 0, 25);

  const lengthM = input.unitSystem === 'Imperial' ? input.length * FT_TO_M : input.length;
  const widthM = input.unitSystem === 'Imperial' ? input.width * FT_TO_M : input.width;
  const depthM = input.unitSystem === 'Imperial' ? input.depth * FT_TO_M : input.depth;

  const grossWetM3 = lengthM * widthM * depthM * Math.round(input.count);
  const wastageMultiplier = 1 + wastagePct / 100;
  const wetVolumeM3 = grossWetM3 * wastageMultiplier;
  const wetVolumeFt3 = wetVolumeM3 * M3_TO_FT3;
  const dryVolumeM3 = wetVolumeM3 * DRY_CONCRETE_FACTOR;

  const totalParts =
    gradeSpec.cementRatioParts + gradeSpec.sandRatioParts + gradeSpec.aggRatioParts;

  const cementKg = wetVolumeM3 * gradeSpec.cementKgPerM3;
  const cementBags50Kg = Math.ceil(cementKg / CEMENT_BAG_KG);
  const sandM3 = (gradeSpec.sandRatioParts / totalParts) * dryVolumeM3;
  const aggregateM3 = (gradeSpec.aggRatioParts / totalParts) * dryVolumeM3;
  const sandTonnes = sandM3 * SAND_BULK_DENSITY_T_PER_M3;
  const aggregateTonnes = aggregateM3 * AGG_BULK_DENSITY_T_PER_M3;
  const waterLiters = cementKg * gradeSpec.waterCementRatio;

  const steelRateKgPerM3 = (rebarPct / 100) * STEEL_DENSITY_KG_PER_M3;
  const rebarKg = wetVolumeM3 * steelRateKgPerM3;
  const rebarTonnes = rebarKg / 1000;

  return {
    valid: true,
    error: null,
    wetVolumeM3: roundTo(wetVolumeM3, 2),
    wetVolumeFt3: roundTo(wetVolumeFt3, 1),
    dryVolumeM3: roundTo(dryVolumeM3, 2),
    cementBags50Kg,
    cementKg: Math.round(cementKg),
    sandM3: roundTo(sandM3, 2),
    sandTonnes: roundTo(sandTonnes, 2),
    aggregateM3: roundTo(aggregateM3, 2),
    aggregateTonnes: roundTo(aggregateTonnes, 2),
    waterLiters: Math.round(waterLiters),
    rebarKg: Math.round(rebarKg),
    rebarTonnes: roundTo(rebarTonnes, 3),
    steelRateKgPerM3: roundTo(steelRateKgPerM3, 1),
    gradeSpec,
  };
}

export function buildEngineeringRiskRegister(params: {
  projects: ProjectRecord[];
  boqItems: BOQItemRecord[];
  contractRecords: ContractRecord[];
  tasks: TaskRecord[];
  qaqcRecords: QaqcRecord[];
  currency: string;
}): EngineeringRiskSummary {
  const items: EngineeringRiskItem[] = [];
  const activeProjectIds = new Set(
    params.projects.filter((p) => p.status !== 'Archived').map((p) => p.id)
  );

  // 1. Unverified MRS / Unapproved NSI BOQ items blocking certification
  const lockedBoq = params.boqItems.filter(
    (b) => activeProjectIds.has(b.projectId) && !b.eligibleForCertification
  );
  if (lockedBoq.length > 0) {
    const rawExposure = Math.round(
      lockedBoq.reduce(
        (sum, b) => sum + Math.max(0, Number(b.quantity) || 0) * Math.max(0, Number(b.rate) || 0),
        0
      )
    );
    const nsiCount = lockedBoq.filter((b) => b.isNSI).length;
    items.push({
      id: 'risk-boq-unverified',
      category: 'Commercial & BOQ',
      severity: 'Critical',
      title: `${lockedBoq.length} BOQ Line Items Locked From IPC Certification`,
      detail: `${nsiCount} NSI rate analysis pending approval & ${
        lockedBoq.length - nsiCount
      } imported MRS rates awaiting verification.`,
      exposureAmount: rawExposure,
      itemCount: lockedBoq.length,
      targetModule: 'quantity-surveying',
      actionLabel: 'Verify BOQ',
    });
  }

  // 2. Pending Variation Orders
  const pendingVos = params.contractRecords.filter(
    (c) =>
      activeProjectIds.has(c.projectId) &&
      c.kind === 'VO' &&
      (c.status === 'Pending Approval' || c.status === 'Draft')
  );
  if (pendingVos.length > 0) {
    const voExposure = Math.round(
      pendingVos.reduce((sum, vo) => sum + Math.max(0, Number(vo.amount) || 0), 0)
    );
    items.push({
      id: 'risk-pending-vos',
      category: 'Contracts & Claims',
      severity: voExposure >= 10_000_000 ? 'High' : 'Medium',
      title: `${pendingVos.length} Unapproved Variation ${
        pendingVos.length === 1 ? 'Order' : 'Orders'
      } Impacting Contract Cap`,
      detail: pendingVos.map((v) => `${v.refNo} (${v.status})`).join(', '),
      exposureAmount: voExposure,
      itemCount: pendingVos.length,
      targetModule: 'contracts-procurement',
      actionLabel: 'Review VOs',
    });
  }

  // 3. Critical or Delayed Milestones
  const criticalTasks = params.tasks.filter(
    (t) =>
      activeProjectIds.has(t.projectId) &&
      t.status !== 'Completed' &&
      (t.priority === 'Critical' || t.status === 'Delayed')
  );
  if (criticalTasks.length > 0) {
    const taskExposure = Math.round(
      criticalTasks.reduce((sum, t) => sum + Math.max(0, Number(t.plannedValue) || 0), 0)
    );
    const delayedCount = criticalTasks.filter((t) => t.status === 'Delayed').length;
    items.push({
      id: 'risk-critical-milestones',
      category: 'Schedule & CPM',
      severity: delayedCount > 0 ? 'Critical' : 'High',
      title: `${criticalTasks.length} Open Critical-Path Deliverables`,
      detail:
        delayedCount > 0
          ? `${delayedCount} delayed milestone(s) requiring immediate recovery plan.`
          : `Lead milestone: ${criticalTasks[0].title} (Due ${criticalTasks[0].dueDate}).`,
      exposureAmount: taskExposure,
      itemCount: criticalTasks.length,
      targetModule: 'construction-management',
      actionLabel: 'Open CPM',
    });
  }

  // 4. QA/QC Failed or Open Non-Conformances
  const openQaqc = params.qaqcRecords.filter(
    (q) => activeProjectIds.has(q.projectId) && (q.status === 'Failed' || q.status === 'Open')
  );
  if (openQaqc.length > 0) {
    const failedCount = openQaqc.filter((q) => q.status === 'Failed').length;
    items.push({
      id: 'risk-qaqc-open',
      category: 'QA/QC & HSE',
      severity: failedCount > 0 ? 'Critical' : 'Medium',
      title: `${openQaqc.length} Open QA/QC Inspection or Lab Hold Points`,
      detail:
        failedCount > 0
          ? `${failedCount} failed inspection(s) requiring corrective action before pour clearance.`
          : `${openQaqc.length} lab/field verification records pending sign-off.`,
      exposureAmount: 0,
      itemCount: openQaqc.length,
      targetModule: 'qaqc-hse',
      actionLabel: 'Inspect QA/QC',
    });
  }

  // 5. High Burn / Negative Variance Projects
  const analytics = computeDashboardAnalytics({
    scope: 'all_projects',
    activeProjectId: null,
    projects: params.projects,
    tasks: params.tasks,
    currency: params.currency,
  });
  const negativeVarianceProjects = analytics.projectBurns.filter((p) => p.variance < 0);
  if (negativeVarianceProjects.length > 0) {
    const varianceLoss = Math.round(
      negativeVarianceProjects.reduce((sum, p) => sum + Math.abs(p.variance), 0)
    );
    items.push({
      id: 'risk-cost-variance',
      category: 'Budget Control',
      severity: negativeVarianceProjects.some((p) => p.burnRatePct > 100) ? 'Critical' : 'Medium',
      title: `${negativeVarianceProjects.length} ${
        negativeVarianceProjects.length === 1 ? 'Project' : 'Projects'
      } Showing Negative Cost Variance (EV < AC)`,
      detail: negativeVarianceProjects.map((p) => p.code).join(', '),
      exposureAmount: varianceLoss,
      itemCount: negativeVarianceProjects.length,
      targetModule: 'projects',
      actionLabel: 'Audit Budgets',
    });
  }

  const severityRank: Record<RiskSeverity, number> = { Critical: 0, High: 1, Medium: 2 };
  items.sort((a, b) => {
    const rankDiff = severityRank[a.severity] - severityRank[b.severity];
    if (rankDiff !== 0) return rankDiff;
    return b.exposureAmount - a.exposureAmount;
  });

  return {
    currency: params.currency,
    items,
    criticalCount: items.filter((i) => i.severity === 'Critical').length,
    highCount: items.filter((i) => i.severity === 'High').length,
    mediumCount: items.filter((i) => i.severity === 'Medium').length,
    totalFinancialExposure: items.reduce((sum, i) => sum + i.exposureAmount, 0),
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildPortfolioEvmCsv(params: {
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  currency: string;
}): string {
  const analytics = computeDashboardAnalytics({
    scope: 'all_projects',
    activeProjectId: null,
    projects: params.projects,
    tasks: params.tasks,
    currency: params.currency,
  });

  const projectById = new Map(params.projects.map((p) => [p.id, p]));
  const headers = [
    'Project Code',
    'Project Name',
    'Status',
    'Start Date',
    'Completion Date',
    'Currency',
    'Contract Amount',
    'Approved Budget (BAC)',
    'Earned Value (EV)',
    'Actual Spend (AC)',
    'Cost Variance (EV-AC)',
    'Burn Rate (%)',
    'Completion (%)',
    'Projected EAC (CPI)',
  ];

  const rows = analytics.projectBurns.map((pb) => {
    const rec = projectById.get(pb.projectId);
    const cpi = pb.actualSpend > 0 && pb.earnedValue > 0 ? pb.earnedValue / pb.actualSpend : 1;
    const eac = pb.budget > 0 ? Math.round(pb.budget / Math.max(0.25, cpi)) : pb.actualSpend;
    return [
      pb.code,
      pb.name,
      pb.status,
      rec?.startDate ?? '',
      rec?.completionDate ?? '',
      rec?.currency ?? params.currency,
      pb.contractAmount,
      pb.budget,
      pb.earnedValue,
      pb.actualSpend,
      pb.variance,
      pb.burnRatePct.toFixed(1),
      pb.progressPct.toFixed(1),
      eac,
    ].map(escapeCsvCell);
  });

  return [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
}
