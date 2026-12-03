import { summarizeBoqValuation } from '../engineering/quantitySurveying';
import { formatCompactCurrency } from './dashboardMetrics';
import type {
  BOQItemRecord,
  CadRecord,
  CalculationRecord,
  ContractRecord,
  DocumentRecord,
  GisLayerRecord,
  MRSRateRecord,
  MeasurementSheetRecord,
  ModuleId,
  ProjectRecord,
  QaqcRecord,
  RateAnalysisRecord,
  StudioSceneRecord,
  SurveyPointRecord,
  TaskRecord,
} from '../types/domain';

export type ProjectSummaryScope = 'active_project' | 'active_portfolio';

export type EngineeringModuleHealth =
  | 'critical'
  | 'attention'
  | 'in_progress'
  | 'nominal'
  | 'idle';

export interface EngineeringModuleSummaryItem {
  id: string;
  moduleId: ModuleId;
  moduleName: string;
  disciplineGroup: string;
  health: EngineeringModuleHealth;
  statusLabel: string;
  primaryMetric: string;
  secondaryMetric: string;
  recordCount: number;
  issueCount: number;
}

export interface ProjectStatusSummaryResult {
  scope: ProjectSummaryScope;
  scopeTitle: string;
  scopeSubtitle: string;
  includedProjects: ProjectRecord[];
  activeProjectsCount: number;
  currency: string;
  overallProgress: number;
  totalContractAmount: number;
  totalBudget: number;
  certifiedBoqAmount: number;
  lockedBoqAmount: number;
  rawBoqAmount: number;
  quarantinedBoqCount: number;
  overallHealth: EngineeringModuleHealth;
  overallHealthLabel: string;
  activeModulesCount: number;
  totalEngineeringRecords: number;
  criticalCount: number;
  attentionCount: number;
  nominalCount: number;
  modules: EngineeringModuleSummaryItem[];
  actionItems: Array<{
    id: string;
    moduleId: ModuleId;
    severity: 'critical' | 'attention';
    label: string;
    detail: string;
  }>;
}

export interface ProjectStatusSummaryInput {
  scope: ProjectSummaryScope;
  activeProjectId: string | null;
  currency?: string;
  projects: ProjectRecord[];
  boqItems: BOQItemRecord[];
  rateAnalyses: RateAnalysisRecord[];
  mrsRates: MRSRateRecord[];
  measurementSheets: MeasurementSheetRecord[];
  calculations: CalculationRecord[];
  tasks: TaskRecord[];
  qaqcRecords: QaqcRecord[];
  surveyPoints: SurveyPointRecord[];
  gisLayers: GisLayerRecord[];
  studioScenes: StudioSceneRecord[];
  cadRecords: CadRecord[];
  contractRecords: ContractRecord[];
  documents: DocumentRecord[];
}

function roundOneDecimal(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function formatHealthLabel(health: EngineeringModuleHealth): string {
  switch (health) {
    case 'critical':
      return 'Blocker';
    case 'attention':
      return 'Needs Review';
    case 'in_progress':
      return 'In Progress';
    case 'nominal':
      return 'On Track';
    case 'idle':
      return 'No Records';
  }
}

export function computeProjectStatusSummary(
  input: ProjectStatusSummaryInput
): ProjectStatusSummaryResult {
  const nonArchived = input.projects.filter((p) => p.status !== 'Archived');
  const activePortfolioProjects = nonArchived.filter((p) => p.status === 'Active');

  const selectedProject =
    input.activeProjectId
      ? input.projects.find((p) => p.id === input.activeProjectId) ?? null
      : null;

  let includedProjects: ProjectRecord[];
  let scopeTitle: string;
  let scopeSubtitle: string;

  if (input.scope === 'active_project' && selectedProject) {
    includedProjects = [selectedProject];
    scopeTitle = `${selectedProject.code} — ${selectedProject.name}`;
    scopeSubtitle = `${selectedProject.status} · ${selectedProject.location} · ${selectedProject.designCode} · Target ${selectedProject.completionDate}`;
  } else if (activePortfolioProjects.length > 0) {
    includedProjects = activePortfolioProjects;
    scopeTitle = `Active Engineering Portfolio (${activePortfolioProjects.length} ${
      activePortfolioProjects.length === 1 ? 'Project' : 'Projects'
    })`;
    scopeSubtitle = activePortfolioProjects
      .slice(0, 3)
      .map((p) => p.code)
      .join(' · ') + (activePortfolioProjects.length > 3 ? ` +${activePortfolioProjects.length - 3} more` : '');
  } else {
    includedProjects = [];
    scopeTitle = 'No Active Engineering Projects';
    scopeSubtitle = 'Create or activate a project to aggregate live module telemetry.';
  }

  const projectIds = new Set(includedProjects.map((p) => p.id));
  const currency =
    includedProjects.length === 1
      ? includedProjects[0].currency || input.currency || 'PKR'
      : input.currency || includedProjects[0]?.currency || 'PKR';

  const totalContractAmount = includedProjects.reduce(
    (sum, p) => sum + (Number.isFinite(p.contractAmount) ? p.contractAmount : 0),
    0
  );
  const totalBudget = includedProjects.reduce(
    (sum, p) => sum + (Number.isFinite(p.budget) ? p.budget : 0),
    0
  );
  const overallProgress =
    includedProjects.length > 0
      ? roundOneDecimal(
          includedProjects.reduce(
            (sum, p) => sum + (Number.isFinite(p.progress) ? p.progress : 0),
            0
          ) / includedProjects.length
        )
      : 0;

  // Scope each engineering module dataset strictly to includedProjects
  const scopedBoq = input.boqItems.filter((item) => projectIds.has(item.projectId));
  const scopedRateAnalyses = input.rateAnalyses.filter((ra) => projectIds.has(ra.projectId));
  const scopedSheets = input.measurementSheets.filter((ms) => projectIds.has(ms.projectId));
  const scopedCalcs = input.calculations.filter((c) => projectIds.has(c.projectId));
  const scopedTasks = input.tasks.filter((t) => projectIds.has(t.projectId));
  const scopedQaqc = input.qaqcRecords.filter((q) => projectIds.has(q.projectId));
  const scopedSurvey = input.surveyPoints.filter((s) => projectIds.has(s.projectId));
  const scopedGis = input.gisLayers.filter((g) => projectIds.has(g.projectId));
  const scopedScenes = input.studioScenes.filter((s) => projectIds.has(s.projectId));
  const scopedCad = input.cadRecords.filter((c) => projectIds.has(c.projectId));
  const scopedContracts = input.contractRecords.filter((c) => projectIds.has(c.projectId));
  const scopedDocs = input.documents.filter((d) => projectIds.has(d.projectId));

  const actionItems: ProjectStatusSummaryResult['actionItems'] = [];

  // 1. Quantity Surveying & Cost (strictly honors Phase 5D / D0.2 certified vs locked valuation)
  const boqVal = summarizeBoqValuation(scopedBoq, {
    rateAnalyses: scopedRateAnalyses,
    mrsRates: input.mrsRates,
  });
  const approvedRaCount = scopedRateAnalyses.filter((r) => r.lifecycleStatus === 'Approved').length;
  const pendingRaCount = scopedRateAnalyses.filter(
    (r) =>
      r.lifecycleStatus === 'Rate Required' ||
      r.lifecycleStatus === 'Analysis in Progress' ||
      r.lifecycleStatus === 'Submitted for Review' ||
      r.lifecycleStatus === 'Reviewed'
  ).length;
  const qsRecordCount = scopedBoq.length + scopedRateAnalyses.length + scopedSheets.length;
  const qsIssueCount = boqVal.quarantinedItemsCount + boqVal.lockedItemsCount;

  let qsHealth: EngineeringModuleHealth = 'idle';
  if (qsRecordCount > 0) {
    if (boqVal.quarantinedItemsCount > 0) {
      qsHealth = 'critical';
      actionItems.push({
        id: 'qs-quarantined',
        moduleId: 'quantity-surveying',
        severity: 'critical',
        label: 'Quarantined BOQ Anomalies',
        detail: `${boqVal.quarantinedItemsCount} BOQ item(s) locked due to financial validation anomalies.`,
      });
    } else if (boqVal.lockedItemsCount > 0 || pendingRaCount > 0) {
      qsHealth = 'attention';
      if (boqVal.lockedItemsCount > 0) {
        actionItems.push({
          id: 'qs-locked-rates',
          moduleId: 'quantity-surveying',
          severity: 'attention',
          label: 'Unverified BOQ Rates Locked',
          detail: `${boqVal.lockedItemsCount} of ${scopedBoq.length} BOQ line(s) (${formatCompactCurrency(
            boqVal.lockedBoqAmount,
            currency
          )}) awaiting MRS/NSI approval.`,
        });
      }
    } else {
      qsHealth = 'nominal';
    }
  }

  const qsPrimary =
    scopedBoq.length === 0
      ? '0 BOQ items'
      : boqVal.certifiedBoqAmount > 0
      ? `${formatCompactCurrency(boqVal.certifiedBoqAmount, currency)} certified`
      : `${formatCompactCurrency(boqVal.rawBoqAmount, currency)} uncertified`;
  const qsSecondaryParts: string[] = [];
  if (scopedBoq.length > 0) {
    qsSecondaryParts.push(`${boqVal.certifiedItemsCount}/${scopedBoq.length} certified`);
  }
  if (scopedRateAnalyses.length > 0) {
    qsSecondaryParts.push(`${approvedRaCount}/${scopedRateAnalyses.length} NSI approved`);
  }
  if (scopedSheets.length > 0) {
    qsSecondaryParts.push(`${scopedSheets.length} meas. sheet${scopedSheets.length === 1 ? '' : 's'}`);
  }
  if (boqVal.quarantinedItemsCount > 0) {
    qsSecondaryParts.push(`${boqVal.quarantinedItemsCount} quarantined`);
  }

  // 2. Design & Engineering Calculations
  const verifiedCalcs = scopedCalcs.filter((c) => c.status === 'Verified').length;
  const warningCalcs = scopedCalcs.filter((c) => c.status === 'Warning').length;
  const draftCalcs = scopedCalcs.filter((c) => c.status === 'Draft').length;
  const calcDisciplines = Array.from(new Set(scopedCalcs.map((c) => c.module))).sort();
  let calcHealth: EngineeringModuleHealth = 'idle';
  if (scopedCalcs.length > 0) {
    if (warningCalcs > 0) {
      calcHealth = 'attention';
      actionItems.push({
        id: 'calc-warnings',
        moduleId: 'civil-engineering',
        severity: 'attention',
        label: 'Calculation Checks Flagged',
        detail: `${warningCalcs} engineering calculation(s) returned warning limits.`,
      });
    } else if (verifiedCalcs === scopedCalcs.length) {
      calcHealth = 'nominal';
    } else {
      calcHealth = 'in_progress';
    }
  }

  // 3. Construction Schedule & Tasks
  const completedTasks = scopedTasks.filter((t) => t.status === 'Completed').length;
  const delayedTasks = scopedTasks.filter((t) => t.status === 'Delayed').length;
  const openCriticalTasks = scopedTasks.filter(
    (t) => t.status !== 'Completed' && t.priority === 'Critical'
  ).length;
  const avgTaskProgress =
    scopedTasks.length > 0
      ? roundOneDecimal(
          scopedTasks.reduce((sum, t) => sum + (Number.isFinite(t.progress) ? t.progress : 0), 0) /
            scopedTasks.length
        )
      : 0;
  let scheduleHealth: EngineeringModuleHealth = 'idle';
  if (scopedTasks.length > 0) {
    if (delayedTasks > 0) {
      scheduleHealth = 'critical';
      actionItems.push({
        id: 'tasks-delayed',
        moduleId: 'construction-management',
        severity: 'critical',
        label: 'Delayed Schedule Activities',
        detail: `${delayedTasks} construction task(s) are marked delayed.`,
      });
    } else if (openCriticalTasks > 0) {
      scheduleHealth = 'attention';
      actionItems.push({
        id: 'tasks-critical',
        moduleId: 'construction-management',
        severity: 'attention',
        label: 'Critical Path Deliverables Open',
        detail: `${openCriticalTasks} critical-priority task(s) currently active.`,
      });
    } else if (completedTasks === scopedTasks.length) {
      scheduleHealth = 'nominal';
    } else {
      scheduleHealth = 'in_progress';
    }
  }

  // 4. QA/QC & HSE Compliance
  const passedQaqc = scopedQaqc.filter((q) => q.status === 'Passed' || q.status === 'Closed').length;
  const failedQaqc = scopedQaqc.filter((q) => q.status === 'Failed').length;
  const openQaqc = scopedQaqc.filter((q) => q.status === 'Open').length;
  const decidedQaqc = passedQaqc + failedQaqc;
  const qaqcPassRate = decidedQaqc > 0 ? Math.round((passedQaqc / decidedQaqc) * 100) : null;
  let qaqcHealth: EngineeringModuleHealth = 'idle';
  if (scopedQaqc.length > 0) {
    if (failedQaqc > 0) {
      qaqcHealth = 'critical';
      actionItems.push({
        id: 'qaqc-failed',
        moduleId: 'qaqc-hse',
        severity: 'critical',
        label: 'Failed QA/QC or NCR Items',
        detail: `${failedQaqc} inspection/test record(s) failed acceptance criteria.`,
      });
    } else if (openQaqc > 0) {
      qaqcHealth = 'attention';
    } else {
      qaqcHealth = 'nominal';
    }
  }

  // 5. Surveying, GIS & 3D Spatial
  const spatialTotal = scopedSurvey.length + scopedGis.length + scopedScenes.length;
  const totalGisFeatures = scopedGis.reduce((sum, g) => sum + (g.featureCount || 0), 0);
  const spatialHealth: EngineeringModuleHealth = spatialTotal > 0 ? 'nominal' : 'idle';
  const spatialSecondaryParts: string[] = [];
  if (scopedSurvey.length > 0) {
    spatialSecondaryParts.push(`${scopedSurvey.length} survey pt${scopedSurvey.length === 1 ? '' : 's'}`);
  }
  if (scopedGis.length > 0) {
    spatialSecondaryParts.push(
      `${scopedGis.length} GIS layer${scopedGis.length === 1 ? '' : 's'} (${totalGisFeatures} feat.)`
    );
  }
  if (scopedScenes.length > 0) {
    spatialSecondaryParts.push(`${scopedScenes.length} 3D scene${scopedScenes.length === 1 ? '' : 's'}`);
  }

  // 6. CAD & BIM Coordination
  const coordinatedCad = scopedCad.filter(
    (c) => c.status === 'Coordinated' || c.status === 'Issued'
  ).length;
  const clashCad = scopedCad.filter((c) => c.status === 'Clash Flagged').length;
  const totalCadEntities = scopedCad.reduce((sum, c) => sum + (c.entityCount || 0), 0);
  let cadHealth: EngineeringModuleHealth = 'idle';
  if (scopedCad.length > 0) {
    if (clashCad > 0) {
      cadHealth = 'critical';
      actionItems.push({
        id: 'cad-clash',
        moduleId: 'cad-bim',
        severity: 'critical',
        label: 'BIM / CAD Clash Flagged',
        detail: `${clashCad} coordination model(s) require clash resolution.`,
      });
    } else if (coordinatedCad === scopedCad.length) {
      cadHealth = 'nominal';
    } else {
      cadHealth = 'in_progress';
    }
  }

  // 7. Contracts & Technical Documents
  const pendingContracts = scopedContracts.filter((c) => c.status === 'Pending Approval').length;
  const contractCommittedValue = scopedContracts
    .filter((c) => c.status === 'Active' || c.status === 'Approved')
    .reduce((sum, c) => sum + (Number.isFinite(c.amount) ? c.amount : 0), 0);
  const approvedDocs = scopedDocs.filter(
    (d) => d.status === 'Approved' || d.status === 'Issued'
  ).length;
  const inReviewDocs = scopedDocs.filter((d) => d.status === 'In Review').length;
  const commercialTotal = scopedContracts.length + scopedDocs.length;
  let commercialHealth: EngineeringModuleHealth = 'idle';
  if (commercialTotal > 0) {
    if (pendingContracts > 0 || inReviewDocs > 0) {
      commercialHealth = 'attention';
      if (pendingContracts > 0) {
        actionItems.push({
          id: 'contracts-pending',
          moduleId: 'contracts-procurement',
          severity: 'attention',
          label: 'Contract / VO Approvals Pending',
          detail: `${pendingContracts} commercial record(s) awaiting formal sign-off.`,
        });
      }
    } else {
      commercialHealth = 'nominal';
    }
  }

  const modules: EngineeringModuleSummaryItem[] = [
    {
      id: 'mod-qs',
      moduleId: 'quantity-surveying',
      moduleName: 'Quantity Surveying',
      disciplineGroup: 'Cost & BOQ',
      health: qsHealth,
      statusLabel:
        boqVal.quarantinedItemsCount > 0
          ? 'Quarantined'
          : boqVal.lockedItemsCount > 0 && boqVal.certifiedItemsCount === 0
          ? 'Rates Locked'
          : formatHealthLabel(qsHealth),
      primaryMetric: qsPrimary,
      secondaryMetric:
        qsSecondaryParts.length > 0 ? qsSecondaryParts.join(' · ') : 'No BOQ or rate records',
      recordCount: qsRecordCount,
      issueCount: qsIssueCount,
    },
    {
      id: 'mod-calcs',
      moduleId: 'civil-engineering',
      moduleName: 'Design & Calculations',
      disciplineGroup: 'Engineering',
      health: calcHealth,
      statusLabel: warningCalcs > 0 ? `${warningCalcs} Warning` : formatHealthLabel(calcHealth),
      primaryMetric:
        scopedCalcs.length > 0
          ? `${verifiedCalcs}/${scopedCalcs.length} verified`
          : '0 calculations',
      secondaryMetric:
        scopedCalcs.length > 0
          ? [
              calcDisciplines.join(', '),
              draftCalcs > 0 ? `${draftCalcs} draft` : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : 'No saved calculations',
      recordCount: scopedCalcs.length,
      issueCount: warningCalcs,
    },
    {
      id: 'mod-schedule',
      moduleId: 'construction-management',
      moduleName: 'Construction Schedule',
      disciplineGroup: 'Field Delivery',
      health: scheduleHealth,
      statusLabel:
        delayedTasks > 0
          ? `${delayedTasks} Delayed`
          : openCriticalTasks > 0
          ? `${openCriticalTasks} Critical`
          : formatHealthLabel(scheduleHealth),
      primaryMetric:
        scopedTasks.length > 0
          ? `${completedTasks}/${scopedTasks.length} done · ${avgTaskProgress}%`
          : '0 tasks',
      secondaryMetric:
        scopedTasks.length > 0
          ? `${scopedTasks.length - completedTasks} open · ${openCriticalTasks} critical · ${delayedTasks} delayed`
          : 'No scheduled activities',
      recordCount: scopedTasks.length,
      issueCount: delayedTasks + openCriticalTasks,
    },
    {
      id: 'mod-qaqc',
      moduleId: 'qaqc-hse',
      moduleName: 'QA/QC & HSE',
      disciplineGroup: 'Compliance',
      health: qaqcHealth,
      statusLabel:
        failedQaqc > 0
          ? `${failedQaqc} Failed`
          : openQaqc > 0
          ? `${openQaqc} Open`
          : formatHealthLabel(qaqcHealth),
      primaryMetric:
        scopedQaqc.length === 0
          ? '0 inspections'
          : qaqcPassRate !== null
          ? `${qaqcPassRate}% pass (${passedQaqc}/${decidedQaqc})`
          : `${openQaqc} open inspection${openQaqc === 1 ? '' : 's'}`,
      secondaryMetric:
        scopedQaqc.length > 0
          ? `${passedQaqc} passed · ${openQaqc} open · ${failedQaqc} failed`
          : 'No QA/QC or HSE logs',
      recordCount: scopedQaqc.length,
      issueCount: failedQaqc + openQaqc,
    },
    {
      id: 'mod-spatial',
      moduleId: 'surveying-gis',
      moduleName: 'Surveying, GIS & 3D',
      disciplineGroup: 'Spatial',
      health: spatialHealth,
      statusLabel: spatialTotal > 0 ? 'Active Data' : 'No Records',
      primaryMetric:
        spatialTotal > 0 ? `${spatialTotal} spatial asset${spatialTotal === 1 ? '' : 's'}` : '0 assets',
      secondaryMetric:
        spatialSecondaryParts.length > 0
          ? spatialSecondaryParts.join(' · ')
          : 'No control points, GIS, or 3D scenes',
      recordCount: spatialTotal,
      issueCount: 0,
    },
    {
      id: 'mod-cad',
      moduleId: 'cad-bim',
      moduleName: 'CAD & BIM',
      disciplineGroup: 'Coordination',
      health: cadHealth,
      statusLabel: clashCad > 0 ? `${clashCad} Clash` : formatHealthLabel(cadHealth),
      primaryMetric:
        scopedCad.length > 0
          ? `${coordinatedCad}/${scopedCad.length} coordinated`
          : '0 CAD models',
      secondaryMetric:
        scopedCad.length > 0
          ? `${totalCadEntities.toLocaleString('en-US')} entities · ${clashCad} clash flagged`
          : 'No drawings or BIM models',
      recordCount: scopedCad.length,
      issueCount: clashCad,
    },
    {
      id: 'mod-commercial',
      moduleId: 'contracts-procurement',
      moduleName: 'Contracts & Docs',
      disciplineGroup: 'Commercial',
      health: commercialHealth,
      statusLabel:
        pendingContracts > 0
          ? `${pendingContracts} Pending`
          : inReviewDocs > 0
          ? `${inReviewDocs} In Review`
          : formatHealthLabel(commercialHealth),
      primaryMetric:
        scopedContracts.length > 0
          ? `${formatCompactCurrency(contractCommittedValue, currency)} active`
          : scopedDocs.length > 0
          ? `${approvedDocs}/${scopedDocs.length} docs issued`
          : '0 records',
      secondaryMetric:
        commercialTotal > 0
          ? `${scopedContracts.length} contract/VO · ${approvedDocs}/${scopedDocs.length} docs approved`
          : 'No contracts or controlled docs',
      recordCount: commercialTotal,
      issueCount: pendingContracts + inReviewDocs,
    },
  ];

  const criticalCount = modules.filter((m) => m.health === 'critical').length;
  const attentionCount = modules.filter((m) => m.health === 'attention').length;
  const nominalCount = modules.filter(
    (m) => m.health === 'nominal' || m.health === 'in_progress'
  ).length;
  const activeModulesCount = modules.filter((m) => m.recordCount > 0).length;
  const totalEngineeringRecords = modules.reduce((sum, m) => sum + m.recordCount, 0);

  let overallHealth: EngineeringModuleHealth = 'idle';
  if (includedProjects.length > 0 && activeModulesCount > 0) {
    if (criticalCount > 0) overallHealth = 'critical';
    else if (attentionCount > 0) overallHealth = 'attention';
    else if (modules.some((m) => m.health === 'in_progress')) overallHealth = 'in_progress';
    else overallHealth = 'nominal';
  }

  const overallHealthLabel =
    overallHealth === 'critical'
      ? `Critical Blockers (${criticalCount})`
      : overallHealth === 'attention'
      ? `Review Required (${attentionCount})`
      : overallHealth === 'in_progress'
      ? 'Active Execution'
      : overallHealth === 'nominal'
      ? 'All Modules Nominal'
      : 'Awaiting Project Data';

  return {
    scope: input.scope,
    scopeTitle,
    scopeSubtitle,
    includedProjects,
    activeProjectsCount: activePortfolioProjects.length,
    currency,
    overallProgress,
    totalContractAmount,
    totalBudget,
    certifiedBoqAmount: boqVal.certifiedBoqAmount,
    lockedBoqAmount: boqVal.lockedBoqAmount,
    rawBoqAmount: boqVal.rawBoqAmount,
    quarantinedBoqCount: boqVal.quarantinedItemsCount,
    overallHealth,
    overallHealthLabel,
    activeModulesCount,
    totalEngineeringRecords,
    criticalCount,
    attentionCount,
    nominalCount,
    modules,
    actionItems: actionItems.slice(0, 4),
  };
}
