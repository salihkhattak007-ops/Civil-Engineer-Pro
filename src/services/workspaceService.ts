import { seedInitialWorkspace } from '../db/seed';
import {
  InMemoryStorageAdapter,
  type StorageAdapter,
  type WorkspaceBackupPayload,
} from '../db/storageAdapter';
import {
  buildFinancialAnomaly,
  isValidZeroRateNsiGovernance,
  parseStrictFiniteNumber,
  type FinancialAnomalyRecord,
  type ZeroRateNSIClassification,
} from '../engineering/financialIntegrity';
import { computeCanonicalDigest } from '../engineering/forensicJsonCodec';
import {
  attachBackupIntegrity,
  BrowserOpfsFileBackend,
  buildRetainedCoalescedHistoryEntry,
  executeCrashSafeRestore,
  hydrateVerifiedImmutableSyncQueueItem,
  InMemoryDurableFileBackend,
  parseAndValidateBackupJson,
  reconcileStartupRecovery,
  validateAndUpgradeBackupPayload,
  type CrashSafeRestoreOptions,
  type DurableFileBackend,
  type StartupRecoveryOutcome,
} from './backupValidator';
import {
  sanitizeScalarMap,
  VALID_BOQ_APPROVAL_STATUSES,
  VALID_BOQ_RATE_SOURCES,
  validateAutomationWorkflowInput,
  validateBoqItemInput,
  validateBusinessEntryInput,
  validateCadInput,
  validateCalculationInput,
  validateContractInput,
  validateDocumentInput,
  validateGisLayerInput,
  validateKnowledgeNoteInput,
  validatePluginInput,
  validateQaqcInput,
  validateStudioSceneInput,
  validateSurveyPointInput,
  validateTaskInput,
} from './domainValidators';
import { evaluateAutomationWorkflow } from '../engineering/ecosystem';
import { hasPermission, validateProjectInput } from '../security/rbac';
import type {
  AgentRecord,
  AppSettingsRecord,
  AuditLogRecord,
  AutomationTrigger,
  AutomationWorkflowRecord,
  BOQItemRecord,
  BOQRevisionRecord,
  BusinessEntryKind,
  BusinessEntryRecord,
  BusinessEntryStatus,
  CadEntityKind,
  CadRecord,
  CadStatus,
  CalculationRecord,
  ContractRecord,
  ContractRecordKind,
  ContractRecordStatus,
  DocumentRecord,
  DocumentStatus,
  DocumentType,
  GisLayerRecord,
  GisLayerSourceType,
  KnowledgeCategory,
  KnowledgeNoteRecord,
  MeasurementEntry,
  MeasurementSheetRecord,
  MRSRateRecord,
  PluginManifestRecord,
  ProjectRecord,
  ProjectStatus,
  QaqcRecord,
  QaqcRecordType,
  QaqcStatus,
  ApprovalStatus,
  RateSource,
  NSILifecycleStatus,
  RateAnalysisRecord,
  RateAnalysisResourceEntry,
  RateAnalysisComponent,
  StudioSceneRecord,
  SurveyPointRecord,
  SyncQueueItem,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  UserProfile,
} from '../types/domain';
import {
  calculateBoqItemAmount,
  evaluateMeasurementEntries,
  summarizeBoqValuation,
  validateBoqCertificationEligibility,
} from '../engineering/quantitySurveying';
import {
  evaluateRateAnalysis,
  type RateAnalysisCalculationResult,
} from '../engineering/rateAnalysis';
import { roundQuantity } from '../engineering/measurementUnits';
import { computeDashboardMetrics, type DashboardMetrics } from './dashboardMetrics';

export interface WorkspaceSnapshot {
  users: UserProfile[];
  projects: ProjectRecord[];
  boqItems: BOQItemRecord[];
  boqRevisions: BOQRevisionRecord[];
  measurementSheets: MeasurementSheetRecord[];
  mrsRates: MRSRateRecord[];
  rateAnalyses: RateAnalysisRecord[];
  tasks: TaskRecord[];
  documents: DocumentRecord[];
  calculations: CalculationRecord[];
  surveyPoints: SurveyPointRecord[];
  gisLayers: GisLayerRecord[];
  qaqcRecords: QaqcRecord[];
  cadRecords: CadRecord[];
  studioScenes: StudioSceneRecord[];
  contractRecords: ContractRecord[];
  businessEntries: BusinessEntryRecord[];
  knowledgeNotes: KnowledgeNoteRecord[];
  automationWorkflows: AutomationWorkflowRecord[];
  plugins: PluginManifestRecord[];
  agents: AgentRecord[];
  auditLogs: AuditLogRecord[];
  syncQueue: SyncQueueItem[];
  settings: AppSettingsRecord;
  schemaVersion: number;
  metrics: DashboardMetrics;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export class WorkspaceRecoveryBlockedError extends Error {
  readonly code = 'WORKSPACE_RECOVERY_BLOCKED' as const;
  constructor(public readonly outcome: StartupRecoveryOutcome) {
    super(outcome.userNotice ?? 'Workspace startup blocked pending manual recovery.');
    this.name = 'WorkspaceRecoveryBlockedError';
  }
}

export class WorkspaceService {
  private readonly durableBackend: DurableFileBackend;
  private recoveryOutcome: StartupRecoveryOutcome | null = null;

  constructor(private readonly db: StorageAdapter, durableBackend?: DurableFileBackend) {
    this.durableBackend =
      durableBackend ??
      (db instanceof InMemoryStorageAdapter
        ? new InMemoryDurableFileBackend()
        : new BrowserOpfsFileBackend());
  }

  get lastRecoveryOutcome(): StartupRecoveryOutcome | null {
    return this.recoveryOutcome;
  }

  async initialize(): Promise<WorkspaceSnapshot> {
    await this.db.init();
    const recovery = await reconcileStartupRecovery(this.db, this.durableBackend);
    this.recoveryOutcome = recovery;
    if (recovery.workspaceBlocked) {
      throw new WorkspaceRecoveryBlockedError(recovery);
    }
    await seedInitialWorkspace(this.db, false, {
      skipBackfill: recovery.status !== 'CLEAN',
    });
    return this.getSnapshot();
  }

  async getSnapshot(): Promise<WorkspaceSnapshot> {
    const [
      users,
      projects,
      boqItems,
      boqRevisions,
      measurementSheets,
      mrsRates,
      rateAnalyses,
      tasks,
      documents,
      calculations,
      surveyPoints,
      gisLayers,
      qaqcRecords,
      cadRecords,
      studioScenes,
      contractRecords,
      businessEntries,
      knowledgeNotes,
      automationWorkflows,
      plugins,
      agents,
      auditLogs,
      syncQueue,
      settingsList,
      schemaVersion,
    ] = await Promise.all([
      this.db.getAll('users'),
      this.db.getAll('projects'),
      this.db.getAll('boq_items'),
      this.db.getAll('boq_revisions'),
      this.db.getAll('measurement_sheets'),
      this.db.getAll('mrs_rates'),
      this.db.getAll('rate_analyses'),
      this.db.getAll('tasks'),
      this.db.getAll('documents'),
      this.db.getAll('calculations'),
      this.db.getAll('survey_points'),
      this.db.getAll('gis_layers'),
      this.db.getAll('qaqc_records'),
      this.db.getAll('cad_records'),
      this.db.getAll('studio_scenes'),
      this.db.getAll('contract_records'),
      this.db.getAll('business_entries'),
      this.db.getAll('knowledge_notes'),
      this.db.getAll('automation_workflows'),
      this.db.getAll('plugins'),
      this.db.getAll('agents'),
      this.db.getAll('audit_logs'),
      this.db.getAll('sync_queue'),
      this.db.getAll('settings'),
      this.db.getSchemaVersion(),
    ]);

    const settings: AppSettingsRecord = settingsList[0] ?? {
      id: 'app-settings',
      theme: 'dark',
      unitSystem: 'SI',
      defaultDesignCode: 'ACI 318',
      currency: 'PKR',
      activeUserId: users[0]?.id ?? 'user-principal-01',
      activeProjectId: projects[0]?.id ?? null,
      language: 'en',
      autoSyncOnReconnect: true,
      updatedAt: new Date().toISOString(),
    };

    const metrics = computeDashboardMetrics({
      projects,
      boqItems,
      rateAnalyses,
      mrsRates,
      tasks,
      documents,
      agents,
      auditLogs,
      syncQueue,
    });

    return {
      users,
      projects,
      boqItems,
      boqRevisions,
      measurementSheets,
      mrsRates,
      rateAnalyses,
      tasks,
      documents,
      calculations,
      surveyPoints,
      gisLayers,
      qaqcRecords,
      cadRecords,
      studioScenes,
      contractRecords,
      businessEntries,
      knowledgeNotes,
      automationWorkflows,
      plugins,
      agents,
      auditLogs,
      syncQueue,
      settings,
      schemaVersion,
      metrics,
    };
  }

  private async logAudit(
    actor: UserProfile,
    action: AuditLogRecord['action'],
    entityType: string,
    entityId: string,
    summary: string
  ): Promise<void> {
    await this.db.put('audit_logs', {
      id: makeId('audit'),
      timestamp: new Date().toISOString(),
      userId: actor.id,
      userName: actor.name,
      role: actor.role,
      action,
      entityType,
      entityId,
      summary,
      syncState: 'pending',
    });
  }

  async recordAuthAudit(actor: UserProfile, summary: string): Promise<void> {
    await this.logAudit(actor, 'AUTH', 'local_auth', actor.id, summary);
  }

  private async enqueueSync(
    entityType: string,
    entityId: string,
    operation: SyncQueueItem['operation'],
    payload: unknown
  ): Promise<void> {
    const queue = await this.db.getAll('sync_queue');
    const existingPending = queue.find(
      (q) =>
        q.status === 'pending' &&
        q.entityType === entityType &&
        q.entityId === entityId
    );
    const now = new Date().toISOString();
    const { sha256: nextPayloadDigest } = await computeCanonicalDigest(payload);
    const payloadObj =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const nextVersion =
      typeof payloadObj?.version === 'number' && Number.isFinite(payloadObj.version)
        ? Math.trunc(payloadObj.version)
        : undefined;

    if (existingPending) {
      const priorEntry = await buildRetainedCoalescedHistoryEntry(
        {
          operationId: existingPending.operationId ?? existingPending.id,
          operation: existingPending.operation,
          recordedAt: existingPending.createdAt,
          baseVersion: existingPending.baseVersion,
          targetVersion: existingPending.targetVersion,
          entityType,
          payload: existingPending.payload,
        },
        {
          backend: this.durableBackend,
          syncQueueSnapshot: queue,
        }
      );

      // Local CREATE followed by local DELETE never reached cloud: transition to
      // 'cancelled_locally' (NEVER 'synced') and retain both CREATE and DELETE snapshots.
      if (existingPending.operation === 'CREATE' && operation === 'DELETE') {
        const deleteOpId = makeId('op');
        const deleteEntry = await buildRetainedCoalescedHistoryEntry(
          {
            operationId: deleteOpId,
            operation: 'DELETE',
            recordedAt: now,
            baseVersion: existingPending.targetVersion,
            targetVersion: nextVersion,
            entityType,
            payload,
          },
          {
            backend: this.durableBackend,
            syncQueueSnapshot: queue,
          }
        );
        await this.db.put('sync_queue', {
          ...existingPending,
          operation: 'DELETE',
          operationId: deleteOpId,
          payload,
          payloadDigest: nextPayloadDigest,
          targetVersion: nextVersion,
          createdAt: now,
          status: 'cancelled_locally',
          resolution: 'cancelled_local_create_delete',
          coalescedHistory: [...(existingPending.coalescedHistory ?? []), priorEntry, deleteEntry],
          errorMessage: undefined,
        });
        return;
      }

      const nextOperation: SyncQueueItem['operation'] =
        operation === 'DELETE'
          ? 'DELETE'
          : existingPending.operation === 'CREATE'
          ? 'CREATE'
          : operation;
      await this.db.put('sync_queue', {
        ...existingPending,
        operation: nextOperation,
        operationId: existingPending.operationId ?? existingPending.id,
        payload,
        payloadDigest: nextPayloadDigest,
        targetVersion: nextVersion,
        createdAt: now,
        coalescedHistory: [...(existingPending.coalescedHistory ?? []), priorEntry],
        errorMessage: undefined,
      });
      return;
    }

    const opId = makeId('op');
    await this.db.put('sync_queue', {
      id: makeId('sync'),
      operationId: opId,
      entityType,
      entityId,
      operation,
      payload,
      payloadDigest: nextPayloadDigest,
      baseVersion:
        operation === 'UPDATE' && nextVersion !== undefined
          ? Math.max(0, nextVersion - 1)
          : 0,
      targetVersion: nextVersion,
      coalescedHistory: [],
      createdAt: now,
      status: 'pending',
    });
  }

  /**
   * Returns all sync_queue records after read-time SHA-256 verification and recursive
   * deepFreeze(). Any corrupted or tampered record is transitioned to
   * `requires_manual_review` (`forensic_digest_mismatch`) so it cannot silently replay.
   */
  async getVerifiedSyncQueue(): Promise<Readonly<SyncQueueItem>[]> {
    const rawQueue = await this.db.getAll('sync_queue');
    const verified: Readonly<SyncQueueItem>[] = [];
    for (const raw of rawQueue) {
      const result = await hydrateVerifiedImmutableSyncQueueItem(raw, this.durableBackend);
      if (!result.integrityValid && raw.status !== 'requires_manual_review') {
        await this.db.put('sync_queue', structuredClone(result.item) as SyncQueueItem);
      }
      verified.push(result.item);
    }
    return verified;
  }

  async createProject(
    actor: UserProfile,
    input: {
      code: string;
      name: string;
      clientName: string;
      consultantName?: string;
      contractorName?: string;
      location: string;
      contractAmount: number;
      budget: number;
      currency: string;
      startDate: string;
      completionDate: string;
      status: ProjectStatus;
      progress: number;
      designCode: ProjectRecord['designCode'];
      unitSystem: ProjectRecord['unitSystem'];
    }
  ): Promise<ProjectRecord> {
    if (!hasPermission(actor.role, 'project:create')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create projects.`);
    }
    const validationErrors = validateProjectInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }

    const now = new Date().toISOString();
    const record: ProjectRecord = {
      id: makeId('proj'),
      code: input.code.trim(),
      name: input.name.trim(),
      clientName: input.clientName.trim() || 'Unspecified Client',
      consultantName: input.consultantName?.trim() || 'In-House Engineering',
      contractorName: input.contractorName?.trim() || 'TBD',
      location: input.location.trim() || 'Site TBD',
      contractAmount: Number(input.contractAmount),
      budget: Number(input.budget),
      currency: input.currency || 'PKR',
      startDate: input.startDate,
      completionDate: input.completionDate,
      status: input.status,
      progress: Math.min(100, Math.max(0, Number(input.progress) || 0)),
      designCode: input.designCode,
      unitSystem: input.unitSystem,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('projects', record);
    await this.enqueueSync('projects', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'project',
      record.id,
      `Created project ${record.code}: ${record.name}`
    );
    return record;
  }

  async updateProject(
    actor: UserProfile,
    projectId: string,
    input: {
      code: string;
      name: string;
      clientName: string;
      consultantName?: string;
      contractorName?: string;
      location: string;
      contractAmount: number;
      budget: number;
      currency: string;
      startDate: string;
      completionDate: string;
      status: ProjectStatus;
      progress: number;
      designCode: ProjectRecord['designCode'];
      unitSystem: ProjectRecord['unitSystem'];
    }
  ): Promise<ProjectRecord> {
    if (!hasPermission(actor.role, 'project:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot edit projects.`);
    }
    const existing = await this.db.getById('projects', projectId);
    if (!existing) {
      throw new Error(`Project '${projectId}' was not found.`);
    }
    const validationErrors = validateProjectInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }

    const now = new Date().toISOString();
    const updated: ProjectRecord = {
      ...existing,
      code: input.code.trim(),
      name: input.name.trim(),
      clientName: input.clientName.trim() || 'Unspecified Client',
      consultantName: input.consultantName?.trim() || 'In-House Engineering',
      contractorName: input.contractorName?.trim() || 'TBD',
      location: input.location.trim() || 'Site TBD',
      contractAmount: Number(input.contractAmount),
      budget: Number(input.budget),
      currency: input.currency || existing.currency || 'PKR',
      startDate: input.startDate.trim(),
      completionDate: input.completionDate.trim(),
      status: input.status,
      progress: Math.min(100, Math.max(0, Number(input.progress) || 0)),
      designCode: input.designCode,
      unitSystem: input.unitSystem,
      updatedAt: now,
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };

    await this.db.put('projects', updated);
    await this.enqueueSync('projects', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'UPDATE',
      'project',
      updated.id,
      `Updated project ${updated.code}: ${updated.name} (Consultant: ${updated.consultantName}, ${updated.startDate} → ${updated.completionDate})`
    );
    return updated;
  }

  async deleteProject(actor: UserProfile, projectId: string): Promise<void> {
    if (!hasPermission(actor.role, 'project:delete')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete projects.`);
    }
    const existing = await this.db.getById('projects', projectId);
    if (!existing) {
      throw new Error(`Project '${projectId}' was not found.`);
    }
    await this.db.delete('projects', projectId);
    await this.enqueueSync('projects', projectId, 'DELETE', { id: projectId });
    await this.logAudit(
      actor,
      'DELETE',
      'project',
      projectId,
      `Deleted project ${existing.code}: ${existing.name}`
    );
  }

  async updateProjectCoordinates(
    actor: UserProfile,
    projectId: string,
    coords: {
      lat: number;
      lng: number;
      accuracyM?: number;
      source?: 'geolocation' | 'manual' | 'gazetteer';
    }
  ): Promise<ProjectRecord> {
    if (!Number.isFinite(coords.lat) || coords.lat < -90 || coords.lat > 90) {
      throw new Error('Latitude must be a valid number between -90 and 90.');
    }
    if (!Number.isFinite(coords.lng) || coords.lng < -180 || coords.lng > 180) {
      throw new Error('Longitude must be a valid number between -180 and 180.');
    }
    const existing = await this.db.getById('projects', projectId);
    if (!existing) {
      throw new Error(`Project '${projectId}' was not found.`);
    }
    const now = new Date().toISOString();
    const updated: ProjectRecord = {
      ...existing,
      siteCoordinates: {
        lat: Math.round(coords.lat * 1_000_000) / 1_000_000,
        lng: Math.round(coords.lng * 1_000_000) / 1_000_000,
        accuracyM:
          coords.accuracyM !== undefined && Number.isFinite(coords.accuracyM)
            ? Math.round(coords.accuracyM)
            : undefined,
        pinnedAt: now,
        source: coords.source ?? 'geolocation',
      },
      updatedAt: now,
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('projects', updated);
    await this.enqueueSync('projects', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'UPDATE',
      'project',
      updated.id,
      `Pinned site coordinates for ${updated.code} (${updated.siteCoordinates!.lat.toFixed(4)}, ${updated.siteCoordinates!.lng.toFixed(4)})`
    );
    return updated;
  }

  async updateSettings(
    actor: UserProfile,
    patch: Partial<AppSettingsRecord>
  ): Promise<AppSettingsRecord> {
    const current = await this.db.getById('settings', 'app-settings');
    const next: AppSettingsRecord = {
      id: 'app-settings',
      theme: patch.theme ?? current?.theme ?? 'dark',
      unitSystem: patch.unitSystem ?? current?.unitSystem ?? 'SI',
      defaultDesignCode: patch.defaultDesignCode ?? current?.defaultDesignCode ?? 'ACI 318',
      currency: patch.currency ?? current?.currency ?? 'PKR',
      activeUserId: patch.activeUserId ?? current?.activeUserId ?? actor.id,
      activeProjectId:
        patch.activeProjectId !== undefined
          ? patch.activeProjectId
          : (current?.activeProjectId ?? null),
      language: patch.language ?? current?.language ?? 'en',
      autoSyncOnReconnect: patch.autoSyncOnReconnect ?? current?.autoSyncOnReconnect ?? true,
      updatedAt: new Date().toISOString(),
    };
    await this.db.put('settings', next);
    await this.logAudit(
      actor,
      'UPDATE',
      'settings',
      'app-settings',
      `Updated workspace settings (theme=${next.theme}, units=${next.unitSystem}, code=${next.defaultDesignCode})`
    );
    return next;
  }

  async createDocument(
    actor: UserProfile,
    input: {
      projectId: string;
      docNo: string;
      type: DocumentType;
      title: string;
      revision?: string;
      status: DocumentStatus;
      storagePath?: string;
      fileName?: string;
      mimeType?: string;
      fileSize?: number;
      downloadUrl?: string;
      syncState?: DocumentRecord['syncState'];
    }
  ): Promise<DocumentRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot register documents.`);
    }
    if (input.status === 'Approved' && !hasPermission(actor.role, 'doc:approve')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot approve documents.`);
    }
    const validationErrors = validateDocumentInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }

    const now = new Date().toISOString();
    const record: DocumentRecord = {
      id: makeId('doc'),
      projectId: input.projectId,
      docNo: input.docNo.trim(),
      type: input.type,
      title: input.title.trim(),
      revision: (input.revision ?? 'R0').trim() || 'R0',
      status: input.status,
      author: actor.name,
      storagePath: input.storagePath,
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      downloadUrl: input.downloadUrl,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: input.syncState ?? 'pending',
    };

    await this.db.put('documents', record);
    if (record.syncState !== 'synced') {
      await this.enqueueSync('documents', record.id, 'CREATE', record);
    }
    await this.logAudit(
      actor,
      'CREATE',
      'document',
      record.id,
      `Registered document ${record.docNo}: ${record.title}`
    );
    return record;
  }

  async updateDocument(
    actor: UserProfile,
    docId: string,
    patch: Partial<DocumentRecord>
  ): Promise<DocumentRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify documents.`);
    }
    if (patch.status === 'Approved' && !hasPermission(actor.role, 'doc:approve')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot approve documents.`);
    }
    const existing = await this.db.getById('documents', docId);
    if (!existing) {
      throw new Error(`Document '${docId}' was not found.`);
    }
    const next: DocumentRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      projectId: existing.projectId,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: patch.syncState ?? 'pending',
    };
    await this.db.put('documents', next);
    if (next.syncState !== 'synced') {
      await this.enqueueSync('documents', next.id, 'UPDATE', next);
    }
    await this.logAudit(
      actor,
      'UPDATE',
      'document',
      next.id,
      `Updated document ${next.docNo} (${next.revision}, ${next.status})`
    );
    return next;
  }

  async deleteDocument(actor: UserProfile, docId: string): Promise<DocumentRecord> {
    if (!hasPermission(actor.role, 'doc:approve') && !hasPermission(actor.role, 'project:delete')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete documents.`);
    }
    const existing = await this.db.getById('documents', docId);
    if (!existing) {
      throw new Error(`Document '${docId}' was not found.`);
    }
    await this.db.delete('documents', docId);
    await this.enqueueSync('documents', docId, 'DELETE', existing);
    await this.logAudit(
      actor,
      'DELETE',
      'document',
      docId,
      `Deleted document ${existing.docNo}: ${existing.title}`
    );
    return existing;
  }

  private async assertProjectExists(projectId: string): Promise<ProjectRecord> {
    if (!projectId || !projectId.trim()) {
      throw new Error('Project isolation error: projectId is required.');
    }
    const project = await this.db.getById('projects', projectId);
    if (!project) {
      throw new Error(`Project isolation error: project '${projectId}' does not exist.`);
    }
    return project;
  }

  async verifyBoqItemCertification(boqItemId: string): Promise<{
    eligible: boolean;
    amount: number;
    isRateLocked: boolean;
    reasons: string[];
  }> {
    const item = await this.db.getById('boq_items', boqItemId);
    if (!item) {
      return {
        eligible: false,
        amount: 0,
        isRateLocked: true,
        reasons: [`BOQ item '${boqItemId}' does not exist.`],
      };
    }
    const rateAnalysisRecord = item.rateAnalysisId
      ? await this.db.getById('rate_analyses', item.rateAnalysisId)
      : null;
    const mrsRecord = item.mrsRateId
      ? await this.db.getById('mrs_rates', item.mrsRateId)
      : null;

    return validateBoqCertificationEligibility(item, {
      rateAnalysisRecord: rateAnalysisRecord ?? null,
      mrsRecord: mrsRecord ?? null,
      requireLinkedRateAnalysis: item.isNSI,
      requireLinkedMrs: !item.isNSI,
      requireApprovalEvidence: true,
    });
  }

  async createBoqItem(
    actor: UserProfile,
    input: {
      projectId: string;
      itemNo: string;
      category?: string;
      description: string;
      unit: string;
      quantity: number;
      rate: number;
      chapter?: string;
      subchapter?: string;
      specification?: string;
      mrsCode?: string;
      isNSI?: boolean;
      remarks?: string;
      sourceOfRate?: RateSource;
      rateApprovalStatus?: ApprovalStatus;
      parentItemId?: string | null;
      isSubItem?: boolean;
      subItemNo?: string;
      sortOrder?: number;
    }
  ): Promise<BOQItemRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify BOQ items.`);
    }
    await this.assertProjectExists(input.projectId);

    const rawInput = input as Record<string, unknown>;
    if (
      rawInput.eligibleForCertification === true ||
      rawInput.isApprovedForCertification === true ||
      rawInput.rateApprovedBy !== undefined ||
      rawInput.rateApprovedAt !== undefined ||
      rawInput.rateAnalysisId !== undefined ||
      rawInput.rateAnalysisRevisionNo !== undefined ||
      rawInput.mrsRateId !== undefined
    ) {
      throw new Error(
        'Security violation: Certification eligibility or approval/provenance metadata cannot be supplied directly during BOQ creation.'
      );
    }

    if (input.rateApprovalStatus === 'Approved') {
      throw new Error(
        'Security violation: BOQ items cannot be created directly with Approved rate status. Use Verified MRS Lookup or Rate Analysis Approval workflow.'
      );
    }

    if (
      input.sourceOfRate === 'Verified Official MRS Rate' ||
      input.sourceOfRate === 'Approved Rate Analysis'
    ) {
      throw new Error(
        `Security violation: Rate source '${input.sourceOfRate}' cannot be asserted directly during manual BOQ creation.`
      );
    }

    const validationErrors = validateBoqItemInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }

    const qty = Number(input.quantity);
    const rate = Number(input.rate);
    const now = new Date().toISOString();
    const isNSI = Boolean(input.isNSI);
    const rateApprovalStatus: ApprovalStatus = 'Draft';
    const sourceOfRate: RateSource = isNSI
      ? input.sourceOfRate ?? 'NSI — Rate Required'
      : input.sourceOfRate ?? 'Imported — Not Verified';

    const calcResult = calculateBoqItemAmount({
      projectId: input.projectId,
      itemNo: input.itemNo,
      quantity: qty,
      rate,
      isNSI,
      rateApprovalStatus,
      sourceOfRate,
    });

    const record: BOQItemRecord = {
      id: makeId('boq'),
      projectId: input.projectId,
      itemNo: input.itemNo.trim(),
      chapter: input.chapter?.trim() || 'Chapter 00 — General',
      subchapter: input.subchapter?.trim() || '',
      category: input.category?.trim() || 'General',
      description: input.description.trim(),
      specification: input.specification?.trim() || '',
      unit: input.unit.trim(),
      quantity: qty,
      rate,
      amount: calcResult.amount,
      mrsCode: isNSI ? input.mrsCode?.trim() || 'NSI-CUSTOM' : input.mrsCode?.trim() || 'UNVERIFIED-IMPORT-REQ',
      isNSI,
      sourceOfRate,
      rateApprovalStatus,
      rateAnalysisId: null,
      rateAnalysisRevisionNo: null,
      rateApprovedBy: null,
      rateApprovedAt: null,
      isRateLocked: calcResult.isRateLocked,
      eligibleForCertification: calcResult.isApprovedForCertification,
      parentItemId: input.parentItemId ?? null,
      isSubItem: Boolean(input.isSubItem),
      subItemNo: input.subItemNo?.trim() || '',
      sortOrder: input.sortOrder ?? 10,
      revision: 0,
      remarks: input.remarks?.trim() || '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('boq_items', record);
    await this.enqueueSync('boq_items', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'boq_item',
      record.id,
      `Added BOQ item ${record.itemNo} (${record.isNSI ? 'NSI' : record.mrsCode})`
    );
    return record;
  }

  async importBoqItemsBatch(
    actor: UserProfile,
    input: {
      projectId: string;
      sourceLabel: string;
      items: Array<{
        itemNo: string;
        category?: string;
        chapter?: string;
        description: string;
        unit: string;
        quantity: number;
        rate: number;
        isNSI?: boolean;
        mrsCode?: string;
        remarks?: string;
      }>;
    }
  ): Promise<BOQItemRecord[]> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify BOQ items.`);
    }
    await this.assertProjectExists(input.projectId);
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new Error('At least one valid BOQ line item is required for import.');
    }

    const existingForProject = (await this.db.getAll('boq_items')).filter(
      (b) => b.projectId === input.projectId
    );
    let nextSortOrder =
      existingForProject.reduce((max, b) => Math.max(max, b.sortOrder ?? 0), 0) + 10;

    const now = new Date().toISOString();
    const created: BOQItemRecord[] = [];

    for (let idx = 0; idx < input.items.length; idx++) {
      const raw = input.items[idx];
      const isNSI = raw.isNSI !== undefined ? Boolean(raw.isNSI) : true;
      const itemNo = raw.itemNo.trim() || `${existingForProject.length + idx + 1}.01`;
      const mrsCode = isNSI
        ? raw.mrsCode?.trim() || `NSI-IMP-${String(idx + 1).padStart(2, '0')}`
        : raw.mrsCode?.trim() || 'UNVERIFIED-IMPORT-REQ';
      const qty = Number(raw.quantity);
      const rate = Number(raw.rate);

      const validationErrors = validateBoqItemInput({
        projectId: input.projectId,
        itemNo,
        description: raw.description,
        unit: raw.unit,
        quantity: qty,
        rate,
        isNSI,
        mrsCode,
      });
      if (validationErrors.length > 0) {
        throw new Error(`Row ${idx + 1} (${itemNo}): ${validationErrors.join(' ')}`);
      }

      const rateApprovalStatus: ApprovalStatus = 'Draft';
      const sourceOfRate: RateSource = isNSI ? 'NSI — Rate Required' : 'Imported — Not Verified';

      const calcResult = calculateBoqItemAmount({
        projectId: input.projectId,
        itemNo,
        quantity: qty,
        rate,
        isNSI,
        rateApprovalStatus,
        sourceOfRate,
      });

      const record: BOQItemRecord = {
        id: makeId('boq'),
        projectId: input.projectId,
        itemNo,
        chapter: raw.chapter?.trim() || raw.category?.trim() || 'Chapter 00 — General',
        subchapter: '',
        category: raw.category?.trim() || 'General Works',
        description: raw.description.trim(),
        specification: '',
        unit: raw.unit.trim(),
        quantity: qty,
        rate,
        amount: calcResult.amount,
        mrsCode,
        isNSI,
        sourceOfRate,
        rateApprovalStatus,
        rateAnalysisId: null,
        rateAnalysisRevisionNo: null,
        rateApprovedBy: null,
        rateApprovedAt: null,
        isRateLocked: calcResult.isRateLocked,
        eligibleForCertification: calcResult.isApprovedForCertification,
        parentItemId: null,
        isSubItem: false,
        subItemNo: '',
        sortOrder: nextSortOrder,
        revision: 0,
        remarks: raw.remarks?.trim() || `Imported from ${input.sourceLabel}`,
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'pending',
      };

      nextSortOrder += 10;
      await this.db.put('boq_items', record);
      await this.enqueueSync('boq_items', record.id, 'CREATE', record);
      created.push(record);
    }

    await this.logAudit(
      actor,
      'CREATE',
      'boq_item',
      input.projectId,
      `Imported ${created.length} BOQ item(s) from ${input.sourceLabel} (all rates locked pending verification)`
    );

    return created;
  }

  async updateBoqItem(
    actor: UserProfile,
    itemId: string,
    patch: Partial<Omit<BOQItemRecord, 'id' | 'projectId' | 'createdAt' | 'version'>>
  ): Promise<BOQItemRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify BOQ items.`);
    }
    const existing = await this.db.getById('boq_items', itemId);
    if (!existing) {
      throw new Error(`BOQ item '${itemId}' was not found.`);
    }
    await this.assertProjectExists(existing.projectId);

    const rawPatch = patch as Record<string, unknown>;
    if (rawPatch.projectId !== undefined && rawPatch.projectId !== existing.projectId) {
      throw new Error('Project isolation error: Cannot reassign a BOQ item to a different project.');
    }
    if (
      rawPatch.eligibleForCertification === true ||
      rawPatch.isApprovedForCertification === true ||
      rawPatch.rateApprovedBy !== undefined ||
      rawPatch.rateApprovedAt !== undefined
    ) {
      throw new Error(
        'Security violation: Certification eligibility or rate approval metadata cannot be overridden directly via updateBoqItem().'
      );
    }

    const qty = patch.quantity !== undefined ? Number(patch.quantity) : existing.quantity;
    if (!Number.isFinite(qty) || qty < 0) {
      throw new Error('Invalid BOQ quantity: must be a finite non-negative number.');
    }

    const rate = patch.rate !== undefined ? Number(patch.rate) : existing.rate;
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error('Invalid BOQ rate: must be a finite non-negative number.');
    }

    const isNSI = patch.isNSI !== undefined ? Boolean(patch.isNSI) : existing.isNSI;
    const rateChanged = patch.rate !== undefined && Math.abs(rate - existing.rate) > 1e-6;
    const nsiToggled = patch.isNSI !== undefined && isNSI !== existing.isNSI;
    const analysisLinkChanged =
      patch.rateAnalysisId !== undefined && (patch.rateAnalysisId ?? null) !== (existing.rateAnalysisId ?? null);
    const analysisRevChanged =
      patch.rateAnalysisRevisionNo !== undefined &&
      (patch.rateAnalysisRevisionNo ?? null) !== (existing.rateAnalysisRevisionNo ?? null);
    const mrsRateIdChanged =
      patch.mrsRateId !== undefined && (patch.mrsRateId ?? null) !== (existing.mrsRateId ?? null);
    const mrsEditionChanged =
      patch.mrsEdition !== undefined && (patch.mrsEdition ?? '') !== (existing.mrsEdition ?? '');
    const mrsDistrictChanged =
      patch.mrsDistrict !== undefined && (patch.mrsDistrict ?? '') !== (existing.mrsDistrict ?? '');
    const mrsSourceDocChanged =
      patch.mrsSourceDocument !== undefined &&
      (patch.mrsSourceDocument ?? '') !== (existing.mrsSourceDocument ?? '');
    const mrsPageRefChanged =
      patch.mrsPageReference !== undefined &&
      (patch.mrsPageReference ?? '') !== (existing.mrsPageReference ?? '');
    const mrsCodeChanged =
      patch.mrsCode !== undefined && patch.mrsCode.trim() !== (existing.mrsCode ?? '').trim();

    const mrsProvenanceChanged =
      mrsRateIdChanged ||
      mrsEditionChanged ||
      mrsDistrictChanged ||
      mrsSourceDocChanged ||
      mrsPageRefChanged ||
      mrsCodeChanged;
    const provenanceChanged =
      rateChanged || nsiToggled || analysisLinkChanged || analysisRevChanged || mrsProvenanceChanged;

    if (
      patch.rateApprovalStatus === 'Approved' &&
      (existing.rateApprovalStatus !== 'Approved' || provenanceChanged)
    ) {
      throw new Error(
        'Security violation: Cannot directly transition or retain Approved rate status via updateBoqItem().'
      );
    }

    if (
      (patch.sourceOfRate === 'Approved Rate Analysis' &&
        (existing.sourceOfRate !== 'Approved Rate Analysis' || provenanceChanged)) ||
      (patch.sourceOfRate === 'Verified Official MRS Rate' &&
        (existing.sourceOfRate !== 'Verified Official MRS Rate' || provenanceChanged))
    ) {
      throw new Error(
        `Security violation: Cannot forge rate source '${patch.sourceOfRate}' via updateBoqItem().`
      );
    }

    let nextRateApprovalStatus: ApprovalStatus =
      patch.rateApprovalStatus ?? existing.rateApprovalStatus ?? 'Draft';
    let nextSourceOfRate: RateSource =
      patch.sourceOfRate ?? existing.sourceOfRate ?? (isNSI ? 'NSI — Rate Required' : 'Imported — Not Verified');
    let nextRateAnalysisId =
      patch.rateAnalysisId !== undefined ? patch.rateAnalysisId : existing.rateAnalysisId ?? null;
    let nextRateAnalysisRevisionNo =
      patch.rateAnalysisRevisionNo !== undefined
        ? patch.rateAnalysisRevisionNo
        : existing.rateAnalysisRevisionNo ?? null;
    let nextApprovedBy = existing.rateApprovedBy ?? null;
    let nextApprovedAt = existing.rateApprovedAt ?? null;

    let nextMrsRateId = patch.mrsRateId !== undefined ? patch.mrsRateId : existing.mrsRateId ?? null;
    let nextMrsEdition = patch.mrsEdition !== undefined ? patch.mrsEdition : existing.mrsEdition;
    let nextMrsDistrict = patch.mrsDistrict !== undefined ? patch.mrsDistrict : existing.mrsDistrict;
    let nextMrsSourceDocument =
      patch.mrsSourceDocument !== undefined ? patch.mrsSourceDocument : existing.mrsSourceDocument;
    let nextMrsPageReference =
      patch.mrsPageReference !== undefined ? patch.mrsPageReference : existing.mrsPageReference;
    const nextMrsCode = patch.mrsCode !== undefined ? patch.mrsCode.trim() : existing.mrsCode;

    // Any direct edit to rate, NSI classification, rate analysis link, or MRS provenance clears prior rate approval.
    if (provenanceChanged) {
      nextRateApprovalStatus =
        patch.rateApprovalStatus && patch.rateApprovalStatus !== 'Approved'
          ? patch.rateApprovalStatus
          : 'Draft';
      nextSourceOfRate =
        patch.sourceOfRate &&
        patch.sourceOfRate !== 'Approved Rate Analysis' &&
        patch.sourceOfRate !== 'Verified Official MRS Rate'
          ? patch.sourceOfRate
          : isNSI
          ? 'NSI — Rate Required'
          : 'User Entered';
      if (nsiToggled && !isNSI) {
        nextRateAnalysisId = null;
      }
      if (nsiToggled && isNSI) {
        nextMrsRateId = null;
        nextMrsEdition = undefined;
        nextMrsDistrict = undefined;
        nextMrsSourceDocument = undefined;
        nextMrsPageReference = undefined;
      }
      nextRateAnalysisRevisionNo = null;
      nextApprovedBy = null;
      nextApprovedAt = null;
    }

    const linkedRa = nextRateAnalysisId
      ? await this.db.getById('rate_analyses', nextRateAnalysisId)
      : null;
    const linkedMrs = nextMrsRateId
      ? await this.db.getById('mrs_rates', nextMrsRateId)
      : null;

    const eligibility = validateBoqCertificationEligibility(
      {
        id: existing.id,
        projectId: existing.projectId,
        itemNo: patch.itemNo ?? existing.itemNo,
        quantity: qty,
        rate,
        isNSI,
        rateApprovalStatus: nextRateApprovalStatus,
        sourceOfRate: nextSourceOfRate,
        rateAnalysisId: nextRateAnalysisId,
        rateAnalysisRevisionNo: nextRateAnalysisRevisionNo,
        mrsRateId: nextMrsRateId,
        mrsEdition: nextMrsEdition,
        mrsDistrict: nextMrsDistrict,
        mrsSourceDocument: nextMrsSourceDocument,
        mrsPageReference: nextMrsPageReference,
        mrsCode: nextMrsCode,
      },
      {
        rateAnalysisRecord: linkedRa ?? null,
        mrsRecord: linkedMrs ?? null,
        requireLinkedRateAnalysis: isNSI,
        requireLinkedMrs: !isNSI,
        requireApprovalEvidence: true,
      }
    );

    const finalApprovalStatus: ApprovalStatus = eligibility.eligible
      ? 'Approved'
      : nextRateApprovalStatus === 'Approved'
      ? 'Draft'
      : nextRateApprovalStatus;
    const defaultUnverifiedSource: RateSource = isNSI ? 'NSI — Rate Required' : 'Imported — Not Verified';
    const finalSourceOfRate: RateSource = eligibility.eligible
      ? nextSourceOfRate
      : nextSourceOfRate === 'Approved Rate Analysis' || nextSourceOfRate === 'Verified Official MRS Rate'
      ? defaultUnverifiedSource
      : nextSourceOfRate;

    const updated: BOQItemRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      projectId: existing.projectId,
      quantity: qty,
      rate,
      amount: eligibility.eligible ? eligibility.amount : 0,
      mrsCode: nextMrsCode,
      isNSI,
      rateApprovalStatus: finalApprovalStatus,
      sourceOfRate: finalSourceOfRate,
      rateAnalysisId: nextRateAnalysisId,
      rateAnalysisRevisionNo: eligibility.eligible ? nextRateAnalysisRevisionNo : null,
      rateApprovedBy: eligibility.eligible ? nextApprovedBy : null,
      rateApprovedAt: eligibility.eligible ? nextApprovedAt : null,
      mrsRateId: nextMrsRateId,
      mrsEdition: nextMrsEdition,
      mrsDistrict: nextMrsDistrict,
      mrsSourceDocument: nextMrsSourceDocument,
      mrsPageReference: nextMrsPageReference,
      isRateLocked: eligibility.isRateLocked,
      eligibleForCertification: eligibility.eligible,
      updatedAt: new Date().toISOString(),
      version: existing.version + 1,
      syncState: 'pending',
    };

    await this.db.put('boq_items', updated);
    await this.enqueueSync('boq_items', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'UPDATE',
      'boq_item',
      updated.id,
      `Updated BOQ item ${updated.itemNo} (rev v${updated.version})`
    );
    return updated;
  }

  async reorderBoqItems(
    actor: UserProfile,
    projectId: string,
    orderedItemIds: string[]
  ): Promise<void> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot reorder BOQ items.`);
    }
    const now = new Date().toISOString();
    for (let i = 0; i < orderedItemIds.length; i++) {
      const id = orderedItemIds[i];
      const item = await this.db.getById('boq_items', id);
      if (item && item.projectId === projectId) {
        const updated: BOQItemRecord = {
          ...item,
          sortOrder: (i + 1) * 10,
          updatedAt: now,
          version: item.version + 1,
          syncState: 'pending',
        };
        await this.db.put('boq_items', updated);
        await this.enqueueSync('boq_items', updated.id, 'UPDATE', updated);
      }
    }
    await this.logAudit(
      actor,
      'UPDATE',
      'boq_items',
      projectId,
      `Reordered ${orderedItemIds.length} BOQ items in project ${projectId}`
    );
  }

  async createBoqRevision(
    actor: UserProfile,
    projectId: string,
    revisionLabel: string,
    title: string,
    changesSummary: string
  ): Promise<BOQRevisionRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create BOQ revisions.`);
    }
    const allItems = await this.db.getAll('boq_items');
    const projectItems = allItems.filter((i) => i.projectId === projectId);
    const existingRevs = (await this.db.getAll('boq_revisions')).filter((r) => r.projectId === projectId);
    const nextRevNo = existingRevs.length;

    const [allRates, allMrs] = await Promise.all([
      this.db.getAll('rate_analyses'),
      this.db.getAll('mrs_rates'),
    ]);
    const valuation = summarizeBoqValuation(projectItems, {
      rateAnalyses: allRates.filter((r) => r.projectId === projectId),
      mrsRates: allMrs,
      requireLinkedRateAnalysis: true,
      requireLinkedMrs: true,
      requireApprovalEvidence: true,
    });

    const now = new Date().toISOString();
    const revRecord: BOQRevisionRecord = {
      id: makeId('rev'),
      projectId,
      revisionNo: nextRevNo,
      revisionLabel: revisionLabel.trim() || `R${nextRevNo}`,
      title: title.trim() || `BOQ Revision ${nextRevNo}`,
      description: changesSummary.trim(),
      createdBy: `${actor.name} (${actor.role})`,
      totalValue: valuation.rawBoqAmount,
      approvedValue: valuation.certifiedBoqAmount,
      unapprovedNsiValue: valuation.lockedBoqAmount,
      itemCount: projectItems.length,
      changesSummary: changesSummary.trim() || 'BOQ revision milestone snapshot.',
      itemsSnapshot: projectItems,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('boq_revisions', revRecord);
    await this.enqueueSync('boq_revisions', revRecord.id, 'CREATE', revRecord);
    await this.logAudit(
      actor,
      'CREATE',
      'boq_revision',
      revRecord.id,
      `Created BOQ Revision ${revRecord.revisionLabel} for project ${projectId}`
    );
    return revRecord;
  }

  async createMeasurementSheet(
    actor: UserProfile,
    input: {
      projectId: string;
      boqItemId: string;
      sheetNo: string;
      title: string;
      unit: string;
      entries: MeasurementEntry[];
      notes?: string;
    }
  ): Promise<MeasurementSheetRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify measurement sheets.`);
    }
    const evalResult = evaluateMeasurementEntries(input.entries);
    const now = new Date().toISOString();

    const record: MeasurementSheetRecord = {
      id: makeId('ms'),
      projectId: input.projectId,
      boqItemId: input.boqItemId,
      sheetNo: input.sheetNo.trim(),
      title: input.title.trim(),
      unit: input.unit.trim(),
      entries: input.entries,
      grossQuantity: evalResult.grossQuantity,
      deductionQuantity: evalResult.deductionQuantity,
      netQuantity: evalResult.netQuantity,
      status: 'Draft',
      notes: input.notes?.trim() || '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('measurement_sheets', record);
    await this.enqueueSync('measurement_sheets', record.id, 'CREATE', record);
    const boqItem = await this.db.getById('boq_items', input.boqItemId);
    if (boqItem && boqItem.projectId === input.projectId) {
      const updatedBoq: BOQItemRecord = {
        ...boqItem,
        linkedMeasurementSheetId: record.id,
        updatedAt: now,
        version: boqItem.version + 1,
        syncState: 'pending',
      };
      await this.db.put('boq_items', updatedBoq);
      await this.enqueueSync('boq_items', updatedBoq.id, 'UPDATE', updatedBoq);
    }

    await this.logAudit(
      actor,
      'CREATE',
      'measurement_sheet',
      record.id,
      `Created Measurement Sheet ${record.sheetNo} (Net: ${record.netQuantity} ${record.unit})`
    );
    return record;
  }

  async updateMeasurementSheet(
    actor: UserProfile,
    sheetId: string,
    patch: {
      sheetNo?: string;
      title?: string;
      entries?: MeasurementEntry[];
      notes?: string;
      status?: 'Draft' | 'Verified' | 'Incorporated';
    }
  ): Promise<MeasurementSheetRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify measurement sheets.`);
    }
    const existing = await this.db.getById('measurement_sheets', sheetId);
    if (!existing) {
      throw new Error(`Measurement sheet '${sheetId}' not found.`);
    }
    await this.assertProjectExists(existing.projectId);

    const entries = patch.entries ?? existing.entries;
    const evalResult = evaluateMeasurementEntries(entries);
    const now = new Date().toISOString();

    const updated: MeasurementSheetRecord = {
      ...existing,
      sheetNo: patch.sheetNo ?? existing.sheetNo,
      title: patch.title ?? existing.title,
      entries,
      grossQuantity: evalResult.grossQuantity,
      deductionQuantity: evalResult.deductionQuantity,
      netQuantity: evalResult.netQuantity,
      status: patch.status ?? existing.status,
      notes: patch.notes ?? existing.notes,
      updatedAt: now,
      version: existing.version + 1,
      syncState: 'pending',
    };

    await this.db.put('measurement_sheets', updated);
    await this.enqueueSync('measurement_sheets', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'UPDATE',
      'measurement_sheet',
      updated.id,
      `Updated Measurement Sheet ${updated.sheetNo} (Net: ${updated.netQuantity} ${updated.unit})`
    );
    return updated;
  }

  async deleteMeasurementSheet(actor: UserProfile, sheetId: string): Promise<MeasurementSheetRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete measurement sheets.`);
    }
    const existing = await this.db.getById('measurement_sheets', sheetId);
    if (!existing) {
      throw new Error(`Measurement sheet '${sheetId}' not found.`);
    }
    await this.db.delete('measurement_sheets', sheetId);
    await this.enqueueSync('measurement_sheets', sheetId, 'DELETE', existing);
    const boqItem = await this.db.getById('boq_items', existing.boqItemId);
    if (boqItem && boqItem.linkedMeasurementSheetId === sheetId) {
      const updatedBoq: BOQItemRecord = {
        ...boqItem,
        linkedMeasurementSheetId: null,
        updatedAt: new Date().toISOString(),
        version: boqItem.version + 1,
        syncState: 'pending',
      };
      await this.db.put('boq_items', updatedBoq);
      await this.enqueueSync('boq_items', updatedBoq.id, 'UPDATE', updatedBoq);
    }
    await this.logAudit(
      actor,
      'DELETE',
      'measurement_sheet',
      sheetId,
      `Deleted Measurement Sheet ${existing.sheetNo}`
    );
    return existing;
  }

  async syncMeasurementToBoq(
    actor: UserProfile,
    sheetId: string
  ): Promise<{ boqItem: BOQItemRecord; sheet: MeasurementSheetRecord }> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot sync measurement sheets.`);
    }
    const sheet = await this.db.getById('measurement_sheets', sheetId);
    if (!sheet) throw new Error(`Measurement sheet '${sheetId}' not found.`);
    const boqItem = await this.db.getById('boq_items', sheet.boqItemId);
    if (!boqItem) throw new Error(`Linked BOQ item '${sheet.boqItemId}' not found.`);

    const now = new Date().toISOString();
    const updatedBoq = await this.updateBoqItem(actor, boqItem.id, {
      quantity: sheet.netQuantity,
      linkedMeasurementSheetId: sheet.id,
    });

    const updatedSheet: MeasurementSheetRecord = {
      ...sheet,
      status: 'Incorporated',
      lastSyncedToBoqAt: now,
      updatedAt: now,
      version: sheet.version + 1,
      syncState: 'pending',
    };
    await this.db.put('measurement_sheets', updatedSheet);
    await this.enqueueSync('measurement_sheets', updatedSheet.id, 'UPDATE', updatedSheet);

    await this.logAudit(
      actor,
      'UPDATE',
      'boq_item',
      updatedBoq.id,
      `Incorporated takeoff quantity ${sheet.netQuantity} ${sheet.unit} from sheet ${sheet.sheetNo}`
    );

    return { boqItem: updatedBoq, sheet: updatedSheet };
  }

  async deleteBoqItem(actor: UserProfile, itemId: string): Promise<BOQItemRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete BOQ items.`);
    }
    const existing = await this.db.getById('boq_items', itemId);
    if (!existing) {
      throw new Error(`BOQ item '${itemId}' was not found.`);
    }

    const isCertifiedOrVerified =
      existing.rateApprovalStatus === 'Approved' ||
      existing.eligibleForCertification === true ||
      existing.sourceOfRate === 'Approved Rate Analysis' ||
      existing.sourceOfRate === 'Verified Official MRS Rate';
    if (isCertifiedOrVerified && !hasPermission(actor.role, 'rate_analysis:approve')) {
      throw new Error(
        `Permission denied: deleting certified/approved BOQ item '${existing.itemNo}' requires 'rate_analysis:approve' authority.`
      );
    }

    const [allRateAnalyses, allMeasurementSheets] = await Promise.all([
      this.db.getAll('rate_analyses'),
      this.db.getAll('measurement_sheets'),
    ]);
    const activeLinkedRa = allRateAnalyses.find(
      (ra) =>
        ra.boqItemId === itemId &&
        ra.lifecycleStatus !== 'Rejected' &&
        ra.lifecycleStatus !== 'Superseded'
    );
    if (activeLinkedRa) {
      throw new Error(
        `Referential integrity violation: BOQ item '${existing.itemNo}' is linked to active/approved Rate Analysis '${activeLinkedRa.id}' (${activeLinkedRa.lifecycleStatus}) and cannot be deleted.`
      );
    }
    const linkedSheet = allMeasurementSheets.find((sheet) => sheet.boqItemId === itemId);
    if (linkedSheet) {
      throw new Error(
        `Referential integrity violation: BOQ item '${existing.itemNo}' is referenced by Measurement Sheet '${linkedSheet.sheetNo}' and cannot be deleted.`
      );
    }

    await this.db.delete('boq_items', itemId);
    await this.enqueueSync('boq_items', itemId, 'DELETE', {
      id: itemId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'boq_item',
      itemId,
      `Removed BOQ item ${existing.itemNo}`
    );
    return existing;
  }

  async createCalculation(
    actor: UserProfile,
    input: {
      projectId: string;
      module: CalculationRecord['module'];
      title: string;
      code: string;
      inputs: Record<string, number | string>;
      results: Record<string, number | string>;
      status: CalculationRecord['status'];
    }
  ): Promise<CalculationRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot save calculations.`);
    }
    const validationErrors = validateCalculationInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: CalculationRecord = {
      id: makeId('calc'),
      projectId: input.projectId,
      module: input.module,
      title: input.title.trim(),
      code: input.code.trim(),
      inputs: sanitizeScalarMap(input.inputs),
      results: sanitizeScalarMap(input.results),
      status: input.status,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('calculations', record);
    await this.enqueueSync('calculations', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'calculation',
      record.id,
      `Saved ${record.module} calculation: ${record.title}`
    );
    return record;
  }

  async deleteCalculation(actor: UserProfile, calcId: string): Promise<CalculationRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete calculations.`);
    }
    const existing = await this.db.getById('calculations', calcId);
    if (!existing) {
      throw new Error(`Calculation '${calcId}' was not found.`);
    }
    await this.db.delete('calculations', calcId);
    await this.enqueueSync('calculations', calcId, 'DELETE', {
      id: calcId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'calculation',
      calcId,
      `Deleted calculation ${existing.title}`
    );
    return existing;
  }

  async createSurveyPoint(
    actor: UserProfile,
    input: {
      projectId: string;
      pointNo: string;
      easting: number;
      northing: number;
      elevation: number;
      code?: string;
      description?: string;
      datum?: string;
    }
  ): Promise<SurveyPointRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot save survey points.`);
    }
    const validationErrors = validateSurveyPointInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: SurveyPointRecord = {
      id: makeId('pt'),
      projectId: input.projectId,
      pointNo: input.pointNo.trim(),
      easting: Number(input.easting),
      northing: Number(input.northing),
      elevation: Number(input.elevation),
      code: input.code?.trim() || 'CP',
      description: input.description?.trim() || 'Survey Control Point',
      datum: input.datum?.trim() || 'WGS84 / UTM',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('survey_points', record);
    await this.enqueueSync('survey_points', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'survey_point',
      record.id,
      `Recorded survey control point ${record.pointNo} (E:${record.easting}, N:${record.northing})`
    );
    return record;
  }

  async deleteSurveyPoint(actor: UserProfile, pointId: string): Promise<SurveyPointRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete survey points.`);
    }
    const existing = await this.db.getById('survey_points', pointId);
    if (!existing) {
      throw new Error(`Survey point '${pointId}' was not found.`);
    }
    await this.db.delete('survey_points', pointId);
    await this.enqueueSync('survey_points', pointId, 'DELETE', {
      id: pointId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'survey_point',
      pointId,
      `Deleted survey point ${existing.pointNo}`
    );
    return existing;
  }

  async createTask(
    actor: UserProfile,
    input: {
      projectId: string;
      activityCode?: string;
      title: string;
      discipline?: string;
      dueDate?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      assignee?: string;
      progress?: number;
      startOffsetDays?: number;
      durationDays?: number;
      plannedStartDate?: string;
      plannedDurationDays?: number;
      plannedFinishDate?: string;
      actualStartDate?: string;
      actualDurationDays?: number;
      actualFinishDate?: string;
      predecessorIds?: string[];
      plannedValue?: number;
      actualCost?: number;
    }
  ): Promise<TaskRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create schedule tasks.`);
    }
    const validationErrors = validateTaskInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }

    const parentProject = await this.db.getById('projects', input.projectId);
    const existingTasks = (await this.db.getAll('tasks')).filter(
      (t) => t.projectId === input.projectId
    );
    const now = new Date().toISOString();
    const todayIso = now.slice(0, 10);

    const plannedDurationDays = Math.max(
      1,
      Math.trunc(Number(input.plannedDurationDays ?? input.durationDays ?? 5) || 5)
    );
    const startOffsetDays = Math.max(0, Math.trunc(Number(input.startOffsetDays ?? 0) || 0));

    const baseProjectStart = parentProject?.startDate?.trim() || todayIso;
    const baseStartMs = Date.parse(`${baseProjectStart}T00:00:00Z`);
    const offsetStartIso = Number.isFinite(baseStartMs)
      ? new Date(baseStartMs + startOffsetDays * 86_400_000).toISOString().slice(0, 10)
      : todayIso;

    const plannedStartDate = input.plannedStartDate?.trim() || offsetStartIso;
    const pStartMs = Date.parse(`${plannedStartDate}T00:00:00Z`);
    const computedPlannedFinish = Number.isFinite(pStartMs)
      ? new Date(pStartMs + plannedDurationDays * 86_400_000).toISOString().slice(0, 10)
      : new Date(Date.now() + plannedDurationDays * 86_400_000).toISOString().slice(0, 10);
    const plannedFinishDate = input.plannedFinishDate?.trim() || computedPlannedFinish;

    const actualStartDate = input.actualStartDate?.trim() || '';
    const actualDurationDays = actualStartDate
      ? Math.max(0, Math.trunc(Number(input.actualDurationDays ?? 0) || 0))
      : 0;
    const aStartMs = actualStartDate ? Date.parse(`${actualStartDate}T00:00:00Z`) : NaN;
    const computedActualFinish =
      actualStartDate && actualDurationDays > 0 && Number.isFinite(aStartMs)
        ? new Date(aStartMs + actualDurationDays * 86_400_000).toISOString().slice(0, 10)
        : '';
    const actualFinishDate =
      input.actualFinishDate?.trim() || computedActualFinish;

    const progress = Math.min(100, Math.max(0, Number(input.progress ?? 0) || 0));
    const resolvedStatus: TaskStatus =
      input.status ??
      (progress >= 100 ? 'Completed' : progress > 0 || actualStartDate ? 'In Progress' : 'Pending');

    const activityCode =
      input.activityCode?.trim() || `A${1000 + (existingTasks.length + 1) * 10}`;

    const record: TaskRecord = {
      id: makeId('task'),
      projectId: input.projectId,
      activityCode,
      title: input.title.trim(),
      discipline: input.discipline?.trim() || 'Construction Management',
      dueDate: input.dueDate?.trim() || plannedFinishDate,
      status: resolvedStatus,
      priority: input.priority ?? 'Medium',
      assignee: input.assignee?.trim() || actor.name,
      progress,
      startOffsetDays,
      durationDays: plannedDurationDays,
      plannedStartDate,
      plannedDurationDays,
      plannedFinishDate,
      actualStartDate,
      actualDurationDays,
      actualFinishDate,
      predecessorIds: Array.isArray(input.predecessorIds) ? input.predecessorIds.slice(0, 10) : [],
      plannedValue: Math.max(0, Number(input.plannedValue ?? 0) || 0),
      actualCost: Math.max(0, Number(input.actualCost ?? 0) || 0),
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('tasks', record);
    await this.enqueueSync('tasks', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'task',
      record.id,
      `Created CPM schedule activity '${record.activityCode} — ${record.title}' (${record.plannedStartDate} → ${record.plannedFinishDate}, ${record.plannedDurationDays}d)`
    );
    return record;
  }

  async updateTask(
    actor: UserProfile,
    taskId: string,
    patch: Partial<TaskRecord>
  ): Promise<TaskRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot update schedule tasks.`);
    }
    const existing = await this.db.getById('tasks', taskId);
    if (!existing) {
      throw new Error(`Task '${taskId}' was not found.`);
    }

    const merged: TaskRecord = {
      ...existing,
      ...patch,
    };

    const plannedDurationDays = Math.max(
      1,
      Math.trunc(Number(merged.plannedDurationDays ?? merged.durationDays ?? 5) || 5)
    );
    const plannedStartDate = (merged.plannedStartDate ?? '').trim();
    const pStartMs = plannedStartDate ? Date.parse(`${plannedStartDate}T00:00:00Z`) : NaN;
    const plannedFinishDate =
      plannedStartDate && Number.isFinite(pStartMs)
        ? new Date(pStartMs + plannedDurationDays * 86_400_000).toISOString().slice(0, 10)
        : merged.plannedFinishDate ?? existing.dueDate;

    const actualStartDate = (merged.actualStartDate ?? '').trim();
    const actualDurationDays = actualStartDate
      ? Math.max(0, Math.trunc(Number(merged.actualDurationDays ?? 0) || 0))
      : 0;
    const aStartMs = actualStartDate ? Date.parse(`${actualStartDate}T00:00:00Z`) : NaN;
    const actualFinishDate =
      actualStartDate && actualDurationDays > 0 && Number.isFinite(aStartMs)
        ? new Date(aStartMs + actualDurationDays * 86_400_000).toISOString().slice(0, 10)
        : '';

    const next: TaskRecord = {
      ...merged,
      id: existing.id,
      projectId: existing.projectId,
      durationDays: plannedDurationDays,
      plannedStartDate: plannedStartDate || existing.plannedStartDate,
      plannedDurationDays,
      plannedFinishDate,
      dueDate: plannedFinishDate || merged.dueDate || existing.dueDate,
      actualStartDate,
      actualDurationDays,
      actualFinishDate,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('tasks', next);
    await this.enqueueSync('tasks', next.id, 'UPDATE', next);
    await this.logAudit(
      actor,
      'UPDATE',
      'task',
      next.id,
      `Updated schedule task '${next.title}' (${next.status}, ${next.progress}%)`
    );
    return next;
  }

  async deleteTask(actor: UserProfile, taskId: string): Promise<TaskRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete schedule tasks.`);
    }
    const existing = await this.db.getById('tasks', taskId);
    if (!existing) {
      throw new Error(`Task '${taskId}' was not found.`);
    }
    await this.db.delete('tasks', taskId);
    await this.enqueueSync('tasks', taskId, 'DELETE', {
      id: taskId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'task',
      taskId,
      `Deleted schedule task '${existing.title}'`
    );
    return existing;
  }

  async importTasksBatch(
    actor: UserProfile,
    projectId: string,
    activities: Array<{
      sourceId: string;
      activityCode?: string;
      activityName?: string;
      title: string;
      discipline?: string;
      durationDays: number;
      startOffsetDays?: number;
      dueDate?: string;
      plannedStartDate?: string;
      plannedDurationDays?: number;
      plannedFinishDate?: string;
      actualStartDate?: string;
      actualDurationDays?: number;
      actualFinishDate?: string;
      predecessorSourceIds?: string[];
      progress?: number;
      status?: TaskStatus;
      priority?: TaskPriority;
      plannedValue?: number;
      actualCost?: number;
    }>,
    options?: {
      replaceExisting?: boolean;
      sourceLabel?: string;
      syncProjectDates?: boolean;
    }
  ): Promise<TaskRecord[]> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot import schedule tasks.`);
    }
    if (!projectId.trim()) {
      throw new Error('Target project is required for schedule import.');
    }
    if (!Array.isArray(activities) || activities.length === 0) {
      throw new Error('No schedule activities were provided to import.');
    }

    const existingTasks = (await this.db.getAll('tasks')).filter((t) => t.projectId === projectId);
    if (options?.replaceExisting) {
      for (const oldTask of existingTasks) {
        await this.db.delete('tasks', oldTask.id);
        await this.enqueueSync('tasks', oldTask.id, 'DELETE', {
          id: oldTask.id,
          projectId: oldTask.projectId,
        });
      }
    }

    const now = new Date().toISOString();
    const idBySourceKey = new Map<string, string>();
    if (!options?.replaceExisting) {
      for (const t of existingTasks) {
        idBySourceKey.set(t.id.toLowerCase(), t.id);
        if (t.activityCode) idBySourceKey.set(t.activityCode.trim().toLowerCase(), t.id);
        idBySourceKey.set(t.title.trim().toLowerCase(), t.id);
      }
    }

    const staged = activities
      .map((item, idx) => {
        const rawCode = (item.activityCode || item.sourceId || `A${1000 + (idx + 1) * 10}`).trim();
        const rawName = (item.activityName || item.title || '').trim();
        const prefixRe = new RegExp(
          `^${rawCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[—–:\\-]\\s*`,
          'i'
        );
        const cleanTitle = rawName.replace(prefixRe, '').trim() || rawName;
        return {
          item,
          newId: makeId('task'),
          activityCode: rawCode,
          sourceKey: (item.sourceId || rawCode || `IMP-${idx + 1}`).trim().toLowerCase(),
          cleanTitle,
        };
      })
      .filter((s) => s.cleanTitle.length > 0);

    if (staged.length === 0) {
      throw new Error('All imported schedule rows had empty activity titles.');
    }

    for (const s of staged) {
      idBySourceKey.set(s.sourceKey, s.newId);
      idBySourceKey.set(s.activityCode.toLowerCase(), s.newId);
      idBySourceKey.set(s.cleanTitle.toLowerCase(), s.newId);
    }

    const created: TaskRecord[] = [];
    const allStartDates: string[] = [];
    const allFinishDates: string[] = [];

    for (const s of staged) {
      const resolvedPreds = Array.from(
        new Set(
          (s.item.predecessorSourceIds ?? [])
            .map((ref) => idBySourceKey.get(ref.trim().toLowerCase()))
            .filter((mappedId): mappedId is string => Boolean(mappedId) && mappedId !== s.newId)
        )
      ).slice(0, 10);

      const plannedDurationDays = Math.max(
        1,
        Math.trunc(Number(s.item.plannedDurationDays ?? s.item.durationDays ?? 5) || 5)
      );
      const plannedStartDate =
        s.item.plannedStartDate?.trim() || new Date().toISOString().slice(0, 10);
      const pStartMs = Date.parse(`${plannedStartDate}T00:00:00Z`);
      const plannedFinishDate = Number.isFinite(pStartMs)
        ? new Date(pStartMs + plannedDurationDays * 86_400_000).toISOString().slice(0, 10)
        : s.item.plannedFinishDate?.trim() ||
          s.item.dueDate?.trim() ||
          new Date(Date.now() + plannedDurationDays * 86_400_000).toISOString().slice(0, 10);

      const actualStartDate = s.item.actualStartDate?.trim() || '';
      const actualDurationDays = actualStartDate
        ? Math.max(0, Math.trunc(Number(s.item.actualDurationDays ?? 0) || 0))
        : 0;
      const aStartMs = actualStartDate ? Date.parse(`${actualStartDate}T00:00:00Z`) : NaN;
      const actualFinishDate =
        actualStartDate && actualDurationDays > 0 && Number.isFinite(aStartMs)
          ? new Date(aStartMs + actualDurationDays * 86_400_000).toISOString().slice(0, 10)
          : '';

      if (/^\d{4}-\d{2}-\d{2}$/.test(plannedStartDate)) allStartDates.push(plannedStartDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(actualStartDate)) allStartDates.push(actualStartDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(plannedFinishDate)) allFinishDates.push(plannedFinishDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(actualFinishDate)) allFinishDates.push(actualFinishDate);

      const progress = Math.min(100, Math.max(0, Number(s.item.progress ?? 0) || 0));

      const record: TaskRecord = {
        id: s.newId,
        projectId,
        activityCode: s.activityCode,
        title: s.cleanTitle,
        discipline: s.item.discipline?.trim() || 'Construction Management',
        dueDate: plannedFinishDate,
        status:
          s.item.status ??
          (progress >= 100
            ? 'Completed'
            : progress > 0 || actualStartDate
            ? 'In Progress'
            : 'Pending'),
        priority: s.item.priority ?? 'Medium',
        assignee: actor.name,
        progress,
        startOffsetDays: Math.max(0, Math.trunc(Number(s.item.startOffsetDays ?? 0) || 0)),
        durationDays: plannedDurationDays,
        plannedStartDate,
        plannedDurationDays,
        plannedFinishDate,
        actualStartDate,
        actualDurationDays,
        actualFinishDate,
        predecessorIds: resolvedPreds,
        plannedValue: Math.max(0, Number(s.item.plannedValue ?? 0) || 0),
        actualCost: Math.max(0, Number(s.item.actualCost ?? 0) || 0),
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'pending',
      };

      await this.db.put('tasks', record);
      await this.enqueueSync('tasks', record.id, 'CREATE', record);
      created.push(record);
    }

    // Automatically sync target project's startDate & completionDate from the imported schedule envelope when requested (default: true)
    if (options?.syncProjectDates !== false && allStartDates.length > 0 && allFinishDates.length > 0) {
      const existingProject = await this.db.getById('projects', projectId);
      if (existingProject) {
        allStartDates.sort();
        allFinishDates.sort();
        const minProjectStart = allStartDates[0];
        const maxProjectFinish = allFinishDates[allFinishDates.length - 1];
        if (maxProjectFinish >= minProjectStart) {
          const updatedProject: ProjectRecord = {
            ...existingProject,
            startDate: minProjectStart,
            completionDate: maxProjectFinish,
            updatedAt: now,
            version: (existingProject.version || 1) + 1,
            syncState: 'pending',
          };
          await this.db.put('projects', updatedProject);
          await this.enqueueSync('projects', updatedProject.id, 'UPDATE', updatedProject);
        }
      }
    }

    await this.logAudit(
      actor,
      'CREATE',
      'task',
      projectId,
      `Imported ${created.length} CPM schedule activities${
        options?.sourceLabel ? ` from ${options.sourceLabel}` : ''
      }${options?.replaceExisting ? ' (replaced existing schedule)' : ''}`
    );

    return created;
  }

  async createQaqcRecord(
    actor: UserProfile,
    input: {
      projectId: string;
      recordNo: string;
      recordType: QaqcRecordType;
      title: string;
      location?: string;
      inspector?: string;
      measuredValue?: number;
      targetValue?: number;
      unit?: string;
      status: QaqcStatus;
      notes?: string;
    }
  ): Promise<QaqcRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot log QA/QC records.`);
    }
    if (input.status === 'Closed' && !hasPermission(actor.role, 'doc:approve')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot close QA/QC records.`);
    }
    const validationErrors = validateQaqcInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: QaqcRecord = {
      id: makeId('qaqc'),
      projectId: input.projectId,
      recordNo: input.recordNo.trim(),
      recordType: input.recordType,
      title: input.title.trim(),
      location: input.location?.trim() || 'Site Wide',
      inspector: input.inspector?.trim() || actor.name,
      measuredValue: input.measuredValue,
      targetValue: input.targetValue,
      unit: input.unit?.trim(),
      status: input.status,
      notes: input.notes?.trim() || '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('qaqc_records', record);
    await this.enqueueSync('qaqc_records', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'qaqc_record',
      record.id,
      `Logged ${record.recordType} ${record.recordNo}: ${record.title} (${record.status})`
    );
    return record;
  }

  async updateQaqcRecord(
    actor: UserProfile,
    recordId: string,
    patch: Partial<QaqcRecord>
  ): Promise<QaqcRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot update QA/QC records.`);
    }
    if (patch.status === 'Closed' && !hasPermission(actor.role, 'doc:approve')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot close QA/QC records.`);
    }
    const existing = await this.db.getById('qaqc_records', recordId);
    if (!existing) {
      throw new Error(`QA/QC record '${recordId}' was not found.`);
    }
    const next: QaqcRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      projectId: existing.projectId,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('qaqc_records', next);
    await this.enqueueSync('qaqc_records', next.id, 'UPDATE', next);
    await this.logAudit(
      actor,
      'UPDATE',
      'qaqc_record',
      next.id,
      `Updated ${next.recordNo} to status '${next.status}'`
    );
    return next;
  }

  async deleteQaqcRecord(actor: UserProfile, recordId: string): Promise<QaqcRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete QA/QC records.`);
    }
    const existing = await this.db.getById('qaqc_records', recordId);
    if (!existing) {
      throw new Error(`QA/QC record '${recordId}' was not found.`);
    }
    await this.db.delete('qaqc_records', recordId);
    await this.enqueueSync('qaqc_records', recordId, 'DELETE', {
      id: recordId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'qaqc_record',
      recordId,
      `Deleted QA/QC record ${existing.recordNo}`
    );
    return existing;
  }

  async createCadRecord(
    actor: UserProfile,
    input: {
      projectId: string;
      modelNo: string;
      kind: CadEntityKind;
      title: string;
      discipline?: string;
      layerCount: number;
      entityCount: number;
      metrics?: Record<string, number | string>;
      status: CadStatus;
      notes?: string;
    }
  ): Promise<CadRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot save CAD/BIM records.`);
    }
    const validationErrors = validateCadInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: CadRecord = {
      id: makeId('cad'),
      projectId: input.projectId,
      modelNo: input.modelNo.trim(),
      kind: input.kind,
      title: input.title.trim(),
      discipline: input.discipline?.trim() || 'Architecture & CAD',
      layerCount: Math.max(0, Math.trunc(input.layerCount)),
      entityCount: Math.max(0, Math.trunc(input.entityCount)),
      metrics: sanitizeScalarMap(input.metrics),
      status: input.status,
      notes: input.notes?.trim() || '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('cad_records', record);
    await this.enqueueSync('cad_records', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'cad_record',
      record.id,
      `Saved ${record.kind} ${record.modelNo}: ${record.title}`
    );
    return record;
  }

  async deleteCadRecord(actor: UserProfile, cadId: string): Promise<CadRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete CAD/BIM records.`);
    }
    const existing = await this.db.getById('cad_records', cadId);
    if (!existing) {
      throw new Error(`CAD record '${cadId}' was not found.`);
    }
    await this.db.delete('cad_records', cadId);
    await this.enqueueSync('cad_records', cadId, 'DELETE', {
      id: cadId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'cad_record',
      cadId,
      `Deleted CAD record ${existing.modelNo}`
    );
    return existing;
  }

  async createGisLayer(
    actor: UserProfile,
    input: {
      projectId: string;
      name: string;
      sourceType: GisLayerSourceType;
      visible?: boolean;
      color: string;
      featureCount: number;
      polygonCount: number;
      lineCount: number;
      pointCount: number;
      totalPerimeterM: number;
      totalAreaM2: number;
      bounds: { south: number; west: number; north: number; east: number } | null;
      center: { lat: number; lng: number } | null;
      features: GisLayerRecord['features'];
      warnings?: string[];
      storagePath?: string;
      downloadUrl?: string;
      fileSize?: number;
    }
  ): Promise<GisLayerRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot save GIS layers.`);
    }
    const validationErrors = validateGisLayerInput({
      projectId: input.projectId,
      name: input.name,
      features: input.features,
    });
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }

    const now = new Date().toISOString();
    const record: GisLayerRecord = {
      id: makeId('gis'),
      projectId: input.projectId,
      name: input.name.trim(),
      sourceType: input.sourceType,
      visible: input.visible ?? true,
      color: input.color || '#00B4D8',
      featureCount: input.featureCount,
      polygonCount: input.polygonCount,
      lineCount: input.lineCount,
      pointCount: input.pointCount,
      totalPerimeterM: Math.max(0, Number(input.totalPerimeterM) || 0),
      totalAreaM2: Math.max(0, Number(input.totalAreaM2) || 0),
      bounds: input.bounds,
      center: input.center,
      features: input.features,
      warnings: input.warnings ?? [],
      storagePath: input.storagePath,
      downloadUrl: input.downloadUrl,
      fileSize: input.fileSize,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('gis_layers', record);
    await this.enqueueSync('gis_layers', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'gis_layer',
      record.id,
      `Saved GIS overlay layer '${record.name}' (${record.featureCount} feature(s))`
    );
    return record;
  }

  async updateGisLayer(
    actor: UserProfile,
    layerId: string,
    patch: Partial<Pick<GisLayerRecord, 'name' | 'visible' | 'color' | 'storagePath' | 'downloadUrl' | 'fileSize'>>
  ): Promise<GisLayerRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot update GIS layers.`);
    }
    const existing = await this.db.getById('gis_layers', layerId);
    if (!existing) {
      throw new Error(`GIS layer '${layerId}' was not found.`);
    }
    const next: GisLayerRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      projectId: existing.projectId,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('gis_layers', next);
    await this.enqueueSync('gis_layers', next.id, 'UPDATE', next);
    await this.logAudit(
      actor,
      'UPDATE',
      'gis_layer',
      next.id,
      `Updated GIS layer '${next.name}' (visible=${next.visible})`
    );
    return next;
  }

  async deleteGisLayer(actor: UserProfile, layerId: string): Promise<GisLayerRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete GIS layers.`);
    }
    const existing = await this.db.getById('gis_layers', layerId);
    if (!existing) {
      throw new Error(`GIS layer '${layerId}' was not found.`);
    }
    await this.db.delete('gis_layers', layerId);
    await this.enqueueSync('gis_layers', layerId, 'DELETE', {
      id: layerId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'gis_layer',
      layerId,
      `Deleted GIS overlay layer '${existing.name}'`
    );
    return existing;
  }

  async createStudioScene(
    actor: UserProfile,
    input: {
      projectId: string;
      title: string;
      preset: StudioSceneRecord['preset'];
      cameraPreset: StudioSceneRecord['cameraPreset'];
      lightingId: StudioSceneRecord['lightingId'];
      sunAzimuthDeg: number;
      explodeFactor: number;
      sectionY: number;
      wireframe: boolean;
      showGrid: boolean;
      turntable: boolean;
      isolatedPartId?: string;
      measurePoints: Array<{ x: number; y: number; z: number }>;
      measurement?: StudioSceneRecord['measurement'];
      assemblyStats: StudioSceneRecord['assemblyStats'];
      snapshotDocId?: string;
      snapshotUrl?: string;
      notes?: string;
    }
  ): Promise<StudioSceneRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot save 3D Studio scenes.`);
    }
    const validationErrors = validateStudioSceneInput({
      projectId: input.projectId,
      title: input.title,
    });
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }

    const now = new Date().toISOString();
    const record: StudioSceneRecord = {
      id: makeId('scn'),
      projectId: input.projectId,
      title: input.title.trim(),
      preset: input.preset,
      cameraPreset: input.cameraPreset,
      lightingId: input.lightingId,
      sunAzimuthDeg: Number(input.sunAzimuthDeg) || 0,
      explodeFactor: Number(input.explodeFactor) || 0,
      sectionY: Number(input.sectionY) || 13,
      wireframe: Boolean(input.wireframe),
      showGrid: Boolean(input.showGrid),
      turntable: Boolean(input.turntable),
      isolatedPartId: input.isolatedPartId,
      measurePoints: input.measurePoints.slice(0, 2),
      measurement: input.measurement,
      assemblyStats: input.assemblyStats,
      snapshotDocId: input.snapshotDocId,
      snapshotUrl: input.snapshotUrl,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('studio_scenes', record);
    await this.enqueueSync('studio_scenes', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'studio_scene',
      record.id,
      `Saved 3D Studio scene '${record.title}' (${record.preset})`
    );
    return record;
  }

  async deleteStudioScene(actor: UserProfile, sceneId: string): Promise<StudioSceneRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete 3D Studio scenes.`);
    }
    const existing = await this.db.getById('studio_scenes', sceneId);
    if (!existing) {
      throw new Error(`3D Studio scene '${sceneId}' was not found.`);
    }
    await this.db.delete('studio_scenes', sceneId);
    await this.enqueueSync('studio_scenes', sceneId, 'DELETE', {
      id: sceneId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'studio_scene',
      sceneId,
      `Deleted 3D Studio scene '${existing.title}'`
    );
    return existing;
  }

  async createContractRecord(
    actor: UserProfile,
    input: {
      projectId: string;
      refNo: string;
      kind: ContractRecordKind;
      title: string;
      counterparty: string;
      amount: number;
      status: ContractRecordStatus;
      dueDate?: string;
      notes?: string;
    }
  ): Promise<ContractRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create contract records.`);
    }
    if (input.status === 'Approved' && !hasPermission(actor.role, 'doc:approve')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot approve contracts/VOs.`);
    }
    const validationErrors = validateContractInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: ContractRecord = {
      id: makeId('ctr'),
      projectId: input.projectId,
      refNo: input.refNo.trim(),
      kind: input.kind,
      title: input.title.trim(),
      counterparty: input.counterparty.trim() || 'Counterparty TBD',
      amount: Math.max(0, Number(input.amount) || 0),
      status: input.status,
      dueDate: input.dueDate?.trim() || now.slice(0, 10),
      notes: input.notes?.trim() || '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };
    await this.db.put('contract_records', record);
    await this.enqueueSync('contract_records', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'contract_record',
      record.id,
      `Logged ${record.kind} ${record.refNo}: ${record.title}`
    );
    return record;
  }

  async updateContractRecord(
    actor: UserProfile,
    contractId: string,
    patch: Partial<ContractRecord>
  ): Promise<ContractRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify contract records.`);
    }
    if (
      (patch.status === 'Approved' || patch.status === 'Closed') &&
      !hasPermission(actor.role, 'doc:approve')
    ) {
      throw new Error(`Permission denied: role '${actor.role}' cannot approve/close contract records.`);
    }
    const existing = await this.db.getById('contract_records', contractId);
    if (!existing) throw new Error(`Contract record '${contractId}' was not found.`);
    const next: ContractRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      projectId: existing.projectId,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('contract_records', next);
    await this.enqueueSync('contract_records', next.id, 'UPDATE', next);
    await this.logAudit(
      actor,
      'UPDATE',
      'contract_record',
      next.id,
      `Updated ${next.refNo} -> ${next.status}`
    );
    return next;
  }

  async deleteContractRecord(actor: UserProfile, contractId: string): Promise<ContractRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete contract records.`);
    }
    const existing = await this.db.getById('contract_records', contractId);
    if (!existing) throw new Error(`Contract record '${contractId}' was not found.`);
    await this.db.delete('contract_records', contractId);
    await this.enqueueSync('contract_records', contractId, 'DELETE', {
      id: contractId,
      projectId: existing.projectId,
    });
    await this.logAudit(
      actor,
      'DELETE',
      'contract_record',
      contractId,
      `Deleted contract record ${existing.refNo}`
    );
    return existing;
  }

  async createBusinessEntry(
    actor: UserProfile,
    input: {
      projectId?: string;
      refNo: string;
      kind: BusinessEntryKind;
      title: string;
      counterparty: string;
      amount: number;
      status: BusinessEntryStatus;
      notes?: string;
    }
  ): Promise<BusinessEntryRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create business entries.`);
    }
    const validationErrors = validateBusinessEntryInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: BusinessEntryRecord = {
      id: makeId('biz'),
      projectId: input.projectId?.trim() || undefined,
      refNo: input.refNo.trim(),
      kind: input.kind,
      title: input.title.trim(),
      counterparty: input.counterparty.trim() || 'Client / Partner',
      amount: Math.max(0, Number(input.amount) || 0),
      status: input.status,
      notes: input.notes?.trim() || '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };
    await this.db.put('business_entries', record);
    await this.enqueueSync('business_entries', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'business_entry',
      record.id,
      `Created ${record.kind} ${record.refNo}: ${record.title}`
    );
    return record;
  }

  async updateBusinessEntry(
    actor: UserProfile,
    entryId: string,
    patch: Partial<BusinessEntryRecord>
  ): Promise<BusinessEntryRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify business entries.`);
    }
    const existing = await this.db.getById('business_entries', entryId);
    if (!existing) throw new Error(`Business entry '${entryId}' was not found.`);
    const next: BusinessEntryRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('business_entries', next);
    await this.enqueueSync('business_entries', next.id, 'UPDATE', next);
    await this.logAudit(
      actor,
      'UPDATE',
      'business_entry',
      next.id,
      `Updated ${next.refNo} (${next.status})`
    );
    return next;
  }

  async deleteBusinessEntry(actor: UserProfile, entryId: string): Promise<BusinessEntryRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete business entries.`);
    }
    const existing = await this.db.getById('business_entries', entryId);
    if (!existing) throw new Error(`Business entry '${entryId}' was not found.`);
    await this.db.delete('business_entries', entryId);
    await this.enqueueSync('business_entries', entryId, 'DELETE', { id: entryId });
    await this.logAudit(
      actor,
      'DELETE',
      'business_entry',
      entryId,
      `Deleted business entry ${existing.refNo}`
    );
    return existing;
  }

  async createKnowledgeNote(
    actor: UserProfile,
    input: {
      codeRef: string;
      category: KnowledgeCategory;
      title: string;
      sourceCitation: string;
      content: string;
      tags?: string[];
    }
  ): Promise<KnowledgeNoteRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create knowledge notes.`);
    }
    const validationErrors = validateKnowledgeNoteInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: KnowledgeNoteRecord = {
      id: makeId('kn'),
      codeRef: input.codeRef.trim(),
      category: input.category,
      title: input.title.trim(),
      sourceCitation: input.sourceCitation.trim(),
      content: input.content.trim(),
      tags: Array.isArray(input.tags)
        ? input.tags.map((t) => t.trim()).filter((t) => t.length > 0).slice(0, 12)
        : [],
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };
    await this.db.put('knowledge_notes', record);
    await this.enqueueSync('knowledge_notes', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'knowledge_note',
      record.id,
      `Saved knowledge reference ${record.codeRef}: ${record.title}`
    );
    return record;
  }

  async deleteKnowledgeNote(actor: UserProfile, noteId: string): Promise<KnowledgeNoteRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete knowledge notes.`);
    }
    const existing = await this.db.getById('knowledge_notes', noteId);
    if (!existing) throw new Error(`Knowledge note '${noteId}' was not found.`);
    await this.db.delete('knowledge_notes', noteId);
    await this.enqueueSync('knowledge_notes', noteId, 'DELETE', { id: noteId });
    await this.logAudit(
      actor,
      'DELETE',
      'knowledge_note',
      noteId,
      `Deleted knowledge note ${existing.codeRef}`
    );
    return existing;
  }

  async saveAutomationWorkflow(
    actor: UserProfile,
    input: {
      name: string;
      trigger: AutomationTrigger;
      conditionSummary: string;
      actionType: string;
      requiresApproval: boolean;
      enabled?: boolean;
    }
  ): Promise<AutomationWorkflowRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create workflows.`);
    }
    const validationErrors = validateAutomationWorkflowInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: AutomationWorkflowRecord = {
      id: makeId('auto'),
      name: input.name.trim(),
      trigger: input.trigger,
      conditionSummary: input.conditionSummary.trim() || input.trigger,
      actionType: input.actionType.trim() || 'Log Alert',
      requiresApproval: Boolean(input.requiresApproval),
      enabled: input.enabled ?? true,
      runCount: 0,
      lastRunAt: now,
      lastOutcome: 'Never executed',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };
    await this.db.put('automation_workflows', record);
    await this.enqueueSync('automation_workflows', record.id, 'CREATE', record);
    await this.logAudit(
      actor,
      'CREATE',
      'automation_workflow',
      record.id,
      `Created automation workflow '${record.name}'`
    );
    return record;
  }

  async runAutomationWorkflow(
    actor: UserProfile,
    workflowId: string
  ): Promise<{ workflow: AutomationWorkflowRecord; outcomeSummary: string; triggered: boolean }> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot execute workflows.`);
    }
    const existing = await this.db.getById('automation_workflows', workflowId);
    if (!existing) throw new Error(`Workflow '${workflowId}' was not found.`);
    const [projects, boqItems, tasks, qaqcRecords, contractRecords, rateAnalyses, mrsRates] =
      await Promise.all([
        this.db.getAll('projects'),
        this.db.getAll('boq_items'),
        this.db.getAll('tasks'),
        this.db.getAll('qaqc_records'),
        this.db.getAll('contract_records'),
        this.db.getAll('rate_analyses'),
        this.db.getAll('mrs_rates'),
      ]);
    const evalRes = evaluateAutomationWorkflow(existing, {
      projects,
      boqItems,
      tasks,
      qaqcRecords,
      contractRecords,
      rateAnalyses,
      mrsRates,
    });
    const now = new Date().toISOString();
    const updated: AutomationWorkflowRecord = {
      ...existing,
      runCount: (existing.runCount || 0) + 1,
      lastRunAt: now,
      lastOutcome: evalRes.summary,
      updatedAt: now,
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('automation_workflows', updated);
    await this.enqueueSync('automation_workflows', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'SYSTEM',
      'automation_workflow',
      updated.id,
      `Executed workflow '${updated.name}': ${evalRes.summary}`
    );
    return { workflow: updated, outcomeSummary: evalRes.summary, triggered: evalRes.triggered };
  }

  async toggleAutomationWorkflow(
    actor: UserProfile,
    workflowId: string
  ): Promise<AutomationWorkflowRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify workflows.`);
    }
    const existing = await this.db.getById('automation_workflows', workflowId);
    if (!existing) throw new Error(`Workflow '${workflowId}' was not found.`);
    const updated: AutomationWorkflowRecord = {
      ...existing,
      enabled: !existing.enabled,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('automation_workflows', updated);
    await this.enqueueSync('automation_workflows', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'UPDATE',
      'automation_workflow',
      updated.id,
      `${updated.enabled ? 'Enabled' : 'Paused'} workflow '${updated.name}'`
    );
    return updated;
  }

  async deleteAutomationWorkflow(actor: UserProfile, workflowId: string): Promise<void> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete workflows.`);
    }
    const existing = await this.db.getById('automation_workflows', workflowId);
    await this.db.delete('automation_workflows', workflowId);
    await this.enqueueSync('automation_workflows', workflowId, 'DELETE', { id: workflowId });
    await this.logAudit(
      actor,
      'DELETE',
      'automation_workflow',
      workflowId,
      `Deleted automation workflow${existing ? ` '${existing.name}'` : ''}.`
    );
  }

  async togglePlugin(actor: UserProfile, pluginId: string): Promise<PluginManifestRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot toggle plugins.`);
    }
    const existing = await this.db.getById('plugins', pluginId);
    if (!existing) throw new Error(`Plugin '${pluginId}' was not found.`);
    const updated: PluginManifestRecord = {
      ...existing,
      enabled: !existing.enabled,
      updatedAt: new Date().toISOString(),
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('plugins', updated);
    await this.enqueueSync('plugins', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'UPDATE',
      'plugin',
      updated.id,
      `${updated.enabled ? 'Enabled' : 'Disabled'} plugin ${updated.pluginKey}`
    );
    return updated;
  }

  async registerPlugin(
    actor: UserProfile,
    input: {
      pluginKey: string;
      name: string;
      versionLabel: string;
      category: string;
      description: string;
      permissions: string[];
      author?: string;
    }
  ): Promise<PluginManifestRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot register plugins.`);
    }
    const validationErrors = validatePluginInput(input);
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(' '));
    }
    const now = new Date().toISOString();
    const record: PluginManifestRecord = {
      id: makeId('plg'),
      pluginKey: input.pluginKey.trim(),
      name: input.name.trim(),
      versionLabel: input.versionLabel.trim() || '1.0.0',
      category: input.category.trim() || 'Engineering Extension',
      description: input.description.trim() || 'Custom engineering extension',
      permissions: input.permissions.length > 0 ? input.permissions : ['calc:read'],
      enabled: true,
      author: input.author?.trim() || actor.name,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };
    await this.db.put('plugins', record);
    await this.enqueueSync('plugins', record.id, 'CREATE', record);
    await this.logAudit(actor, 'CREATE', 'plugin', record.id, `Registered plugin ${record.pluginKey}`);
    return record;
  }

  async updateAgentState(
    actor: UserProfile,
    agentId: string,
    patch: Partial<Pick<AgentRecord, 'status' | 'lastTask' | 'assignedModel'>>
  ): Promise<AgentRecord> {
    if (!hasPermission(actor.role, 'calc:save')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot run or approve agents.`);
    }
    const existing = await this.db.getById('agents', agentId);
    if (!existing) throw new Error(`Agent '${agentId}' was not found.`);
    const now = new Date().toISOString();
    const updated: AgentRecord = {
      ...existing,
      ...patch,
      lastRunAt: now,
      updatedAt: now,
      version: (existing.version || 1) + 1,
      syncState: 'pending',
    };
    await this.db.put('agents', updated);
    await this.enqueueSync('agents', updated.id, 'UPDATE', updated);
    await this.logAudit(
      actor,
      'UPDATE',
      'agent',
      updated.id,
      `Agent '${updated.name}' -> ${updated.status}: ${updated.lastTask}`
    );
    return updated;
  }

  async markSyncQueueAcknowledged(actor: UserProfile): Promise<number> {
    const queue = await this.db.getAll('sync_queue');
    const pending = queue.filter((item) => item.status === 'pending');
    for (const item of pending) {
      await this.db.put('sync_queue', { ...item, status: 'synced' });
      if (item.entityType === 'projects' && item.operation !== 'DELETE') {
        const proj = await this.db.getById('projects', item.entityId);
        if (proj) {
          await this.db.put('projects', { ...proj, syncState: 'synced' });
        }
      } else if (item.entityType === 'documents' && item.operation !== 'DELETE') {
        const docItem = await this.db.getById('documents', item.entityId);
        if (docItem) {
          await this.db.put('documents', { ...docItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'boq_items' && item.operation !== 'DELETE') {
        const boqItem = await this.db.getById('boq_items', item.entityId);
        if (boqItem) {
          await this.db.put('boq_items', { ...boqItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'tasks' && item.operation !== 'DELETE') {
        const taskItem = await this.db.getById('tasks', item.entityId);
        if (taskItem) {
          await this.db.put('tasks', { ...taskItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'calculations' && item.operation !== 'DELETE') {
        const calcItem = await this.db.getById('calculations', item.entityId);
        if (calcItem) {
          await this.db.put('calculations', { ...calcItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'survey_points' && item.operation !== 'DELETE') {
        const ptItem = await this.db.getById('survey_points', item.entityId);
        if (ptItem) {
          await this.db.put('survey_points', { ...ptItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'qaqc_records' && item.operation !== 'DELETE') {
        const qaItem = await this.db.getById('qaqc_records', item.entityId);
        if (qaItem) {
          await this.db.put('qaqc_records', { ...qaItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'cad_records' && item.operation !== 'DELETE') {
        const cadItem = await this.db.getById('cad_records', item.entityId);
        if (cadItem) {
          await this.db.put('cad_records', { ...cadItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'contract_records' && item.operation !== 'DELETE') {
        const ctrItem = await this.db.getById('contract_records', item.entityId);
        if (ctrItem) {
          await this.db.put('contract_records', { ...ctrItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'business_entries' && item.operation !== 'DELETE') {
        const bizItem = await this.db.getById('business_entries', item.entityId);
        if (bizItem) {
          await this.db.put('business_entries', { ...bizItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'knowledge_notes' && item.operation !== 'DELETE') {
        const knItem = await this.db.getById('knowledge_notes', item.entityId);
        if (knItem) {
          await this.db.put('knowledge_notes', { ...knItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'gis_layers' && item.operation !== 'DELETE') {
        const gisItem = await this.db.getById('gis_layers', item.entityId);
        if (gisItem) {
          await this.db.put('gis_layers', { ...gisItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'studio_scenes' && item.operation !== 'DELETE') {
        const sceneItem = await this.db.getById('studio_scenes', item.entityId);
        if (sceneItem) {
          await this.db.put('studio_scenes', { ...sceneItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'automation_workflows' && item.operation !== 'DELETE') {
        const wfItem = await this.db.getById('automation_workflows', item.entityId);
        if (wfItem) {
          await this.db.put('automation_workflows', { ...wfItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'plugins' && item.operation !== 'DELETE') {
        const plgItem = await this.db.getById('plugins', item.entityId);
        if (plgItem) {
          await this.db.put('plugins', { ...plgItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'agents' && item.operation !== 'DELETE') {
        const agItem = await this.db.getById('agents', item.entityId);
        if (agItem) {
          await this.db.put('agents', { ...agItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'boq_revisions' && item.operation !== 'DELETE') {
        const revItem = await this.db.getById('boq_revisions', item.entityId);
        if (revItem) {
          await this.db.put('boq_revisions', { ...revItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'measurement_sheets' && item.operation !== 'DELETE') {
        const sheetItem = await this.db.getById('measurement_sheets', item.entityId);
        if (sheetItem) {
          await this.db.put('measurement_sheets', { ...sheetItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'rate_analyses' && item.operation !== 'DELETE') {
        const raItem = await this.db.getById('rate_analyses', item.entityId);
        if (raItem) {
          await this.db.put('rate_analyses', { ...raItem, syncState: 'synced' });
        }
      } else if (item.entityType === 'mrs_rates' && item.operation !== 'DELETE') {
        const mrsItem = await this.db.getById('mrs_rates', item.entityId);
        if (mrsItem) {
          await this.db.put('mrs_rates', { ...mrsItem, syncState: 'synced' });
        }
      }
    }
    await this.logAudit(
      actor,
      'SYNC',
      'sync_queue',
      'batch',
      `Synchronized ${pending.length} pending local operation(s) with gateway.`
    );
    return pending.length;
  }

  async exportBackup(actor: UserProfile): Promise<WorkspaceBackupPayload> {
    const rawPayload = await this.db.exportBackup();
    const payload = await attachBackupIntegrity(rawPayload);
    await this.logAudit(
      actor,
      'BACKUP',
      'database',
      'CivilEngineerProDB',
      `Exported workspace JSON backup (schema v${payload.schemaVersion}, digest ${payload.integrity?.workspaceDigest.slice(0, 12) ?? 'n/a'}).`
    );
    return payload;
  }

  private sanitizeRestoredBoqItem(
    raw: BOQItemRecord,
    raMap: Map<string, RateAnalysisRecord>,
    mrsMap: Map<string, MRSRateRecord>,
    anomalyWarnings: string[]
  ): BOQItemRecord {
    // Strip any raw forged `isApprovedForCertification` property before persisting
    const rest = { ...(raw as unknown as Record<string, unknown>) };
    delete rest.isApprovedForCertification;

    const isNSI = Boolean(raw.isNSI);
    const qtyParsed = parseStrictFiniteNumber(raw.quantity, {
      field: 'quantity',
      allowNegative: false,
      allowZero: true,
      negativeCode: 'NEGATIVE_QUANTITY',
    });
    const rateParsed = parseStrictFiniteNumber(raw.rate, {
      field: 'rate',
      allowNegative: false,
      allowZero: true,
      negativeCode: 'NEGATIVE_RATE',
    });
    const amountParsed =
      raw.amount !== undefined
        ? parseStrictFiniteNumber(raw.amount, {
            field: 'amount',
            allowNegative: false,
            allowZero: true,
            negativeCode: 'NEGATIVE_AMOUNT',
          })
        : null;

    const financialAnomaly: FinancialAnomalyRecord | undefined = !qtyParsed.ok
      ? buildFinancialAnomaly(qtyParsed, 'quantity', 'backup_restore')
      : !rateParsed.ok
      ? buildFinancialAnomaly(rateParsed, 'rate', 'backup_restore')
      : amountParsed && !amountParsed.ok
      ? buildFinancialAnomaly(amountParsed, 'amount', 'backup_restore')
      : raw.financialAnomaly ?? undefined;

    if (financialAnomaly) {
      anomalyWarnings.push(
        `Quarantined boq_items/${String(raw.id)} (${raw.itemNo}): ${financialAnomaly.code} on ${financialAnomaly.field} (raw=${financialAnomaly.rawValueDescription})`
      );
    }

    // Preserve raw numeric value for forensic inspection instead of silently clamping to 0
    const qty = qtyParsed.ok
      ? qtyParsed.value
      : typeof raw.quantity === 'number'
      ? raw.quantity
      : Number.NaN;
    const rate = rateParsed.ok
      ? rateParsed.value
      : typeof raw.rate === 'number'
      ? raw.rate
      : Number.NaN;
    const defaultSource: RateSource = isNSI ? 'NSI — Rate Required' : 'Imported — Not Verified';

    const parsedSource: RateSource =
      raw.sourceOfRate && VALID_BOQ_RATE_SOURCES.includes(raw.sourceOfRate)
        ? raw.sourceOfRate
        : defaultSource;
    const parsedApproval: ApprovalStatus =
      raw.rateApprovalStatus && VALID_BOQ_APPROVAL_STATUSES.includes(raw.rateApprovalStatus)
        ? raw.rateApprovalStatus
        : 'Draft';

    const linkedRa = raw.rateAnalysisId ? raMap.get(raw.rateAnalysisId) ?? null : null;
    const linkedMrs = raw.mrsRateId ? mrsMap.get(raw.mrsRateId) ?? null : null;

    const eligibility = validateBoqCertificationEligibility(
      {
        id: raw.id,
        projectId: raw.projectId,
        itemNo: raw.itemNo,
        quantity: qty,
        rate,
        amount: amountParsed?.ok ? amountParsed.value : undefined,
        isNSI,
        rateApprovalStatus: parsedApproval,
        sourceOfRate: parsedSource,
        rateAnalysisId: raw.rateAnalysisId ?? null,
        rateAnalysisRevisionNo: raw.rateAnalysisRevisionNo ?? null,
        mrsRateId: raw.mrsRateId ?? null,
        mrsEdition: raw.mrsEdition,
        mrsDistrict: raw.mrsDistrict,
        mrsSourceDocument: raw.mrsSourceDocument,
        mrsPageReference: raw.mrsPageReference,
        mrsCode: raw.mrsCode,
        isRateLocked: raw.isRateLocked,
        eligibleForCertification: raw.eligibleForCertification,
        zeroRateClassification: raw.zeroRateClassification,
        zeroRateJustification: raw.zeroRateJustification,
        financialAnomaly,
      },
      {
        rateAnalysisRecord: linkedRa,
        mrsRecord: linkedMrs,
        requireLinkedRateAnalysis: true,
        requireLinkedMrs: true,
        requireApprovalEvidence: true,
        respectExplicitZeroLock: true,
      }
    );

    const eligible = !financialAnomaly && eligibility.eligible;
    const crossProjectRa = Boolean(linkedRa && linkedRa.projectId !== raw.projectId);
    const finalRateAnalysisId = isNSI && !crossProjectRa ? raw.rateAnalysisId ?? null : null;

    return {
      ...(rest as unknown as BOQItemRecord),
      id: String(raw.id),
      projectId: String(raw.projectId),
      quantity: qty,
      rate,
      amount: eligible ? eligibility.amount : 0,
      isNSI,
      sourceOfRate: eligible
        ? parsedSource
        : parsedSource === 'Approved Rate Analysis' || parsedSource === 'Verified Official MRS Rate'
        ? defaultSource
        : parsedSource,
      rateApprovalStatus: eligible
        ? 'Approved'
        : parsedApproval === 'Approved'
        ? 'Draft'
        : parsedApproval,
      rateAnalysisId: finalRateAnalysisId,
      rateAnalysisRevisionNo: eligible && !crossProjectRa ? raw.rateAnalysisRevisionNo ?? null : null,
      rateApprovedBy: eligible ? raw.rateApprovedBy ?? null : null,
      rateApprovedAt: eligible ? raw.rateApprovedAt ?? null : null,
      isRateLocked: !eligible,
      eligibleForCertification: eligible,
      ...(financialAnomaly ? { financialAnomaly } : {}),
    };
  }

  async importBackup(
    actor: UserProfile,
    payloadOrJson: WorkspaceBackupPayload | string,
    options?: Omit<CrashSafeRestoreOptions, 'onWriteRestoreAudit'>
  ): Promise<void> {
    if (!hasPermission(actor.role, 'backup:restore')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot restore database backups.`);
    }

    const parsedPayload: WorkspaceBackupPayload =
      typeof payloadOrJson === 'string'
        ? await parseAndValidateBackupJson(payloadOrJson)
        : payloadOrJson;

    if (
      !parsedPayload ||
      parsedPayload.application !== 'CIVIL ENGINEER PRO' ||
      !parsedPayload.data ||
      typeof parsedPayload.data !== 'object'
    ) {
      throw new Error('Invalid CIVIL ENGINEER PRO backup archive.');
    }

    // Validate all 25 stores, schema bounds, prototype-pollution safety, and upgrade v1..v7 -> v8
    const upgraded = await validateAndUpgradeBackupPayload(parsedPayload);
    const anomalyWarnings: string[] = [];

    const rawProjects = Array.isArray(upgraded.data.projects) ? upgraded.data.projects : [];
    const validProjects: ProjectRecord[] = rawProjects.filter(
      (p): p is ProjectRecord =>
        Boolean(p && typeof p.id === 'string' && p.id.trim().length > 0 && typeof p.name === 'string' && p.name.trim().length > 0)
    );
    const projectIds = new Set(validProjects.map((p) => p.id));

    const rawMrs = Array.isArray(upgraded.data.mrs_rates) ? upgraded.data.mrs_rates : [];
    const validMrs: MRSRateRecord[] = rawMrs
      .filter((m): m is MRSRateRecord => Boolean(m && typeof m.id === 'string' && m.id.trim().length > 0))
      .map((m) => {
        const rateParsed = parseStrictFiniteNumber(m.compositeRate, {
          field: 'compositeRate',
          allowNegative: false,
          allowZero: false,
          negativeCode: 'NEGATIVE_COMPOSITE_RATE',
        });
        const zeroAllowedParsed = parseStrictFiniteNumber(m.compositeRate, {
          field: 'compositeRate',
          allowNegative: false,
          allowZero: true,
          negativeCode: 'NEGATIVE_COMPOSITE_RATE',
        });
        const hasEvidence =
          Boolean(m.edition?.trim()) &&
          Boolean(m.district?.trim()) &&
          Boolean(m.sourceDocument?.trim()) &&
          Boolean(m.pageReference?.trim()) &&
          Boolean(m.verifiedBy?.trim()) &&
          Boolean(m.verificationEvidence?.trim());

        if (!zeroAllowedParsed.ok) {
          const anomaly = buildFinancialAnomaly(zeroAllowedParsed, 'compositeRate', 'backup_restore');
          anomalyWarnings.push(
            `Quarantined mrs_rates/${m.id} (${m.itemCode}): ${anomaly.code} (raw=${anomaly.rawValueDescription})`
          );
          return {
            ...m,
            compositeRate: typeof m.compositeRate === 'number' ? m.compositeRate : Number.NaN,
            verificationStatus: 'Imported — Not Verified',
            verifiedBy: null,
            verifiedAt: null,
            financialAnomaly: anomaly,
          };
        }

        if (m.verificationStatus === 'Verified Official MRS Rate' && (!rateParsed.ok || !hasEvidence)) {
          return {
            ...m,
            compositeRate: zeroAllowedParsed.value,
            verificationStatus: 'Imported — Not Verified',
            verifiedBy: null,
            verifiedAt: null,
          };
        }
        return {
          ...m,
          compositeRate: zeroAllowedParsed.value,
        };
      });
    const mrsMap = new Map(validMrs.map((m) => [m.id, m]));

    const rawRateAnalyses = Array.isArray(upgraded.data.rate_analyses) ? upgraded.data.rate_analyses : [];
    const validRateAnalyses: RateAnalysisRecord[] = rawRateAnalyses
      .filter((ra): ra is RateAnalysisRecord =>
        Boolean(ra && typeof ra.id === 'string' && ra.id.trim().length > 0 && projectIds.has(ra.projectId))
      )
      .map((ra) => {
        let evalCheck: RateAnalysisCalculationResult | null;
        try {
          evalCheck = evaluateRateAnalysis(
            Array.isArray(ra.resources) ? ra.resources : [],
            Array.isArray(ra.components) ? ra.components : [],
            ra.lifecycleStatus === 'Approved' ? 'Approved' : 'Draft'
          );
        } catch {
          evalCheck = null;
        }
        const evalOk = evalCheck !== null;
        const hasApprovalEvidence =
          Boolean(ra.approvedBy?.trim()) &&
          Boolean(ra.approvedAt?.trim()) &&
          Boolean(ra.approvalNotes?.trim());

        const zeroRateAllowed =
          evalCheck !== null &&
          evalCheck.finalAnalyzedRate === 0 &&
          isValidZeroRateNsiGovernance({
            rate: 0,
            zeroRateClassification: ra.zeroRateClassification,
            zeroRateJustification: ra.zeroRateJustification,
            approvedBy: ra.approvedBy,
            approvedAt: ra.approvedAt,
            approvalNotes: ra.approvalNotes,
          }).valid;

        const canKeepApproved =
          (ra.lifecycleStatus === 'Approved' || ra.lifecycleStatus === 'Superseded') &&
          evalCheck !== null &&
          (evalCheck.finalAnalyzedRate > 0 || zeroRateAllowed) &&
          hasApprovalEvidence;

        const nextStatus: NSILifecycleStatus =
          ra.lifecycleStatus === 'Approved' || ra.lifecycleStatus === 'Superseded'
            ? canKeepApproved
              ? ra.lifecycleStatus
              : 'Draft'
            : evalOk
            ? ra.lifecycleStatus
            : 'Draft';

        return {
          ...ra,
          resources: evalCheck ? evalCheck.resourcesEvaluated : [],
          components: evalCheck ? evalCheck.componentsEvaluated : [],
          directCost: evalCheck ? evalCheck.directCost : 0,
          additionsTotal: evalCheck ? evalCheck.additionsTotal : 0,
          deductionsTotal: evalCheck ? evalCheck.deductionsTotal : 0,
          finalAnalyzedRate: evalCheck ? evalCheck.finalAnalyzedRate : 0,
          lifecycleStatus: nextStatus,
          approvedBy: canKeepApproved ? ra.approvedBy : null,
          approvedByUserId: canKeepApproved ? ra.approvedByUserId : null,
          approvedAt: canKeepApproved ? ra.approvedAt : null,
          approvedRevisionId: canKeepApproved ? ra.approvedRevisionId : null,
          approvalNotes: canKeepApproved ? ra.approvalNotes : ra.lifecycleStatus === 'Rejected' ? ra.approvalNotes : '',
        };
      });
    const raMap = new Map(validRateAnalyses.map((ra) => [ra.id, ra]));

    const rawBoq = Array.isArray(upgraded.data.boq_items) ? upgraded.data.boq_items : [];
    const validBoq: BOQItemRecord[] = rawBoq
      .filter((b): b is BOQItemRecord =>
        Boolean(b && typeof b.id === 'string' && b.id.trim().length > 0 && projectIds.has(b.projectId))
      )
      .map((b) => this.sanitizeRestoredBoqItem(b, raMap, mrsMap, anomalyWarnings));

    const rawRevisions = Array.isArray(upgraded.data.boq_revisions) ? upgraded.data.boq_revisions : [];
    const validRevisions: BOQRevisionRecord[] = rawRevisions
      .filter((r): r is BOQRevisionRecord =>
        Boolean(r && typeof r.id === 'string' && r.id.trim().length > 0 && projectIds.has(r.projectId))
      )
      .map((r) => {
        const sanitizedSnapshot = (Array.isArray(r.itemsSnapshot) ? r.itemsSnapshot : [])
          .filter((item) => item && item.projectId === r.projectId)
          .map((item) => this.sanitizeRestoredBoqItem(item, raMap, mrsMap, anomalyWarnings));
        const revValuation = summarizeBoqValuation(sanitizedSnapshot, {
          rateAnalyses: validRateAnalyses,
          mrsRates: validMrs,
          requireLinkedRateAnalysis: true,
          requireLinkedMrs: true,
          requireApprovalEvidence: true,
        });
        return {
          ...r,
          itemsSnapshot: sanitizedSnapshot,
          totalValue: revValuation.rawBoqAmount,
          approvedValue: revValuation.certifiedBoqAmount,
          unapprovedNsiValue: revValuation.lockedBoqAmount,
          itemCount: sanitizedSnapshot.length,
        };
      });

    const rawSheets = Array.isArray(upgraded.data.measurement_sheets)
      ? upgraded.data.measurement_sheets
      : [];
    const validSheets: MeasurementSheetRecord[] = rawSheets.filter(
      (s): s is MeasurementSheetRecord =>
        Boolean(s && typeof s.id === 'string' && s.id.trim().length > 0 && projectIds.has(s.projectId))
    );

    const sanitizedPayload: WorkspaceBackupPayload = {
      ...upgraded,
      data: {
        ...upgraded.data,
        projects: validProjects,
        mrs_rates: validMrs,
        rate_analyses: validRateAnalyses,
        boq_items: validBoq,
        boq_revisions: validRevisions,
        measurement_sheets: validSheets,
      },
    };

    await executeCrashSafeRestore(this.db, this.durableBackend, sanitizedPayload, {
      ...options,
      onWriteRestoreAudit: async (ctx) => {
        const now = new Date().toISOString();
        await ctx.putWithLock('audit_logs', {
          id: makeId('audit'),
          timestamp: now,
          userId: actor.id,
          userName: actor.name,
          role: actor.role,
          action: 'BACKUP',
          entityType: 'database',
          entityId: 'CivilEngineerProDB',
          summary: `Restored validated workspace backup exported at ${upgraded.exportedAt} (quarantined anomalies: ${anomalyWarnings.length}).`,
          syncState: 'pending',
        });
        for (const warning of anomalyWarnings) {
          await ctx.putWithLock('audit_logs', {
            id: makeId('audit'),
            timestamp: new Date().toISOString(),
            userId: actor.id,
            userName: actor.name,
            role: actor.role,
            action: 'SYSTEM',
            entityType: 'financial_anomaly',
            entityId: 'backup_restore',
            summary: warning,
            syncState: 'pending',
          });
        }
      },
    });
  }

  async resetToSampleWorkspace(actor: UserProfile): Promise<void> {
    if (!hasPermission(actor.role, 'backup:restore')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot reset workspace data.`);
    }
    if (this.db.withExclusiveWorkspaceLock) {
      await this.db.withExclusiveWorkspaceLock('reset', async (ctx) => {
        await seedInitialWorkspace(this.db, true, { lockCtx: ctx });
        await ctx.putWithLock('audit_logs', {
          id: makeId('audit'),
          timestamp: new Date().toISOString(),
          userId: actor.id,
          userName: actor.name,
          role: actor.role,
          action: 'SYSTEM',
          entityType: 'database',
          entityId: 'CivilEngineerProDB',
          summary: 'Reset IndexedDB stores to baseline engineering dataset.',
          syncState: 'pending',
        });
      });
      return;
    }
    await seedInitialWorkspace(this.db, true);
    await this.logAudit(
      actor,
      'SYSTEM',
      'database',
      'CivilEngineerProDB',
      'Reset IndexedDB stores to baseline engineering dataset.'
    );
  }

  async saveMRSRate(record: MRSRateRecord, actor: UserProfile): Promise<void> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify MRS rate records.`);
    }
    const now = new Date().toISOString();
    const existing = await this.db.getById('mrs_rates', record.id);
    if (record.verificationStatus === 'Verified Official MRS Rate' && existing?.verificationStatus !== 'Verified Official MRS Rate') {
      throw new Error('Security violation: Use verifyMRSRate() with documentary evidence to mark an MRS rate verified.');
    }
    const toSave: MRSRateRecord = {
      ...record,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      version: (existing?.version ?? 0) + 1,
      syncState: 'pending',
    };
    await this.db.put('mrs_rates', toSave);
    await this.enqueueSync('mrs_rates', toSave.id, existing ? 'UPDATE' : 'CREATE', toSave);
    await this.logAudit(actor, 'UPDATE', 'mrs_rate', toSave.id, `Saved MRS item ${toSave.itemCode} (${toSave.district}, ${toSave.edition}).`);
  }

  async verifyMRSRate(
    id: string,
    verificationStatus: RateSource,
    verifiedBy: string,
    evidence: string,
    actor: UserProfile
  ): Promise<void> {
    if (!hasPermission(actor.role, 'doc:approve')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot verify or approve official MRS rates.`);
    }
    if (!evidence || !evidence.trim()) {
      throw new Error('Verification evidence is required to update official MRS verification status.');
    }
    const record = await this.db.getById('mrs_rates', id);
    if (!record) throw new Error(`MRS rate record '${id}' not found.`);
    const now = new Date().toISOString();
    const updated: MRSRateRecord = {
      ...record,
      verificationStatus,
      verifiedBy: verifiedBy?.trim() || actor.name,
      verifiedAt: now,
      verificationEvidence: evidence.trim(),
      updatedAt: now,
      version: record.version + 1,
      syncState: 'pending',
    };
    await this.db.put('mrs_rates', updated);
    await this.enqueueSync('mrs_rates', updated.id, 'UPDATE', updated);
    await this.logAudit(actor, 'UPDATE', 'mrs_rate', updated.id, `Verified MRS item ${updated.itemCode} status to '${verificationStatus}'.`);
  }

  async importMRSRatesCSV(
    csvText: string,
    edition: string,
    district: string,
    sourceDoc: string,
    actor: UserProfile
  ): Promise<number> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot import MRS rates.`);
    }
    const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) throw new Error('CSV text is empty or missing header row.');

    let importedCount = 0;
    const now = new Date().toISOString();

    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',').map((p) => p.trim().replace(/^["']|["']$/g, ''));
      if (parts.length >= 7) {
        const [itemCode, department, chapter, description, unit, rateBasis, compRateStr, labRateStr, pageRef] = parts;
        const compRate = Number(compRateStr);
        if (!Number.isFinite(compRate) || compRate < 0) {
          throw new Error(`CSV Row ${i + 1}: Invalid composite rate '${compRateStr}'.`);
        }
        const labRate = labRateStr ? Number(labRateStr) : undefined;
        if (labRate !== undefined && (!Number.isFinite(labRate) || labRate < 0)) {
          throw new Error(`CSV Row ${i + 1}: Invalid labour rate '${labRateStr}'.`);
        }

        const newRecord: MRSRateRecord = {
          id: makeId('mrs'),
          edition,
          district,
          department: department || 'Buildings & Roads',
          chapter: chapter || 'Chapter 1: General',
          itemCode: itemCode || `IMP-${i}`,
          description: description || 'Imported MRS item description',
          unit: unit || 'Item',
          rateBasis: rateBasis || unit || 'Per Unit',
          compositeRate: compRate,
          labourRate: labRate,
          sourceDocument: sourceDoc || 'CSV Bulk Import',
          pageReference: pageRef || 'N/A',
          effectiveDate: now.slice(0, 10),
          verificationStatus: 'Imported — Not Verified',
          verifiedBy: null,
          verifiedAt: null,
          verificationEvidence: 'Imported via CSV wizard; pending official verification.',
          createdAt: now,
          updatedAt: now,
          version: 1,
          syncState: 'pending',
        };
        await this.db.put('mrs_rates', newRecord);
        await this.enqueueSync('mrs_rates', newRecord.id, 'CREATE', newRecord);
        importedCount++;
      }
    }

    await this.logAudit(actor, 'CREATE', 'mrs_rates_import', edition, `Imported ${importedCount} unverified MRS rate(s) for ${district} (${edition}).`);
    return importedCount;
  }

  async insertMRSRateIntoBOQ(
    projectId: string,
    mrsRateId: string,
    quantity: number,
    district: string,
    edition: string,
    actor: UserProfile
  ): Promise<BOQItemRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot insert BOQ items.`);
    }
    await this.assertProjectExists(projectId);
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Invalid takeoff quantity: must be a positive finite number.');
    }

    const mrs = await this.db.getById('mrs_rates', mrsRateId);
    if (!mrs) throw new Error(`MRS rate record '${mrsRateId}' not found.`);

    if (mrs.verificationStatus === 'Rejected' || mrs.verificationStatus === 'Superseded') {
      throw new Error(
        `Security restriction: Cannot insert MRS item '${mrs.itemCode}' because its status is '${mrs.verificationStatus}'.`
      );
    }

    if (mrs.edition !== edition) {
      throw new Error(
        `MRS edition mismatch: requested '${edition}', but MRS record '${mrs.itemCode}' belongs to '${mrs.edition}'.`
      );
    }
    if (mrs.district !== 'All Districts' && mrs.district !== district) {
      throw new Error(
        `MRS district mismatch: requested '${district}', but MRS record '${mrs.itemCode}' belongs to '${mrs.district}'.`
      );
    }

    const existingItems = await this.db.getAll('boq_items');
    const projItems = existingItems.filter((i) => i.projectId === projectId);
    const nextNo = `${projItems.length + 1}.01`;
    const now = new Date().toISOString();

    const isVerifiedOfficial = mrs.verificationStatus === 'Verified Official MRS Rate';
    const rateApprovalStatus: ApprovalStatus = isVerifiedOfficial ? 'Approved' : 'Draft';
    const isRateLocked = !isVerifiedOfficial;
    const eligibleForCertification = isVerifiedOfficial;
    const amount = eligibleForCertification ? roundQuantity(qty * mrs.compositeRate, 2) : 0;

    const newItem: BOQItemRecord = {
      id: makeId('boq'),
      projectId,
      itemNo: nextNo,
      category: mrs.chapter,
      description: `${mrs.description} [District: ${district}, Edition: ${edition}]`,
      unit: mrs.unit,
      quantity: qty,
      rate: mrs.compositeRate,
      amount,
      mrsCode: mrs.itemCode,
      isNSI: false,
      remarks: `Inserted from KPK MRS ${edition} (${district}). Source: ${mrs.sourceDocument}, Page: ${mrs.pageReference}. Status: ${mrs.verificationStatus}.`,
      chapter: mrs.chapter,
      sourceOfRate: mrs.verificationStatus,
      rateApprovalStatus,
      rateApprovedBy: isVerifiedOfficial ? mrs.verifiedBy ?? null : null,
      rateApprovedAt: isVerifiedOfficial ? mrs.verifiedAt ?? null : null,
      mrsRateId: mrs.id,
      mrsEdition: mrs.edition,
      mrsDistrict: district,
      mrsSourceDocument: mrs.sourceDocument,
      mrsPageReference: mrs.pageReference,
      isRateLocked,
      eligibleForCertification,
      revision: 1,
      sortOrder: projItems.length + 1,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('boq_items', newItem);
    await this.enqueueSync('boq_items', newItem.id, 'CREATE', newItem);
    await this.logAudit(
      actor,
      'CREATE',
      'boq_item',
      newItem.id,
      `Inserted MRS item ${newItem.mrsCode} (${mrs.verificationStatus}) into BOQ project ${projectId} at rate ${newItem.rate} (eligible=${eligibleForCertification}).`
    );
    return newItem;
  }

  private async nextRateAnalysisVersionNo(projectId: string, itemNo: string, baseVersion: number): Promise<number> {
    const all = await this.db.getAll('rate_analyses');
    const sameItemMax = all
      .filter((r) => r.projectId === projectId && r.itemNo.trim().toLowerCase() === itemNo.trim().toLowerCase())
      .reduce((max, r) => Math.max(max, r.versionNo || 1), baseVersion);
    return sameItemMax + 1;
  }

  async createRateAnalysisRevision(
    actor: UserProfile,
    sourceId: string,
    overrides?: Partial<{
      projectId: string;
      boqItemId: string | null;
      itemNo: string;
      chapter: string;
      description: string;
      unit: string;
      specification?: string;
      unitBasis?: string;
      sourceJustification: string;
      resources: RateAnalysisResourceEntry[];
      components: RateAnalysisComponent[];
    }>
  ): Promise<RateAnalysisRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot create rate analysis revisions.`);
    }
    const source = await this.db.getById('rate_analyses', sourceId);
    if (!source) {
      throw new Error(`Rate analysis '${sourceId}' not found.`);
    }

    const targetProjectId = overrides?.projectId ?? source.projectId;
    if (targetProjectId !== source.projectId) {
      throw new Error('Project isolation error: Cannot create a revision in a different project.');
    }
    await this.assertProjectExists(targetProjectId);

    const targetBoqItemId =
      overrides?.boqItemId !== undefined ? overrides.boqItemId : source.boqItemId ?? null;
    if (targetBoqItemId) {
      const boqItem = await this.db.getById('boq_items', targetBoqItemId);
      if (!boqItem) {
        throw new Error(`Linked BOQ item '${targetBoqItemId}' does not exist.`);
      }
      if (boqItem.projectId !== targetProjectId) {
        throw new Error(
          `Project isolation error: BOQ item '${targetBoqItemId}' belongs to project '${boqItem.projectId}', not '${targetProjectId}'.`
        );
      }
    }

    const itemNo = (overrides?.itemNo ?? source.itemNo).trim();
    const description = (overrides?.description ?? source.description).trim();
    const unit = (overrides?.unit ?? source.unit).trim();
    const sourceJustification = (overrides?.sourceJustification ?? source.sourceJustification).trim();
    if (!itemNo || !description || !unit) {
      throw new Error('Item number, description, and unit are required.');
    }
    if (!sourceJustification) {
      throw new Error('Mandatory source justification is required for rate analysis.');
    }

    const rawResources = overrides?.resources ?? source.resources;
    const rawComponents = overrides?.components ?? source.components;
    const evaluation = evaluateRateAnalysis(rawResources, rawComponents, 'Draft');

    const now = new Date().toISOString();
    const versionNo = await this.nextRateAnalysisVersionNo(targetProjectId, itemNo, source.versionNo);
    const newId = makeId('ra');

    const newRevision: RateAnalysisRecord = {
      id: newId,
      projectId: targetProjectId,
      boqItemId: targetBoqItemId,
      itemNo,
      chapter: (overrides?.chapter ?? source.chapter).trim(),
      description,
      unit,
      specification: (overrides?.specification ?? source.specification ?? '').trim(),
      unitBasis: (overrides?.unitBasis ?? source.unitBasis ?? '').trim(),
      lifecycleStatus: 'Draft',
      versionNo,
      previousRevisionId: source.id,
      supersededByRevisionId: null,
      supersededAt: null,
      resources: evaluation.resourcesEvaluated,
      components: evaluation.componentsEvaluated,
      directCost: evaluation.directCost,
      additionsTotal: evaluation.additionsTotal,
      deductionsTotal: evaluation.deductionsTotal,
      finalAnalyzedRate: evaluation.finalAnalyzedRate,
      sourceJustification,
      createdByUserId: actor.id,
      submittedBy: null,
      submittedByUserId: null,
      submittedAt: null,
      reviewedBy: null,
      reviewedAt: null,
      approvedBy: null,
      approvedByUserId: null,
      approvedAt: null,
      approvedRevisionId: null,
      approvalNotes: '',
      rejectedBy: null,
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionNotes: undefined,
      auditTrail: [
        {
          timestamp: now,
          action: 'CREATE_REVISION',
          author: `${actor.name} (${actor.role})`,
          role: actor.role,
          notes: `Created Draft Revision v${versionNo} from revision ${source.id} (v${source.versionNo}).`,
        },
      ],
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending',
    };

    await this.db.put('rate_analyses', newRevision);
    await this.enqueueSync('rate_analyses', newRevision.id, 'CREATE', newRevision);
    await this.logAudit(
      actor,
      'CREATE',
      'rate_analysis',
      newRevision.id,
      `Created immutable Rate Analysis Revision v${versionNo} (${newRevision.id}) from ${source.id} (v${source.versionNo}); prior revision remains preserved.`
    );
    return newRevision;
  }

  async saveRateAnalysis(
    actor: UserProfile,
    input: {
      id?: string;
      projectId: string;
      boqItemId?: string | null;
      itemNo: string;
      chapter: string;
      description: string;
      unit: string;
      specification?: string;
      unitBasis?: string;
      sourceJustification: string;
      resources: RateAnalysisResourceEntry[];
      components: RateAnalysisComponent[];
    }
  ): Promise<RateAnalysisRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot modify rate analyses.`);
    }
    await this.assertProjectExists(input.projectId);

    const itemNo = input.itemNo.trim();
    const description = input.description.trim();
    const unit = input.unit.trim();
    const sourceJustification = input.sourceJustification.trim();
    if (!itemNo || !description || !unit) {
      throw new Error('Item number, description, and unit are required.');
    }
    if (!sourceJustification) {
      throw new Error('Mandatory source justification is required for rate analysis.');
    }

    if (input.boqItemId) {
      const boqItem = await this.db.getById('boq_items', input.boqItemId);
      if (!boqItem) {
        throw new Error(`Linked BOQ item '${input.boqItemId}' does not exist.`);
      }
      if (boqItem.projectId !== input.projectId) {
        throw new Error(
          `Project isolation error: Cannot link Rate Analysis in project '${input.projectId}' to BOQ item in project '${boqItem.projectId}'.`
        );
      }
    }

    const now = new Date().toISOString();
    const existing = input.id ? await this.db.getById('rate_analyses', input.id) : undefined;
    if (input.id && !existing) {
      throw new Error(`Rate analysis '${input.id}' not found.`);
    }

    if (existing) {
      if (existing.projectId !== input.projectId) {
        throw new Error(
          `Project isolation error: Rate Analysis '${existing.id}' belongs to project '${existing.projectId}', not '${input.projectId}'.`
        );
      }
      // Immutable revisioning: Approved, Superseded, and Rejected records MUST NEVER be overwritten in-place.
      if (
        existing.lifecycleStatus === 'Approved' ||
        existing.lifecycleStatus === 'Superseded' ||
        existing.lifecycleStatus === 'Rejected'
      ) {
        return this.createRateAnalysisRevision(actor, existing.id, input);
      }
      if (existing.lifecycleStatus === 'Submitted for Review' || existing.lifecycleStatus === 'Reviewed') {
        throw new Error(
          `Cannot modify rate analysis '${existing.id}' while in '${existing.lifecycleStatus}' status.`
        );
      }
    }

    const evaluation = evaluateRateAnalysis(input.resources, input.components, 'Draft');

    const record: RateAnalysisRecord = {
      id: existing ? existing.id : makeId('ra'),
      projectId: input.projectId,
      boqItemId: input.boqItemId !== undefined ? input.boqItemId : existing?.boqItemId ?? null,
      itemNo,
      chapter: input.chapter.trim(),
      description,
      unit,
      specification: input.specification?.trim() || '',
      unitBasis: input.unitBasis?.trim() || '',
      lifecycleStatus: 'Draft',
      versionNo: existing?.versionNo ?? 1,
      previousRevisionId: existing?.previousRevisionId ?? null,
      supersededByRevisionId: existing?.supersededByRevisionId ?? null,
      supersededAt: existing?.supersededAt ?? null,
      resources: evaluation.resourcesEvaluated,
      components: evaluation.componentsEvaluated,
      directCost: evaluation.directCost,
      additionsTotal: evaluation.additionsTotal,
      deductionsTotal: evaluation.deductionsTotal,
      finalAnalyzedRate: evaluation.finalAnalyzedRate,
      sourceJustification,
      createdByUserId: existing?.createdByUserId ?? actor.id,
      submittedBy: existing?.submittedBy ?? null,
      submittedByUserId: existing?.submittedByUserId ?? null,
      submittedAt: existing?.submittedAt ?? null,
      reviewedBy: existing?.reviewedBy ?? null,
      reviewedAt: existing?.reviewedAt ?? null,
      approvedBy: null,
      approvedByUserId: null,
      approvedAt: null,
      approvedRevisionId: null,
      approvalNotes: '',
      rejectedBy: null,
      rejectedByUserId: null,
      rejectedAt: null,
      rejectionNotes: undefined,
      auditTrail: [
        ...(existing?.auditTrail ?? []),
        {
          timestamp: now,
          action: existing ? 'UPDATE' : 'CREATE',
          author: `${actor.name} (${actor.role})`,
          role: actor.role,
          notes: `Rate analysis saved (Rate: ${evaluation.finalAnalyzedRate}).`,
        },
      ],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      version: (existing?.version ?? 0) + 1,
      syncState: 'pending',
    };

    await this.db.put('rate_analyses', record);
    await this.enqueueSync('rate_analyses', record.id, existing ? 'UPDATE' : 'CREATE', record);
    await this.logAudit(
      actor,
      existing ? 'UPDATE' : 'CREATE',
      'rate_analysis',
      record.id,
      `Saved Rate Analysis ${record.itemNo} (${record.description}) - Rate: ${record.finalAnalyzedRate}`
    );
    return record;
  }

  async submitRateAnalysis(actor: UserProfile, id: string): Promise<RateAnalysisRecord> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot submit rate analyses.`);
    }
    const record = await this.db.getById('rate_analyses', id);
    if (!record) throw new Error(`Rate analysis '${id}' not found.`);
    await this.assertProjectExists(record.projectId);

    const submittableStatuses: ReadonlySet<NSILifecycleStatus> = new Set([
      'Draft',
      'Rate Required',
      'Analysis in Progress',
    ]);
    if (!submittableStatuses.has(record.lifecycleStatus)) {
      throw new Error(
        `Invalid lifecycle transition: Cannot submit rate analysis '${id}' from status '${record.lifecycleStatus}'.`
      );
    }
    if (!record.sourceJustification || !record.sourceJustification.trim()) {
      throw new Error('Mandatory source justification is required before submitting rate analysis.');
    }

    const now = new Date().toISOString();
    const updated: RateAnalysisRecord = {
      ...record,
      lifecycleStatus: 'Submitted for Review',
      submittedBy: `${actor.name} (${actor.role})`,
      submittedByUserId: actor.id,
      submittedAt: now,
      updatedAt: now,
      version: record.version + 1,
      auditTrail: [
        ...record.auditTrail,
        {
          timestamp: now,
          action: 'SUBMIT',
          author: `${actor.name} (${actor.role})`,
          role: actor.role,
          notes: 'Submitted for consultant review.',
        },
      ],
      syncState: 'pending',
    };
    await this.db.put('rate_analyses', updated);
    await this.enqueueSync('rate_analyses', updated.id, 'UPDATE', updated);
    await this.logAudit(actor, 'UPDATE', 'rate_analysis', updated.id, `Submitted rate analysis ${updated.itemNo} for review.`);
    return updated;
  }

  async approveRateAnalysis(
    actor: UserProfile,
    id: string,
    approvalNotes?: string,
    zeroRateOptions?: {
      zeroRateClassification?: ZeroRateNSIClassification;
      zeroRateJustification?: string;
    }
  ): Promise<RateAnalysisRecord> {
    if (!hasPermission(actor.role, 'rate_analysis:approve')) {
      throw new Error(
        `Permission denied: role '${actor.role}' cannot approve rate analyses (requires 'rate_analysis:approve').`
      );
    }
    const trimmedNotes = approvalNotes?.trim() ?? '';
    if (!trimmedNotes) {
      throw new Error('Mandatory approval notes / verification evidence are required to approve a rate analysis.');
    }

    const record = await this.db.getById('rate_analyses', id);
    if (!record) throw new Error(`Rate analysis '${id}' not found.`);
    await this.assertProjectExists(record.projectId);

    if (record.lifecycleStatus !== 'Submitted for Review' && record.lifecycleStatus !== 'Reviewed') {
      throw new Error(
        `Invalid lifecycle transition: Rate analysis '${id}' is '${record.lifecycleStatus}' and must be 'Submitted for Review' or 'Reviewed' before approval.`
      );
    }

    if (!record.sourceJustification || !record.sourceJustification.trim()) {
      throw new Error('Cannot approve rate analysis without mandatory source justification.');
    }

    // Separation of duties: creator or submitter cannot self-approve
    const actorTag = `${actor.name} (${actor.role})`;
    const creatorAudit = record.auditTrail.find((e) => e.action === 'CREATE' || e.action === 'CREATE_REVISION');
    if (
      (record.createdByUserId && record.createdByUserId === actor.id) ||
      (record.submittedByUserId && record.submittedByUserId === actor.id) ||
      (record.submittedBy && record.submittedBy === actorTag) ||
      (creatorAudit && creatorAudit.author === actorTag)
    ) {
      throw new Error(
        `Separation of duties violation: User '${actor.name}' cannot self-approve a rate analysis they created or submitted.`
      );
    }

    // Re-evaluate calculations at approval time to guarantee integrity
    const evalCheck = evaluateRateAnalysis(record.resources, record.components, 'Approved');

    const now = new Date().toISOString();
    let resolvedZeroRateClassification: ZeroRateNSIClassification | undefined;
    let resolvedZeroRateJustification: string | undefined;

    if (evalCheck.finalAnalyzedRate === 0) {
      resolvedZeroRateClassification =
        zeroRateOptions?.zeroRateClassification ?? record.zeroRateClassification ?? undefined;
      resolvedZeroRateJustification = (
        zeroRateOptions?.zeroRateJustification ??
        record.zeroRateJustification ??
        ''
      ).trim();

      const zeroGov = isValidZeroRateNsiGovernance({
        rate: 0,
        zeroRateClassification: resolvedZeroRateClassification,
        zeroRateJustification: resolvedZeroRateJustification,
        approvedBy: actorTag,
        approvedAt: now,
        approvalNotes: trimmedNotes,
      });
      if (!zeroGov.valid) {
        throw new Error(
          `Zero-rate NSI governance failure: ${zeroGov.reasons.join(' ')}`
        );
      }
    }

    if (record.boqItemId) {
      const boqItemCheck = await this.db.getById('boq_items', record.boqItemId);
      if (!boqItemCheck) {
        throw new Error(`Linked BOQ item '${record.boqItemId}' does not exist.`);
      }
      if (boqItemCheck.projectId !== record.projectId) {
        throw new Error(
          `Project isolation error: Rate analysis project '${record.projectId}' does not match BOQ item project '${boqItemCheck.projectId}'.`
        );
      }
    }

    // Preserve any prior approved revision immutably and transition its status to 'Superseded'
    if (record.previousRevisionId) {
      const prior = await this.db.getById('rate_analyses', record.previousRevisionId);
      if (prior && prior.projectId === record.projectId && prior.lifecycleStatus === 'Approved') {
        const supersededPrior: RateAnalysisRecord = {
          ...prior,
          lifecycleStatus: 'Superseded',
          supersededByRevisionId: record.id,
          supersededAt: now,
          updatedAt: now,
          version: prior.version + 1,
          auditTrail: [
            ...prior.auditTrail,
            {
              timestamp: now,
              action: 'SUPERSEDE',
              author: `${actor.name} (${actor.role})`,
              role: actor.role,
              notes: `Superseded by approved revision ${record.id} (v${record.versionNo}).`,
            },
          ],
          syncState: 'pending',
        };
        await this.db.put('rate_analyses', supersededPrior);
        await this.enqueueSync('rate_analyses', supersededPrior.id, 'UPDATE', supersededPrior);
      }
    }

    const updated: RateAnalysisRecord = {
      ...record,
      resources: evalCheck.resourcesEvaluated,
      components: evalCheck.componentsEvaluated,
      directCost: evalCheck.directCost,
      additionsTotal: evalCheck.additionsTotal,
      deductionsTotal: evalCheck.deductionsTotal,
      finalAnalyzedRate: evalCheck.finalAnalyzedRate,
      lifecycleStatus: 'Approved',
      approvedBy: actorTag,
      approvedByUserId: actor.id,
      approvedAt: now,
      approvedRevisionId: record.id,
      approvalNotes: trimmedNotes,
      ...(resolvedZeroRateClassification
        ? {
            zeroRateClassification: resolvedZeroRateClassification,
            zeroRateJustification: resolvedZeroRateJustification,
          }
        : {}),
      updatedAt: now,
      version: record.version + 1,
      auditTrail: [
        ...record.auditTrail,
        {
          timestamp: now,
          action: 'APPROVE',
          author: actorTag,
          role: actor.role,
          notes: trimmedNotes,
        },
      ],
      syncState: 'pending',
    };

    await this.db.put('rate_analyses', updated);
    await this.enqueueSync('rate_analyses', updated.id, 'UPDATE', updated);

    if (updated.boqItemId) {
      const boqItem = await this.db.getById('boq_items', updated.boqItemId);
      if (boqItem && boqItem.projectId === updated.projectId) {
        const newAmt = roundQuantity(boqItem.quantity * updated.finalAnalyzedRate, 2);
        const updatedBoq: BOQItemRecord = {
          ...boqItem,
          rate: updated.finalAnalyzedRate,
          amount: newAmt,
          isNSI: true,
          rateApprovalStatus: 'Approved',
          sourceOfRate: 'Approved Rate Analysis',
          rateAnalysisId: updated.id,
          rateAnalysisRevisionNo: updated.versionNo,
          rateApprovedBy: actorTag,
          rateApprovedAt: now,
          ...(resolvedZeroRateClassification
            ? {
                zeroRateClassification: resolvedZeroRateClassification,
                zeroRateJustification: resolvedZeroRateJustification,
              }
            : {}),
          isRateLocked: false,
          eligibleForCertification: true,
          updatedAt: now,
          version: boqItem.version + 1,
          syncState: 'pending',
        };
        await this.db.put('boq_items', updatedBoq);
        await this.enqueueSync('boq_items', updatedBoq.id, 'UPDATE', updatedBoq);
      }
    }

    await this.logAudit(
      actor,
      'UPDATE',
      'rate_analysis',
      updated.id,
      `Approved rate analysis ${updated.itemNo} (v${updated.versionNo}) at rate ${updated.finalAnalyzedRate}.`
    );
    return updated;
  }

  async rejectRateAnalysis(
    actor: UserProfile,
    id: string,
    rejectionNotes?: string
  ): Promise<RateAnalysisRecord> {
    if (!hasPermission(actor.role, 'rate_analysis:approve')) {
      throw new Error(
        `Permission denied: role '${actor.role}' cannot reject rate analyses (requires 'rate_analysis:approve').`
      );
    }
    const trimmedNotes = rejectionNotes?.trim() ?? '';
    if (!trimmedNotes) {
      throw new Error('Mandatory rejection notes / reason are required to reject a rate analysis.');
    }

    const record = await this.db.getById('rate_analyses', id);
    if (!record) throw new Error(`Rate analysis '${id}' not found.`);
    await this.assertProjectExists(record.projectId);

    if (record.lifecycleStatus !== 'Submitted for Review' && record.lifecycleStatus !== 'Reviewed') {
      throw new Error(
        `Invalid lifecycle transition: Cannot reject rate analysis '${id}' from status '${record.lifecycleStatus}'.`
      );
    }

    const now = new Date().toISOString();
    const actorTag = `${actor.name} (${actor.role})`;
    const updated: RateAnalysisRecord = {
      ...record,
      lifecycleStatus: 'Rejected',
      rejectedBy: actorTag,
      rejectedByUserId: actor.id,
      rejectedAt: now,
      rejectionNotes: trimmedNotes,
      approvalNotes: trimmedNotes,
      updatedAt: now,
      version: record.version + 1,
      auditTrail: [
        ...record.auditTrail,
        {
          timestamp: now,
          action: 'REJECT',
          author: actorTag,
          role: actor.role,
          notes: trimmedNotes,
        },
      ],
      syncState: 'pending',
    };

    await this.db.put('rate_analyses', updated);
    await this.enqueueSync('rate_analyses', updated.id, 'UPDATE', updated);

    if (updated.boqItemId) {
      const boqItem = await this.db.getById('boq_items', updated.boqItemId);
      if (
        boqItem &&
        boqItem.projectId === updated.projectId &&
        (boqItem.rateAnalysisId === updated.id ||
          (!boqItem.rateAnalysisId && boqItem.rateApprovalStatus !== 'Approved'))
      ) {
        const updatedBoq: BOQItemRecord = {
          ...boqItem,
          amount: 0,
          rateApprovalStatus: 'Rejected',
          sourceOfRate: 'Rejected',
          rateAnalysisId: updated.id,
          rateApprovedBy: null,
          rateApprovedAt: null,
          isRateLocked: true,
          eligibleForCertification: false,
          updatedAt: now,
          version: boqItem.version + 1,
          syncState: 'pending',
        };
        await this.db.put('boq_items', updatedBoq);
        await this.enqueueSync('boq_items', updatedBoq.id, 'UPDATE', updatedBoq);
      }
    }

    await this.logAudit(actor, 'UPDATE', 'rate_analysis', updated.id, `Rejected rate analysis ${updated.itemNo}.`);
    return updated;
  }

  async deleteRateAnalysis(actor: UserProfile, id: string): Promise<void> {
    if (!hasPermission(actor.role, 'boq:edit')) {
      throw new Error(`Permission denied: role '${actor.role}' cannot delete rate analyses.`);
    }
    const existing = await this.db.getById('rate_analyses', id);
    if (!existing) {
      throw new Error(`Rate analysis '${id}' not found.`);
    }
    if (existing.lifecycleStatus === 'Approved' || existing.lifecycleStatus === 'Superseded') {
      throw new Error(
        `Immutable audit policy: Rate analysis '${id}' is '${existing.lifecycleStatus}' and cannot be permanently deleted.`
      );
    }
    await this.db.delete('rate_analyses', id);
    await this.enqueueSync('rate_analyses', id, 'DELETE', existing);
    await this.logAudit(actor, 'DELETE', 'rate_analysis', id, `Deleted rate analysis ${id}`);
  }
}
