import { summarizeBoqValuation } from '../engineering/quantitySurveying';
import type {
  AgentRecord,
  AuditLogRecord,
  BOQItemRecord,
  DocumentRecord,
  MRSRateRecord,
  ProjectRecord,
  RateAnalysisRecord,
  SyncQueueItem,
  TaskRecord,
} from '../types/domain';

export interface DashboardMetrics {
  totalProjects: number;
  activeProjects: number;
  completedProjects: number;
  pendingProjects: number; // Planning + On Hold
  pendingTasks: number;
  totalBudget: number;
  totalContractAmount: number;
  totalBoqValue: number; // Certified / approved BOQ value only
  totalRawBoqValue: number; // Estimated raw portfolio BOQ value (qty * rate)
  totalLockedBoqValue: number; // Locked / unverified BOQ value excluded from certification
  averageProgress: number;
  recentProjects: ProjectRecord[];
  upcomingDeadlines: TaskRecord[];
  recentDocuments: DocumentRecord[];
  recentActivities: AuditLogRecord[];
  agentActivity: AgentRecord[];
  pendingSyncCount: number;
  conflictSyncCount: number;
  reviewSyncCount?: number;
  cancelledSyncCount?: number;
}

export function computeDashboardMetrics(params: {
  projects: ProjectRecord[];
  boqItems: BOQItemRecord[];
  rateAnalyses?: RateAnalysisRecord[];
  mrsRates?: MRSRateRecord[];
  tasks: TaskRecord[];
  documents: DocumentRecord[];
  agents: AgentRecord[];
  auditLogs: AuditLogRecord[];
  syncQueue: SyncQueueItem[];
}): DashboardMetrics {
  const nonArchivedProjects = params.projects.filter((p) => p.status !== 'Archived');

  const activeProjects = nonArchivedProjects.filter((p) => p.status === 'Active').length;
  const completedProjects = nonArchivedProjects.filter((p) => p.status === 'Completed').length;
  const pendingProjects = nonArchivedProjects.filter(
    (p) => p.status === 'Planning' || p.status === 'On Hold'
  ).length;

  const pendingTasks = params.tasks.filter(
    (t) => t.status === 'Pending' || t.status === 'In Progress' || t.status === 'Delayed'
  ).length;

  const totalBudget = nonArchivedProjects.reduce((sum, p) => sum + (Number(p.budget) || 0), 0);
  const totalContractAmount = nonArchivedProjects.reduce(
    (sum, p) => sum + (Number(p.contractAmount) || 0),
    0
  );

  const activeProjectIds = new Set(nonArchivedProjects.map((p) => p.id));
  const activeBoqItems = params.boqItems.filter((item) => activeProjectIds.has(item.projectId));
  const boqValuation = summarizeBoqValuation(activeBoqItems, {
    rateAnalyses: params.rateAnalyses,
    mrsRates: params.mrsRates,
  });

  const averageProgress =
    nonArchivedProjects.length > 0
      ? Math.round(
          (nonArchivedProjects.reduce((sum, p) => sum + (Number(p.progress) || 0), 0) /
            nonArchivedProjects.length) *
            10
        ) / 10
      : 0;

  const recentProjects = [...nonArchivedProjects]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6);

  const upcomingDeadlines = params.tasks
    .filter((t) => t.status !== 'Completed')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 6);

  const recentDocuments = [...params.documents]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6);

  const recentActivities = [...params.auditLogs]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 8);

  const agentActivity = [...params.agents]
    .sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt))
    .slice(0, 6);

  const pendingSyncCount = params.syncQueue.filter((q) => q.status === 'pending').length;
  const conflictSyncCount = params.syncQueue.filter((q) => q.status === 'conflict').length;
  const reviewSyncCount = params.syncQueue.filter(
    (q) => q.status === 'requires_manual_review'
  ).length;
  const cancelledSyncCount = params.syncQueue.filter(
    (q) => q.status === 'cancelled_locally' || q.status === 'superseded'
  ).length;

  return {
    totalProjects: nonArchivedProjects.length,
    activeProjects,
    completedProjects,
    pendingProjects,
    pendingTasks,
    totalBudget,
    totalContractAmount,
    totalBoqValue: boqValuation.certifiedBoqAmount,
    totalRawBoqValue: boqValuation.rawBoqAmount,
    totalLockedBoqValue: boqValuation.lockedBoqAmount,
    averageProgress,
    recentProjects,
    upcomingDeadlines,
    recentDocuments,
    recentActivities,
    agentActivity,
    pendingSyncCount,
    conflictSyncCount,
    reviewSyncCount,
    cancelledSyncCount,
  };
}

export function formatCompactCurrency(amount: number, currency = 'PKR'): string {
  if (!Number.isFinite(amount)) return `${currency} 0`;
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) return `${currency} ${(amount / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${currency} ${(amount / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${currency} ${(amount / 1_000).toFixed(1)}K`;
  return `${currency} ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}
