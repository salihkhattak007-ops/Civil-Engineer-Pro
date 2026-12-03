import type { AuditLogRecord } from '../types/domain';
import type { WorkspaceSnapshot } from './workspaceService';

export interface OfflineStatusDisplay {
  connectivityLabel: 'Online' | 'Offline';
  tone: 'ok' | 'warn';
  lastSyncedAt: string | null;
  lastSyncedShort: string;
  lastSyncedTitle: string;
}

export type IndexedDbPersistenceHealth =
  | 'initializing'
  | 'ready'
  | 'syncing'
  | 'degraded'
  | 'unavailable';

export interface ConnectivityStateRecord {
  id: 'workbench';
  isOnline: boolean;
  persistenceHealth: IndexedDbPersistenceHealth;
  schemaVersion: number;
  persistedRecordCount: number;
  pendingSyncCount: number;
  conflictSyncCount: number;
  lastOnlineAt: string | null;
  lastOfflineAt: string | null;
  lastStateChangeAt: string;
  lastPersistedAt: string;
  lastSyncedAt: string | null;
}

export interface ConnectivityStatusModel {
  connectivityLabel: 'Online' | 'Offline';
  connectivityDetail: string;
  connectivityTone: 'ok' | 'warn';
  persistenceHealth: IndexedDbPersistenceHealth;
  persistenceShortLabel: string;
  persistenceDetailLabel: string;
  persistenceTone: 'ok' | 'warn' | 'err' | 'vector' | 'neutral';
  pendingSyncCount: number;
  conflictSyncCount: number;
  persistedRecordCount: number;
  schemaVersion: number;
  lastSyncedShort: string;
  lastSyncedTitle: string;
  lastPersistedShort: string;
  storageUsageLabel: string;
  ariaLabel: string;
  tooltip: string;
}

/**
 * Resolves the most recent valid sync ISO timestamp across workspace sync state,
 * manual/gateway IndexedDB acknowledgment, and persisted IndexedDB SYNC audit logs.
 */
export function resolveLastIndexedDbSyncAt(
  lastCloudSyncAt: string | null,
  lastLocalSyncAt: string | null,
  auditLogs: AuditLogRecord[]
): string | null {
  const candidates: number[] = [];
  const pushIso = (iso: string | null | undefined) => {
    if (!iso) return;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) candidates.push(ms);
  };

  pushIso(lastCloudSyncAt);
  pushIso(lastLocalSyncAt);
  for (const log of auditLogs) {
    if (log.action === 'SYNC') {
      pushIso(log.timestamp);
    }
  }

  if (candidates.length === 0) return null;
  const newestMs = Math.max(...candidates);
  return new Date(newestMs).toISOString();
}

export function formatShortClockTime(iso: string | null | undefined, fallback = 'Not synced'): string {
  if (!iso) return fallback;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatOfflineStatusDisplay(params: {
  isOnline: boolean;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
}): OfflineStatusDisplay {
  const connectivityLabel = params.isOnline ? 'Online' : 'Offline';
  const tone = params.isOnline ? 'ok' : 'warn';

  let lastSyncedShort = 'Not synced';
  let lastSyncedTitle = 'IndexedDB data has not been synced yet.';

  if (params.lastSyncedAt) {
    const parsed = new Date(params.lastSyncedAt);
    if (!Number.isNaN(parsed.getTime())) {
      lastSyncedShort = formatShortClockTime(params.lastSyncedAt, 'Not synced');
      lastSyncedTitle = `IndexedDB last synced at ${parsed.toLocaleString()}`;
    }
  }

  return {
    connectivityLabel,
    tone,
    lastSyncedAt: params.lastSyncedAt,
    lastSyncedShort,
    lastSyncedTitle,
  };
}

/**
 * Counts all locally persisted records currently hydrated from the IndexedDB stores.
 */
export function countPersistedWorkspaceRecords(
  snapshot: Pick<
    WorkspaceSnapshot,
    | 'users'
    | 'projects'
    | 'boqItems'
    | 'boqRevisions'
    | 'measurementSheets'
    | 'mrsRates'
    | 'rateAnalyses'
    | 'tasks'
    | 'documents'
    | 'calculations'
    | 'surveyPoints'
    | 'gisLayers'
    | 'qaqcRecords'
    | 'cadRecords'
    | 'studioScenes'
    | 'contractRecords'
    | 'businessEntries'
    | 'knowledgeNotes'
    | 'automationWorkflows'
    | 'plugins'
    | 'agents'
    | 'auditLogs'
    | 'syncQueue'
  > | null
): number {
  if (!snapshot) return 0;
  return (
    snapshot.users.length +
    snapshot.projects.length +
    snapshot.boqItems.length +
    snapshot.boqRevisions.length +
    snapshot.measurementSheets.length +
    snapshot.mrsRates.length +
    snapshot.rateAnalyses.length +
    snapshot.tasks.length +
    snapshot.documents.length +
    snapshot.calculations.length +
    snapshot.surveyPoints.length +
    snapshot.gisLayers.length +
    snapshot.qaqcRecords.length +
    snapshot.cadRecords.length +
    snapshot.studioScenes.length +
    snapshot.contractRecords.length +
    snapshot.businessEntries.length +
    snapshot.knowledgeNotes.length +
    snapshot.automationWorkflows.length +
    snapshot.plugins.length +
    snapshot.agents.length +
    snapshot.auditLogs.length +
    snapshot.syncQueue.length +
    1 // app-settings record
  );
}

/**
 * Pure presentation model for the persistent top-right Connectivity & IndexedDB indicator.
 */
export function buildConnectivityStatusModel(params: {
  isOnline: boolean;
  syncingNow: boolean;
  loading: boolean;
  indexedDbSupported: boolean;
  hasSnapshot: boolean;
  hasDbError: boolean;
  schemaVersion: number;
  persistedRecordCount: number;
  pendingSyncCount: number;
  conflictSyncCount: number;
  lastSyncedAt: string | null;
  lastPersistedAt: string | null;
  storageUsageMb: number | null;
}): ConnectivityStatusModel {
  const base = formatOfflineStatusDisplay({
    isOnline: params.isOnline,
    pendingSyncCount: params.pendingSyncCount,
    lastSyncedAt: params.lastSyncedAt,
  });

  let persistenceHealth: IndexedDbPersistenceHealth;
  let persistenceShortLabel: string;
  let persistenceDetailLabel: string;
  let persistenceTone: ConnectivityStatusModel['persistenceTone'];

  if (!params.indexedDbSupported) {
    persistenceHealth = 'unavailable';
    persistenceShortLabel = 'No IDB';
    persistenceDetailLabel = 'IndexedDB Unavailable';
    persistenceTone = 'err';
  } else if (params.hasDbError && !params.hasSnapshot) {
    persistenceHealth = 'degraded';
    persistenceShortLabel = 'IDB Error';
    persistenceDetailLabel = 'IndexedDB Initialization Error';
    persistenceTone = 'err';
  } else if (params.loading && !params.hasSnapshot) {
    persistenceHealth = 'initializing';
    persistenceShortLabel = 'IDB Init';
    persistenceDetailLabel = 'Opening Local IndexedDB…';
    persistenceTone = 'neutral';
  } else if (params.syncingNow) {
    persistenceHealth = 'syncing';
    persistenceShortLabel = 'Syncing IDB';
    persistenceDetailLabel = 'Synchronizing IndexedDB Queue…';
    persistenceTone = 'vector';
  } else if (params.conflictSyncCount > 0) {
    persistenceHealth = 'degraded';
    persistenceShortLabel = `IDB · ${params.conflictSyncCount}!`;
    persistenceDetailLabel = `IndexedDB v${params.schemaVersion} (${params.conflictSyncCount} conflict${
      params.conflictSyncCount === 1 ? '' : 's'
    })`;
    persistenceTone = 'err';
  } else if (!params.isOnline) {
    persistenceHealth = 'ready';
    persistenceShortLabel = 'IndexedDB';
    persistenceDetailLabel = `IndexedDB v${params.schemaVersion} · Offline Store`;
    persistenceTone = 'warn';
  } else if (params.pendingSyncCount > 0) {
    persistenceHealth = 'ready';
    persistenceShortLabel = `IDB · ${params.pendingSyncCount}Q`;
    persistenceDetailLabel = `IndexedDB v${params.schemaVersion} (${params.pendingSyncCount} queued)`;
    persistenceTone = 'warn';
  } else {
    persistenceHealth = 'ready';
    persistenceShortLabel = 'IndexedDB';
    persistenceDetailLabel = `IndexedDB v${params.schemaVersion} Ready`;
    persistenceTone = 'ok';
  }

  const connectivityDetail = params.isOnline
    ? 'Network Connected'
    : 'Offline — Local IndexedDB Active';

  const lastPersistedShort = formatShortClockTime(params.lastPersistedAt, 'Active');
  const storageUsageLabel =
    params.storageUsageMb !== null ? `${params.storageUsageMb.toFixed(2)} MB` : 'Local Browser Quota';

  const ariaLabel = `Offline Status: ${base.connectivityLabel}, ${persistenceDetailLabel}, ${base.lastSyncedTitle}`;
  const tooltip = `${base.connectivityLabel} (${connectivityDetail}) | ${persistenceDetailLabel} · ${params.persistedRecordCount.toLocaleString('en-US')} local records · Queue: ${params.pendingSyncCount}. Click for IndexedDB persistence details.`;

  return {
    connectivityLabel: base.connectivityLabel,
    connectivityDetail,
    connectivityTone: base.tone,
    persistenceHealth,
    persistenceShortLabel,
    persistenceDetailLabel,
    persistenceTone,
    pendingSyncCount: params.pendingSyncCount,
    conflictSyncCount: params.conflictSyncCount,
    persistedRecordCount: params.persistedRecordCount,
    schemaVersion: params.schemaVersion,
    lastSyncedShort: base.lastSyncedShort,
    lastSyncedTitle: base.lastSyncedTitle,
    lastPersistedShort,
    storageUsageLabel,
    ariaLabel,
    tooltip,
  };
}
