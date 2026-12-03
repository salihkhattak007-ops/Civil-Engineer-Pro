import type {
  AutomationWorkflowRecord,
  BOQItemRecord,
  BusinessEntryRecord,
  ContractRecord,
  KnowledgeCategory,
  KnowledgeNoteRecord,
  MRSRateRecord,
  ProjectRecord,
  QaqcRecord,
  RateAnalysisRecord,
  TaskRecord,
} from '../types/domain';
import { summarizeBoqValuation } from './quantitySurveying';

export interface ContractProcurementSummary {
  baseContractValue: number;
  approvedVariationTotal: number;
  pendingVariationTotal: number;
  adjustedContractValue: number;
  committedPoTotal: number;
  activeClaimTotal: number;
  supplierCount: number;
  pendingApprovalCount: number;
}

export function summarizeContractsAndProcurement(
  records: ContractRecord[]
): ContractProcurementSummary {
  let baseContractValue = 0;
  let approvedVariationTotal = 0;
  let pendingVariationTotal = 0;
  let committedPoTotal = 0;
  let activeClaimTotal = 0;
  let supplierCount = 0;
  let pendingApprovalCount = 0;

  for (const r of records) {
    const amt = Number.isFinite(r.amount) && r.amount > 0 ? r.amount : 0;
    if (r.status === 'Pending Approval') pendingApprovalCount += 1;

    if (r.kind === 'CONTRACT' && r.status !== 'Closed') {
      baseContractValue += amt;
    } else if (r.kind === 'VO') {
      if (r.status === 'Approved' || r.status === 'Active' || r.status === 'Closed') {
        approvedVariationTotal += amt;
      } else {
        pendingVariationTotal += amt;
      }
    } else if (r.kind === 'PO' && r.status !== 'Draft') {
      committedPoTotal += amt;
    } else if (r.kind === 'CLAIM' && r.status !== 'Closed') {
      activeClaimTotal += amt;
    } else if (r.kind === 'SUPPLIER') {
      supplierCount += 1;
    }
  }

  return {
    baseContractValue: Math.round(baseContractValue * 100) / 100,
    approvedVariationTotal: Math.round(approvedVariationTotal * 100) / 100,
    pendingVariationTotal: Math.round(pendingVariationTotal * 100) / 100,
    adjustedContractValue: Math.round((baseContractValue + approvedVariationTotal) * 100) / 100,
    committedPoTotal: Math.round(committedPoTotal * 100) / 100,
    activeClaimTotal: Math.round(activeClaimTotal * 100) / 100,
    supplierCount,
    pendingApprovalCount,
  };
}

export interface BusinessCashflowSummary {
  totalInvoiced: number;
  collectedRevenue: number;
  outstandingReceivables: number;
  totalExpenses: number;
  netOperatingProfit: number;
  operatingMarginPct: number;
  clientCount: number;
  gbpDraftCount: number;
  gbpPendingApprovalCount: number;
  gbpReadyCount: number;
}

export function summarizeBusinessAndCashflow(
  entries: BusinessEntryRecord[]
): BusinessCashflowSummary {
  let totalInvoiced = 0;
  let collectedRevenue = 0;
  let totalExpenses = 0;
  let clientCount = 0;
  let gbpDraftCount = 0;
  let gbpPendingApprovalCount = 0;
  let gbpReadyCount = 0;

  for (const e of entries) {
    const amt = Number.isFinite(e.amount) && e.amount > 0 ? e.amount : 0;
    if (e.kind === 'INVOICE' && e.status !== 'Rejected' && e.status !== 'Draft') {
      totalInvoiced += amt;
      if (e.status === 'Paid') {
        collectedRevenue += amt;
      }
    } else if (e.kind === 'EXPENSE' && e.status !== 'Rejected') {
      totalExpenses += amt;
    } else if (e.kind === 'CLIENT') {
      clientCount += 1;
    } else if (e.kind === 'GBP_POST' || e.kind === 'GBP_REPLY') {
      if (e.status === 'Draft') gbpDraftCount += 1;
      else if (e.status === 'Pending Approval') gbpPendingApprovalCount += 1;
      else if (e.status === 'Ready') gbpReadyCount += 1;
    }
  }

  const outstandingReceivables = Math.max(0, totalInvoiced - collectedRevenue);
  const netOperatingProfit = totalInvoiced - totalExpenses;
  const operatingMarginPct =
    totalInvoiced > 0 ? Math.round(((netOperatingProfit / totalInvoiced) * 100) * 10) / 10 : 0;

  return {
    totalInvoiced: Math.round(totalInvoiced * 100) / 100,
    collectedRevenue: Math.round(collectedRevenue * 100) / 100,
    outstandingReceivables: Math.round(outstandingReceivables * 100) / 100,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    netOperatingProfit: Math.round(netOperatingProfit * 100) / 100,
    operatingMarginPct,
    clientCount,
    gbpDraftCount,
    gbpPendingApprovalCount,
    gbpReadyCount,
  };
}

export interface KnowledgeSearchMatch {
  note: KnowledgeNoteRecord;
  score: number;
  matchedFields: string[];
}

export function searchKnowledgeBase(
  notes: KnowledgeNoteRecord[],
  queryText: string,
  category: KnowledgeCategory | 'ALL' = 'ALL'
): KnowledgeSearchMatch[] {
  const q = queryText.trim().toLowerCase();
  const tokens = q
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const filteredByCategory =
    category === 'ALL' ? notes : notes.filter((n) => n.category === category);

  if (tokens.length === 0) {
    return filteredByCategory.map((note) => ({
      note,
      score: 1,
      matchedFields: [],
    }));
  }

  const matches: KnowledgeSearchMatch[] = [];
  for (const note of filteredByCategory) {
    let score = 0;
    const matchedFields = new Set<string>();
    const codeRef = note.codeRef.toLowerCase();
    const title = note.title.toLowerCase();
    const citation = note.sourceCitation.toLowerCase();
    const content = note.content.toLowerCase();
    const tags = note.tags.map((t) => t.toLowerCase()).join(' ');

    for (const token of tokens) {
      if (codeRef.includes(token)) {
        score += 5;
        matchedFields.add('codeRef');
      }
      if (citation.includes(token)) {
        score += 4;
        matchedFields.add('sourceCitation');
      }
      if (title.includes(token)) {
        score += 3;
        matchedFields.add('title');
      }
      if (tags.includes(token)) {
        score += 2;
        matchedFields.add('tags');
      }
      if (content.includes(token)) {
        score += 1;
        matchedFields.add('content');
      }
    }

    if (score > 0) {
      matches.push({
        note,
        score,
        matchedFields: Array.from(matchedFields),
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.note.codeRef.localeCompare(b.note.codeRef));
}

export interface AutomationEvaluationResult {
  triggered: boolean;
  matchedCount: number;
  matchedIds: string[];
  summary: string;
}

export function evaluateAutomationWorkflow(
  workflow: AutomationWorkflowRecord,
  context: {
    projects: ProjectRecord[];
    boqItems: BOQItemRecord[];
    tasks: TaskRecord[];
    qaqcRecords: QaqcRecord[];
    contractRecords: ContractRecord[];
    rateAnalyses?: RateAnalysisRecord[];
    mrsRates?: MRSRateRecord[];
  }
): AutomationEvaluationResult {
  if (workflow.trigger === 'CUBE_TEST_FAILED') {
    const failed = context.qaqcRecords.filter(
      (q) =>
        q.status === 'Failed' ||
        (q.recordType === 'CUBE_TEST' &&
          q.measuredValue !== undefined &&
          q.targetValue !== undefined &&
          q.measuredValue < q.targetValue)
    );
    return {
      triggered: failed.length > 0,
      matchedCount: failed.length,
      matchedIds: failed.map((f) => f.recordNo),
      summary:
        failed.length > 0
          ? `Detected ${failed.length} non-conforming QA/QC or low concrete strength record(s): ${failed
              .map((f) => f.recordNo)
              .join(', ')}. Action staged: ${workflow.actionType}.`
          : 'All concrete cube & QA/QC records currently satisfy acceptance targets (0 failures).',
    };
  }

  if (workflow.trigger === 'BOQ_OVER_BUDGET') {
    const overrunProjects: string[] = [];
    const rateAnalyses = context.rateAnalyses ?? [];
    const mrsRates = context.mrsRates ?? [];
    for (const p of context.projects) {
      const boqSum = summarizeBoqValuation(
        context.boqItems.filter((b) => b.projectId === p.id),
        {
          rateAnalyses: rateAnalyses.filter((r) => r.projectId === p.id),
          mrsRates,
          requireLinkedRateAnalysis: true,
          requireLinkedMrs: true,
          requireApprovalEvidence: true,
        }
      ).certifiedBoqAmount;
      if (p.budget > 0 && boqSum > p.budget) {
        overrunProjects.push(p.code);
      }
    }
    return {
      triggered: overrunProjects.length > 0,
      matchedCount: overrunProjects.length,
      matchedIds: overrunProjects,
      summary:
        overrunProjects.length > 0
          ? `Certified BOQ commitment exceeds budget ceiling on ${overrunProjects.length} project(s): ${overrunProjects.join(', ')}.`
          : 'All active project certified BOQs remain within approved baseline budgets.',
    };
  }

  if (workflow.trigger === 'TASK_DELAYED') {
    const delayed = context.tasks.filter((t) => t.status === 'Delayed');
    return {
      triggered: delayed.length > 0,
      matchedCount: delayed.length,
      matchedIds: delayed.map((t) => t.id),
      summary:
        delayed.length > 0
          ? `Found ${delayed.length} delayed schedule task(s); readiness escalation prepared for ${workflow.actionType}.`
          : 'Zero delayed tasks across active CPM schedules.',
    };
  }

  if (workflow.trigger === 'PENDING_VARIATION_ORDER') {
    const pendingVos = context.contractRecords.filter(
      (c) => c.kind === 'VO' && (c.status === 'Pending Approval' || c.status === 'Draft')
    );
    return {
      triggered: pendingVos.length > 0,
      matchedCount: pendingVos.length,
      matchedIds: pendingVos.map((v) => v.refNo),
      summary:
        pendingVos.length > 0
          ? `Identified ${pendingVos.length} unapproved Variation Order(s) (${pendingVos
              .map((v) => v.refNo)
              .join(', ')}) queued for ${workflow.actionType}.`
          : 'No pending Variation Orders require review.',
    };
  }

  return {
    triggered: true,
    matchedCount: context.projects.length,
    matchedIds: context.projects.map((p) => p.code),
    summary: `Manual workflow '${workflow.name}' executed deterministically across ${context.projects.length} project(s). Action: ${workflow.actionType}.`,
  };
}
