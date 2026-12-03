import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { IndexedDbStorageAdapter } from '../db/indexedDb';
import type { WorkspaceBackupPayload } from '../db/storageAdapter';
import {
  APP_THEME_STORAGE_KEY,
  LEGACY_BLUEPRINT_STORAGE_KEY,
  initThemeClassFromStorage,
  switchAppThemeClassWithTransition,
  toggleAppThemeClass,
  type AppThemeClass,
} from '../services/themeMode';
import { validateUploadFile } from '../services/domainValidators';
import {
  WorkspaceRecoveryBlockedError,
  WorkspaceService,
  type WorkspaceSnapshot,
} from '../services/workspaceService';
import type { StartupRecoveryOutcome } from '../services/backupValidator';
import { defaultConnectivityStore } from '../services/connectivityPersistence';
import {
  countPersistedWorkspaceRecords,
  resolveLastIndexedDbSyncAt,
  type ConnectivityStateRecord,
} from '../services/syncStatus';
import type {
  AgentRecord,
  AppSettingsRecord,
  AutomationWorkflowRecord,
  BOQItemRecord,
  BOQRevisionRecord,
  BusinessEntryRecord,
  CadRecord,
  CalculationRecord,
  ContractRecord,
  DocumentRecord,
  DocumentStatus,
  DocumentType,
  GisLayerRecord,
  KnowledgeNoteRecord,
  MeasurementSheetRecord,
  ModuleId,
  MRSRateRecord,
  RateAnalysisRecord,
  RateAnalysisResourceEntry,
  RateAnalysisComponent,
  PluginManifestRecord,
  ProjectRecord,
  ProjectStatus,
  QaqcRecord,
  RateSource,
  StudioSceneRecord,
  SurveyPointRecord,
  TaskRecord,
  ThemeMode,
  UnitSystem,
  UserProfile,
} from '../types/domain';

export interface BackendHealth {
  reachable: boolean;
  service?: string;
  version?: string;
  nodeVersion?: string;
  uptimeSeconds?: number;
  providers?: {
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    ollamaConfigured: boolean;
  };
  checkedAt: string;
}

export interface StorageEstimateInfo {
  usageMb: number | null;
  quotaMb: number | null;
}

interface AppContextValue {
  loading: boolean;
  error: string | null;
  clearError: () => void;
  snapshot: WorkspaceSnapshot | null;
  activeModule: ModuleId;
  setActiveModule: (id: ModuleId) => void;
  activeUser: UserProfile | null;
  activeProject: ProjectRecord | null;
  setActiveProjectId: (projectId: string | null) => Promise<void>;
  switchUser: (userId: string) => Promise<void>;
  toggleTheme: () => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  appThemeClass: AppThemeClass;
  setAppThemeClass: (mode: AppThemeClass) => AppThemeClass;
  toggleBlueprintMode: () => AppThemeClass;
  setUnitSystem: (units: UnitSystem) => Promise<void>;
  updateSettings: (patch: Partial<AppSettingsRecord>) => Promise<void>;
  createProject: (input: {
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
  }) => Promise<ProjectRecord>;
  updateProject: (
    projectId: string,
    input: Parameters<WorkspaceService['updateProject']>[2]
  ) => Promise<ProjectRecord>;
  deleteProject: (projectId: string) => Promise<void>;
  updateProjectCoordinates: (
    projectId: string,
    coords: {
      lat: number;
      lng: number;
      accuracyM?: number;
      source?: 'geolocation' | 'manual' | 'gazetteer';
    }
  ) => Promise<ProjectRecord>;
  syncNow: () => Promise<{ synced: number; message: string }>;
  exportBackup: () => Promise<WorkspaceBackupPayload>;
  importBackup: (payloadOrJson: WorkspaceBackupPayload | string) => Promise<void>;
  resetWorkspace: () => Promise<void>;
  recoveryBlockedState: StartupRecoveryOutcome | null;
  refreshHealth: () => Promise<void>;
  isOnline: boolean;
  indexedDbSupported: boolean;
  connectivityRecord: ConnectivityStateRecord | null;
  lastIndexedDbWriteAt: string | null;
  lastIndexedDbSyncAt: string | null;
  backendHealth: BackendHealth;
  storageInfo: StorageEstimateInfo;
  mobileViewMode: 'inspect' | 'datasheet';
  setMobileViewMode: (mode: 'inspect' | 'datasheet') => void;
  // Document Management (Local IndexedDB)
  createDocument: (input: {
    projectId: string;
    docNo: string;
    type: DocumentType;
    title: string;
    revision?: string;
    status: DocumentStatus;
    file?: File | null;
    onProgress?: (pct: number) => void;
  }) => Promise<DocumentRecord>;
  attachFileToDocument: (
    docId: string,
    file: File,
    onProgress?: (pct: number) => void
  ) => Promise<DocumentRecord>;
  deleteDocument: (docId: string) => Promise<void>;
  // Phase 06 & Phase 5B: Engineering Sub-Resources (BOQ, Revisions, Measurement Sheets, Calculations, Survey Points)
  createBoqItem: (input: Parameters<WorkspaceService['createBoqItem']>[1]) => Promise<BOQItemRecord>;
  importBoqItems: (
    input: Parameters<WorkspaceService['importBoqItemsBatch']>[1]
  ) => Promise<BOQItemRecord[]>;
  updateBoqItem: (
    itemId: string,
    patch: Parameters<WorkspaceService['updateBoqItem']>[2]
  ) => Promise<BOQItemRecord>;
  deleteBoqItem: (itemId: string) => Promise<void>;
  reorderBoqItems: (projectId: string, orderedItemIds: string[]) => Promise<void>;
  createBoqRevision: (
    projectId: string,
    revisionLabel: string,
    title: string,
    changesSummary: string
  ) => Promise<BOQRevisionRecord>;
  createMeasurementSheet: (
    input: Parameters<WorkspaceService['createMeasurementSheet']>[1]
  ) => Promise<MeasurementSheetRecord>;
  updateMeasurementSheet: (
    sheetId: string,
    patch: Parameters<WorkspaceService['updateMeasurementSheet']>[2]
  ) => Promise<MeasurementSheetRecord>;
  deleteMeasurementSheet: (sheetId: string) => Promise<void>;
  syncMeasurementToBoq: (
    sheetId: string
  ) => Promise<{ boqItem: BOQItemRecord; sheet: MeasurementSheetRecord }>;
  saveMRSRate: (record: MRSRateRecord) => Promise<void>;
  verifyMRSRate: (id: string, status: RateSource, evidence: string) => Promise<void>;
  importMRSRatesCSV: (csvText: string, edition: string, district: string, sourceDoc: string) => Promise<number>;
  insertMRSRateIntoBOQ: (projectId: string, mrsRateId: string, quantity: number, district: string, edition: string) => Promise<BOQItemRecord>;
  saveRateAnalysis: (input: {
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
  }) => Promise<RateAnalysisRecord>;
  submitRateAnalysis: (id: string) => Promise<RateAnalysisRecord>;
  approveRateAnalysis: (id: string, notes?: string) => Promise<RateAnalysisRecord>;
  rejectRateAnalysis: (id: string, notes?: string) => Promise<RateAnalysisRecord>;
  deleteRateAnalysis: (id: string) => Promise<void>;
  createCalculation: (input: {
    projectId: string;
    module: CalculationRecord['module'];
    title: string;
    code: string;
    inputs: Record<string, number | string>;
    results: Record<string, number | string>;
    status: CalculationRecord['status'];
  }) => Promise<CalculationRecord>;
  deleteCalculation: (calcId: string) => Promise<void>;
  createSurveyPoint: (input: {
    projectId: string;
    pointNo: string;
    easting: number;
    northing: number;
    elevation: number;
    code?: string;
    description?: string;
    datum?: string;
  }) => Promise<SurveyPointRecord>;
  deleteSurveyPoint: (pointId: string) => Promise<void>;
  // Phase 07: CPM Tasks, QA/QC & HSE, Architecture/CAD Exchange
  createTask: (input: Parameters<WorkspaceService['createTask']>[1]) => Promise<TaskRecord>;
  importTasks: (
    projectId: string,
    activities: Parameters<WorkspaceService['importTasksBatch']>[2],
    options?: Parameters<WorkspaceService['importTasksBatch']>[3]
  ) => Promise<TaskRecord[]>;
  updateTask: (taskId: string, patch: Partial<TaskRecord>) => Promise<TaskRecord>;
  deleteTask: (taskId: string) => Promise<void>;
  createQaqcRecord: (
    input: Parameters<WorkspaceService['createQaqcRecord']>[1]
  ) => Promise<QaqcRecord>;
  updateQaqcRecord: (recordId: string, patch: Partial<QaqcRecord>) => Promise<QaqcRecord>;
  deleteQaqcRecord: (recordId: string) => Promise<void>;
  createCadRecord: (
    input: Parameters<WorkspaceService['createCadRecord']>[1]
  ) => Promise<CadRecord>;
  deleteCadRecord: (cadId: string) => Promise<void>;
  // Phase 09: GIS Overlays & 3D Studio Scenes
  createGisLayer: (
    input: Parameters<WorkspaceService['createGisLayer']>[1]
  ) => Promise<GisLayerRecord>;
  updateGisLayer: (
    layerId: string,
    patch: Parameters<WorkspaceService['updateGisLayer']>[2]
  ) => Promise<GisLayerRecord>;
  deleteGisLayer: (layerId: string) => Promise<void>;
  createStudioScene: (
    input: Parameters<WorkspaceService['createStudioScene']>[1]
  ) => Promise<StudioSceneRecord>;
  deleteStudioScene: (sceneId: string) => Promise<void>;
  // Phase 08: Contracts, Business, Knowledge, AI Agents, Automation, Plugins
  createContractRecord: (
    input: Parameters<WorkspaceService['createContractRecord']>[1]
  ) => Promise<ContractRecord>;
  updateContractRecord: (contractId: string, patch: Partial<ContractRecord>) => Promise<ContractRecord>;
  deleteContractRecord: (contractId: string) => Promise<void>;
  createBusinessEntry: (
    input: Parameters<WorkspaceService['createBusinessEntry']>[1]
  ) => Promise<BusinessEntryRecord>;
  updateBusinessEntry: (entryId: string, patch: Partial<BusinessEntryRecord>) => Promise<BusinessEntryRecord>;
  deleteBusinessEntry: (entryId: string) => Promise<void>;
  createKnowledgeNote: (
    input: Parameters<WorkspaceService['createKnowledgeNote']>[1]
  ) => Promise<KnowledgeNoteRecord>;
  deleteKnowledgeNote: (noteId: string) => Promise<void>;
  saveAutomationWorkflow: (
    input: Parameters<WorkspaceService['saveAutomationWorkflow']>[1]
  ) => Promise<AutomationWorkflowRecord>;
  runAutomationWorkflow: (
    workflowId: string
  ) => Promise<{ workflow: AutomationWorkflowRecord; outcomeSummary: string; triggered: boolean }>;
  toggleAutomationWorkflow: (workflowId: string) => Promise<AutomationWorkflowRecord>;
  deleteAutomationWorkflow: (workflowId: string) => Promise<void>;
  togglePlugin: (pluginId: string) => Promise<PluginManifestRecord>;
  registerPlugin: (
    input: Parameters<WorkspaceService['registerPlugin']>[1]
  ) => Promise<PluginManifestRecord>;
  updateAgentState: (
    agentId: string,
    patch: Partial<Pick<AgentRecord, 'status' | 'lastTask' | 'assignedModel'>>
  ) => Promise<AgentRecord>;
}

const AppStateContext = createContext<AppContextValue | null>(null);

const dbAdapter = new IndexedDbStorageAdapter();
const workspaceService = new WorkspaceService(dbAdapter);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [activeModule, setActiveModuleState] = useState<ModuleId>('dashboard');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [mobileViewMode, setMobileViewMode] = useState<'inspect' | 'datasheet'>('inspect');
  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo>({
    usageMb: null,
    quotaMb: null,
  });
  const [backendHealth, setBackendHealth] = useState<BackendHealth>({
    reachable: false,
    checkedAt: new Date().toISOString(),
  });
  const [lastLocalSyncAt, setLastLocalSyncAt] = useState<string | null>(null);
  const [lastIndexedDbWriteAt, setLastIndexedDbWriteAt] = useState<string | null>(null);
  const [connectivityRecord, setConnectivityRecord] = useState<ConnectivityStateRecord | null>(null);
  const [recoveryBlockedState, setRecoveryBlockedState] = useState<StartupRecoveryOutcome | null>(null);

  const indexedDbSupported = defaultConnectivityStore.isSupported();
  const connectivityRecordRef = useRef<ConnectivityStateRecord | null>(null);
  useEffect(() => {
    connectivityRecordRef.current = connectivityRecord;
  }, [connectivityRecord]);

  const workspaceFreezeRef = useRef(false);

  const [appThemeClass, setAppThemeClassState] = useState<AppThemeClass>(() =>
    initThemeClassFromStorage()
  );
  const appThemeClassRef = useRef<AppThemeClass>(appThemeClass);

  const setAppThemeClass = useCallback((mode: AppThemeClass): AppThemeClass => {
    const applied = switchAppThemeClassWithTransition(mode);
    appThemeClassRef.current = applied;
    setAppThemeClassState(applied);
    return applied;
  }, []);

  const toggleBlueprintMode = useCallback((): AppThemeClass => {
    const next = toggleAppThemeClass(appThemeClassRef.current);
    const applied = switchAppThemeClassWithTransition(next);
    appThemeClassRef.current = applied;
    setAppThemeClassState(applied);
    return applied;
  }, []);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === APP_THEME_STORAGE_KEY ||
        event.key === LEGACY_BLUEPRINT_STORAGE_KEY ||
        event.key === null
      ) {
        const synced = initThemeClassFromStorage();
        appThemeClassRef.current = synced;
        setAppThemeClassState(synced);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const applyThemeClass = useCallback((theme: ThemeMode) => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    initThemeClassFromStorage(root);
  }, []);

  const refreshStorageEstimate = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        setStorageInfo({
          usageMb: est.usage !== undefined ? Math.round((est.usage / (1024 * 1024)) * 100) / 100 : null,
          quotaMb: est.quota !== undefined ? Math.round(est.quota / (1024 * 1024)) : null,
        });
      } catch {
        // Storage estimate unavailable in restricted contexts
      }
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setBackendHealth({
        reachable: Boolean(data.ok),
        service: data.service,
        version: data.version,
        nodeVersion: data.nodeVersion,
        uptimeSeconds: data.uptimeSeconds,
        providers: data.providers,
        checkedAt: new Date().toISOString(),
      });
    } catch {
      setBackendHealth({
        reachable: false,
        checkedAt: new Date().toISOString(),
      });
    }
  }, []);

  const reloadSnapshot = useCallback(async () => {
    const next = await workspaceService.getSnapshot();
    setSnapshot(next);
    setLastIndexedDbWriteAt(new Date().toISOString());
    applyThemeClass(next.settings.theme);
    await refreshStorageEstimate();
  }, [applyThemeClass, refreshStorageEstimate]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [initial, previousConnectivity] = await Promise.all([
          workspaceService.initialize(),
          defaultConnectivityStore.load(),
        ]);
        if (!mounted) return;
        setRecoveryBlockedState(null);
        setSnapshot(initial);
        const nowIso = new Date().toISOString();
        setLastIndexedDbWriteAt(nowIso);
        if (previousConnectivity) {
          setConnectivityRecord(previousConnectivity);
        }
        applyThemeClass(initial.settings.theme);
        await Promise.all([refreshStorageEstimate(), refreshHealth()]);
      } catch (err) {
        if (!mounted) return;
        if (err instanceof WorkspaceRecoveryBlockedError) {
          setRecoveryBlockedState(err.outcome);
        }
        setError(err instanceof Error ? err.message : 'Failed to initialize offline database.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    const handleOnline = () => {
      setIsOnline(true);
      void refreshHealth();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setBackendHealth((prev) => ({
        ...prev,
        reachable: false,
        checkedAt: new Date().toISOString(),
      }));
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [applyThemeClass, refreshHealth, refreshStorageEstimate]);

  const resolvedLastIndexedDbSyncAt = useMemo(
    () => resolveLastIndexedDbSyncAt(null, lastLocalSyncAt, snapshot?.auditLogs ?? []),
    [lastLocalSyncAt, snapshot?.auditLogs]
  );

  // Persist online/offline & IndexedDB local persistence telemetry into IndexedDB
  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    const persistenceHealth = !indexedDbSupported
      ? 'unavailable'
      : snapshot
      ? (snapshot.metrics.conflictSyncCount ?? 0) > 0
        ? 'degraded'
        : 'ready'
      : 'degraded';

    void defaultConnectivityStore
      .persist(connectivityRecordRef.current, {
        isOnline,
        persistenceHealth,
        schemaVersion: snapshot?.schemaVersion ?? 0,
        persistedRecordCount: countPersistedWorkspaceRecords(snapshot),
        pendingSyncCount: snapshot?.metrics.pendingSyncCount ?? 0,
        conflictSyncCount: snapshot?.metrics.conflictSyncCount ?? 0,
        lastSyncedAt: resolvedLastIndexedDbSyncAt,
      })
      .then(({ record }) => {
        if (!cancelled) {
          setConnectivityRecord(record);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    loading,
    indexedDbSupported,
    isOnline,
    snapshot,
    resolvedLastIndexedDbSyncAt,
    lastIndexedDbWriteAt,
  ]);

  const activeUser = useMemo<UserProfile | null>(() => {
    if (!snapshot) return null;
    return (
      snapshot.users.find((u) => u.id === snapshot.settings.activeUserId) ??
      snapshot.users[0] ??
      null
    );
  }, [snapshot]);

  const activeProject = useMemo(() => {
    if (!snapshot || !snapshot.settings.activeProjectId) return null;
    return snapshot.projects.find((p) => p.id === snapshot.settings.activeProjectId) ?? null;
  }, [snapshot]);

  const requireActor = useCallback((): UserProfile => {
    if (!activeUser) throw new Error('No active user profile loaded.');
    return activeUser;
  }, [activeUser]);

  const setActiveModule = useCallback((id: ModuleId) => {
    setActiveModuleState(id);
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettingsRecord>) => {
      try {
        const actor = requireActor();
        await workspaceService.updateSettings(actor, patch);
        await reloadSnapshot();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update settings.');
      }
    },
    [reloadSnapshot, requireActor]
  );

  const toggleTheme = useCallback(async () => {
    const nextTheme: ThemeMode = snapshot?.settings.theme === 'dark' ? 'light' : 'dark';
    await updateSettings({ theme: nextTheme });
  }, [snapshot?.settings.theme, updateSettings]);

  const setTheme = useCallback(
    async (theme: ThemeMode) => {
      await updateSettings({ theme });
    },
    [updateSettings]
  );

  const setUnitSystem = useCallback(
    async (unitSystem: UnitSystem) => {
      await updateSettings({ unitSystem });
    },
    [updateSettings]
  );

  const setActiveProjectId = useCallback(
    async (projectId: string | null) => {
      await updateSettings({ activeProjectId: projectId });
    },
    [updateSettings]
  );

  const switchUser = useCallback(
    async (userId: string) => {
      await updateSettings({ activeUserId: userId });
    },
    [updateSettings]
  );

  const createProject = useCallback(
    async (input: Parameters<WorkspaceService['createProject']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createProject(actor, input);
      await workspaceService.updateSettings(actor, { activeProjectId: created.id });
      await reloadSnapshot();
      return created;
    },
    [reloadSnapshot, requireActor]
  );

  const updateProject = useCallback(
    async (
      projectId: string,
      input: Parameters<WorkspaceService['updateProject']>[2]
    ) => {
      const actor = requireActor();
      const updated = await workspaceService.updateProject(actor, projectId, input);
      await reloadSnapshot();
      return updated;
    },
    [reloadSnapshot, requireActor]
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      const actor = requireActor();
      await workspaceService.deleteProject(actor, projectId);
      if (snapshot?.settings.activeProjectId === projectId) {
        await workspaceService.updateSettings(actor, { activeProjectId: null });
      }
      await reloadSnapshot();
    },
    [reloadSnapshot, requireActor, snapshot?.settings.activeProjectId]
  );

  const updateProjectCoordinates = useCallback(
    async (
      projectId: string,
      coords: {
        lat: number;
        lng: number;
        accuracyM?: number;
        source?: 'geolocation' | 'manual' | 'gazetteer';
      }
    ) => {
      const actor = requireActor();
      const updated = await workspaceService.updateProjectCoordinates(actor, projectId, coords);
      await reloadSnapshot();
      return updated;
    },
    [reloadSnapshot, requireActor]
  );

  const syncNow = useCallback(async () => {
    if (!isOnline) {
      return { synced: 0, message: 'Offline: changes remain safely queued in IndexedDB.' };
    }
    const actor = requireActor();
    const pendingCount = snapshot?.metrics.pendingSyncCount ?? 0;

    let gatewayAck = false;
    try {
      const res = await fetch('/api/sync/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingCount, clientTime: new Date().toISOString() }),
      });
      gatewayAck = res.ok;
    } catch {
      // Static deployments (e.g. GitHub Pages) run purely in browser IndexedDB mode
    }

    const synced = await workspaceService.markSyncQueueAcknowledged(actor);
    setLastLocalSyncAt(new Date().toISOString());
    await reloadSnapshot();
    await refreshHealth();
    return {
      synced,
      message:
        synced > 0
          ? gatewayAck
            ? `Acknowledged ${synced} local change(s) with local sync gateway.`
            : `Committed ${synced} pending change(s) to local IndexedDB storage.`
          : 'Local IndexedDB workspace is up to date (0 pending).',
    };
  }, [
    isOnline,
    refreshHealth,
    reloadSnapshot,
    requireActor,
    snapshot?.metrics.pendingSyncCount,
  ]);

  const createDocument = useCallback(
    async (input: {
      projectId: string;
      docNo: string;
      type: DocumentType;
      title: string;
      revision?: string;
      status: DocumentStatus;
      file?: File | null;
      onProgress?: (pct: number) => void;
    }) => {
      const actor = requireActor();
      let fileMeta: { fileName?: string; mimeType?: string; fileSize?: number; downloadUrl?: string } = {};
      if (input.file) {
        const validation = validateUploadFile(input.file);
        if (!validation.valid) {
          throw new Error(validation.errors.join(' ') || 'Unsupported file attachment.');
        }
        input.onProgress?.(50);
        fileMeta = {
          fileName: validation.sanitizedName,
          mimeType: validation.contentType,
          fileSize: input.file.size,
          downloadUrl: URL.createObjectURL(input.file),
        };
      }

      const created = await workspaceService.createDocument(actor, {
        projectId: input.projectId,
        docNo: input.docNo,
        type: input.type,
        title: input.title,
        revision: input.revision,
        status: input.status,
      });

      if (input.file) {
        const updated = await workspaceService.updateDocument(actor, created.id, {
          ...fileMeta,
          syncState: 'synced',
        });
        input.onProgress?.(100);
        await reloadSnapshot();
        return updated;
      }

      await reloadSnapshot();
      return created;
    },
    [reloadSnapshot, requireActor]
  );

  const attachFileToDocument = useCallback(
    async (docId: string, file: File, onProgress?: (pct: number) => void) => {
      const actor = requireActor();
      const validation = validateUploadFile(file);
      if (!validation.valid) {
        throw new Error(validation.errors.join(' ') || 'Unsupported file attachment.');
      }
      const existing = await dbAdapter.getById('documents', docId);
      if (!existing) {
        throw new Error('Selected document record was not found.');
      }
      onProgress?.(50);
      const updated = await workspaceService.updateDocument(actor, docId, {
        fileName: validation.sanitizedName,
        mimeType: validation.contentType,
        fileSize: file.size,
        downloadUrl: URL.createObjectURL(file),
        syncState: 'synced',
      });
      onProgress?.(100);
      await reloadSnapshot();
      return updated;
    },
    [reloadSnapshot, requireActor]
  );

  const deleteDocument = useCallback(
    async (docId: string) => {
      const actor = requireActor();
      await workspaceService.deleteDocument(actor, docId);
      await reloadSnapshot();
    },
    [reloadSnapshot, requireActor]
  );

  const flushCloudIfConnected = useCallback(async () => {
    // Local-first IndexedDB persistence: mutations are committed immediately in IndexedDB
  }, []);

  const createBoqItem = useCallback(
    async (input: Parameters<WorkspaceService['createBoqItem']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createBoqItem(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const importBoqItems = useCallback(
    async (input: Parameters<WorkspaceService['importBoqItemsBatch']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.importBoqItemsBatch(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateBoqItem = useCallback(
    async (
      itemId: string,
      patch: Parameters<WorkspaceService['updateBoqItem']>[2]
    ) => {
      const actor = requireActor();
      const updated = await workspaceService.updateBoqItem(actor, itemId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteBoqItem = useCallback(
    async (itemId: string) => {
      const actor = requireActor();
      await workspaceService.deleteBoqItem(actor, itemId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const reorderBoqItems = useCallback(
    async (projectId: string, orderedItemIds: string[]) => {
      const actor = requireActor();
      await workspaceService.reorderBoqItems(actor, projectId, orderedItemIds);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const saveMRSRate = useCallback(
    async (record: MRSRateRecord) => {
      const actor = requireActor();
      await workspaceService.saveMRSRate(record, actor);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const verifyMRSRate = useCallback(
    async (id: string, status: RateSource, evidence: string) => {
      const actor = requireActor();
      await workspaceService.verifyMRSRate(id, status, actor.name, evidence, actor);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const importMRSRatesCSV = useCallback(
    async (csvText: string, edition: string, district: string, sourceDoc: string) => {
      const actor = requireActor();
      const count = await workspaceService.importMRSRatesCSV(csvText, edition, district, sourceDoc, actor);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return count;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const insertMRSRateIntoBOQ = useCallback(
    async (projectId: string, mrsRateId: string, quantity: number, district: string, edition: string) => {
      const actor = requireActor();
      const item = await workspaceService.insertMRSRateIntoBOQ(projectId, mrsRateId, quantity, district, edition, actor);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return item;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const saveRateAnalysis = useCallback(
    async (input: Parameters<WorkspaceService['saveRateAnalysis']>[1]) => {
      const actor = requireActor();
      const res = await workspaceService.saveRateAnalysis(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return res;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const submitRateAnalysis = useCallback(
    async (id: string) => {
      const actor = requireActor();
      const res = await workspaceService.submitRateAnalysis(actor, id);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return res;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const approveRateAnalysis = useCallback(
    async (id: string, notes?: string) => {
      const actor = requireActor();
      const res = await workspaceService.approveRateAnalysis(actor, id, notes);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return res;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const rejectRateAnalysis = useCallback(
    async (id: string, notes?: string) => {
      const actor = requireActor();
      const res = await workspaceService.rejectRateAnalysis(actor, id, notes);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return res;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteRateAnalysis = useCallback(
    async (id: string) => {
      const actor = requireActor();
      await workspaceService.deleteRateAnalysis(actor, id);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createBoqRevision = useCallback(
    async (
      projectId: string,
      revisionLabel: string,
      title: string,
      changesSummary: string
    ) => {
      const actor = requireActor();
      const rev = await workspaceService.createBoqRevision(
        actor,
        projectId,
        revisionLabel,
        title,
        changesSummary
      );
      await flushCloudIfConnected();
      await reloadSnapshot();
      return rev;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createMeasurementSheet = useCallback(
    async (input: Parameters<WorkspaceService['createMeasurementSheet']>[1]) => {
      const actor = requireActor();
      const sheet = await workspaceService.createMeasurementSheet(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return sheet;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateMeasurementSheet = useCallback(
    async (
      sheetId: string,
      patch: Parameters<WorkspaceService['updateMeasurementSheet']>[2]
    ) => {
      const actor = requireActor();
      const sheet = await workspaceService.updateMeasurementSheet(actor, sheetId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return sheet;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteMeasurementSheet = useCallback(
    async (sheetId: string) => {
      const actor = requireActor();
      await workspaceService.deleteMeasurementSheet(actor, sheetId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const syncMeasurementToBoq = useCallback(
    async (sheetId: string) => {
      const actor = requireActor();
      const res = await workspaceService.syncMeasurementToBoq(actor, sheetId);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return res;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createCalculation = useCallback(
    async (input: Parameters<WorkspaceService['createCalculation']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createCalculation(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteCalculation = useCallback(
    async (calcId: string) => {
      const actor = requireActor();
      await workspaceService.deleteCalculation(actor, calcId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createSurveyPoint = useCallback(
    async (input: Parameters<WorkspaceService['createSurveyPoint']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createSurveyPoint(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteSurveyPoint = useCallback(
    async (pointId: string) => {
      const actor = requireActor();
      await workspaceService.deleteSurveyPoint(actor, pointId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createTask = useCallback(
    async (input: Parameters<WorkspaceService['createTask']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createTask(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const importTasks = useCallback(
    async (
      projectId: string,
      activities: Parameters<WorkspaceService['importTasksBatch']>[2],
      options?: Parameters<WorkspaceService['importTasksBatch']>[3]
    ) => {
      const actor = requireActor();
      const imported = await workspaceService.importTasksBatch(
        actor,
        projectId,
        activities,
        options
      );
      await flushCloudIfConnected();
      await reloadSnapshot();
      return imported;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateTask = useCallback(
    async (taskId: string, patch: Partial<TaskRecord>) => {
      const actor = requireActor();
      const updated = await workspaceService.updateTask(actor, taskId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      const actor = requireActor();
      await workspaceService.deleteTask(actor, taskId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createQaqcRecord = useCallback(
    async (input: Parameters<WorkspaceService['createQaqcRecord']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createQaqcRecord(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateQaqcRecord = useCallback(
    async (recordId: string, patch: Partial<QaqcRecord>) => {
      const actor = requireActor();
      const updated = await workspaceService.updateQaqcRecord(actor, recordId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteQaqcRecord = useCallback(
    async (recordId: string) => {
      const actor = requireActor();
      await workspaceService.deleteQaqcRecord(actor, recordId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createCadRecord = useCallback(
    async (input: Parameters<WorkspaceService['createCadRecord']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createCadRecord(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteCadRecord = useCallback(
    async (cadId: string) => {
      const actor = requireActor();
      await workspaceService.deleteCadRecord(actor, cadId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createGisLayer = useCallback(
    async (input: Parameters<WorkspaceService['createGisLayer']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createGisLayer(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateGisLayer = useCallback(
    async (
      layerId: string,
      patch: Parameters<WorkspaceService['updateGisLayer']>[2]
    ) => {
      const actor = requireActor();
      const updated = await workspaceService.updateGisLayer(actor, layerId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteGisLayer = useCallback(
    async (layerId: string) => {
      const actor = requireActor();
      await workspaceService.deleteGisLayer(actor, layerId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createStudioScene = useCallback(
    async (input: Parameters<WorkspaceService['createStudioScene']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createStudioScene(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteStudioScene = useCallback(
    async (sceneId: string) => {
      const actor = requireActor();
      await workspaceService.deleteStudioScene(actor, sceneId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createContractRecord = useCallback(
    async (input: Parameters<WorkspaceService['createContractRecord']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createContractRecord(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateContractRecord = useCallback(
    async (contractId: string, patch: Partial<ContractRecord>) => {
      const actor = requireActor();
      const updated = await workspaceService.updateContractRecord(actor, contractId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteContractRecord = useCallback(
    async (contractId: string) => {
      const actor = requireActor();
      await workspaceService.deleteContractRecord(actor, contractId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createBusinessEntry = useCallback(
    async (input: Parameters<WorkspaceService['createBusinessEntry']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createBusinessEntry(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateBusinessEntry = useCallback(
    async (entryId: string, patch: Partial<BusinessEntryRecord>) => {
      const actor = requireActor();
      const updated = await workspaceService.updateBusinessEntry(actor, entryId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteBusinessEntry = useCallback(
    async (entryId: string) => {
      const actor = requireActor();
      await workspaceService.deleteBusinessEntry(actor, entryId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const createKnowledgeNote = useCallback(
    async (input: Parameters<WorkspaceService['createKnowledgeNote']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.createKnowledgeNote(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteKnowledgeNote = useCallback(
    async (noteId: string) => {
      const actor = requireActor();
      await workspaceService.deleteKnowledgeNote(actor, noteId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const saveAutomationWorkflow = useCallback(
    async (input: Parameters<WorkspaceService['saveAutomationWorkflow']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.saveAutomationWorkflow(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const runAutomationWorkflow = useCallback(
    async (workflowId: string) => {
      const actor = requireActor();
      const res = await workspaceService.runAutomationWorkflow(actor, workflowId);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return res;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const toggleAutomationWorkflow = useCallback(
    async (workflowId: string) => {
      const actor = requireActor();
      const updated = await workspaceService.toggleAutomationWorkflow(actor, workflowId);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const deleteAutomationWorkflow = useCallback(
    async (workflowId: string) => {
      const actor = requireActor();
      await workspaceService.deleteAutomationWorkflow(actor, workflowId);
      await flushCloudIfConnected();
      await reloadSnapshot();
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const togglePlugin = useCallback(
    async (pluginId: string) => {
      const actor = requireActor();
      const updated = await workspaceService.togglePlugin(actor, pluginId);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const registerPlugin = useCallback(
    async (input: Parameters<WorkspaceService['registerPlugin']>[1]) => {
      const actor = requireActor();
      const created = await workspaceService.registerPlugin(actor, input);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return created;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const updateAgentState = useCallback(
    async (agentId: string, patch: Partial<Pick<AgentRecord, 'status' | 'lastTask' | 'assignedModel'>>) => {
      const actor = requireActor();
      const updated = await workspaceService.updateAgentState(actor, agentId, patch);
      await flushCloudIfConnected();
      await reloadSnapshot();
      return updated;
    },
    [flushCloudIfConnected, reloadSnapshot, requireActor]
  );

  const exportBackup = useCallback(async () => {
    const actor = requireActor();
    workspaceFreezeRef.current = true;
    try {
      const payload = await workspaceService.exportBackup(actor);
      await reloadSnapshot();
      return payload;
    } finally {
      workspaceFreezeRef.current = false;
    }
  }, [reloadSnapshot, requireActor]);

  const importBackup = useCallback(
    async (payloadOrJson: WorkspaceBackupPayload | string) => {
      const actor = requireActor();
      workspaceFreezeRef.current = true;
      try {
        await workspaceService.importBackup(actor, payloadOrJson);
        await reloadSnapshot();
      } finally {
        workspaceFreezeRef.current = false;
      }
    },
    [reloadSnapshot, requireActor]
  );

  const resetWorkspace = useCallback(async () => {
    const actor = requireActor();
    workspaceFreezeRef.current = true;
    try {
      await workspaceService.resetToSampleWorkspace(actor);
      await reloadSnapshot();
    } finally {
      workspaceFreezeRef.current = false;
    }
  }, [reloadSnapshot, requireActor]);

  const clearError = useCallback(() => setError(null), []);

  const value: AppContextValue = {
    loading,
    error,
    clearError,
    snapshot,
    activeModule,
    setActiveModule,
    activeUser,
    activeProject,
    setActiveProjectId,
    switchUser,
    toggleTheme,
    setTheme,
    appThemeClass,
    setAppThemeClass,
    toggleBlueprintMode,
    setUnitSystem,
    updateSettings,
    createProject,
    updateProject,
    deleteProject,
    updateProjectCoordinates,
    syncNow,
    exportBackup,
    importBackup,
    resetWorkspace,
    refreshHealth,
    isOnline,
    indexedDbSupported,
    connectivityRecord,
    lastIndexedDbWriteAt,
    lastIndexedDbSyncAt: resolvedLastIndexedDbSyncAt,
    backendHealth,
    storageInfo,
    mobileViewMode,
    setMobileViewMode,
    createDocument,
    attachFileToDocument,
    deleteDocument,
    createBoqItem,
    importBoqItems,
    updateBoqItem,
    deleteBoqItem,
    reorderBoqItems,
    saveMRSRate,
    verifyMRSRate,
    importMRSRatesCSV,
    insertMRSRateIntoBOQ,
    saveRateAnalysis,
    submitRateAnalysis,
    approveRateAnalysis,
    rejectRateAnalysis,
    deleteRateAnalysis,
    createBoqRevision,
    createMeasurementSheet,
    updateMeasurementSheet,
    deleteMeasurementSheet,
    syncMeasurementToBoq,
    createCalculation,
    deleteCalculation,
    createSurveyPoint,
    deleteSurveyPoint,
    createTask,
    importTasks,
    updateTask,
    deleteTask,
    createQaqcRecord,
    updateQaqcRecord,
    deleteQaqcRecord,
    createCadRecord,
    deleteCadRecord,
    createGisLayer,
    updateGisLayer,
    deleteGisLayer,
    createStudioScene,
    deleteStudioScene,
    createContractRecord,
    updateContractRecord,
    deleteContractRecord,
    createBusinessEntry,
    updateBusinessEntry,
    deleteBusinessEntry,
    createKnowledgeNote,
    deleteKnowledgeNote,
    saveAutomationWorkflow,
    runAutomationWorkflow,
    toggleAutomationWorkflow,
    deleteAutomationWorkflow,
    togglePlugin,
    registerPlugin,
    updateAgentState,
    recoveryBlockedState,
  };

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
