import type {
  AgentRecord,
  AppSettingsRecord,
  AuditLogRecord,
  AutomationWorkflowRecord,
  BOQItemRecord,
  BOQRevisionRecord,
  BusinessEntryRecord,
  CadRecord,
  CalculationRecord,
  ContractRecord,
  DocumentRecord,
  GisLayerRecord,
  KnowledgeNoteRecord,
  MeasurementSheetRecord,
  MRSRateRecord,
  PluginManifestRecord,
  ProjectRecord,
  QaqcRecord,
  RateAnalysisRecord,
  SchemaMigrationRecord,
  StudioSceneRecord,
  SurveyPointRecord,
  SyncQueueItem,
  TaskRecord,
  UserProfile,
} from '../types/domain';

export type StoreName =
  | 'users'
  | 'projects'
  | 'boq_items'
  | 'boq_revisions'
  | 'measurement_sheets'
  | 'mrs_rates'
  | 'rate_analyses'
  | 'tasks'
  | 'documents'
  | 'calculations'
  | 'survey_points'
  | 'gis_layers'
  | 'qaqc_records'
  | 'cad_records'
  | 'studio_scenes'
  | 'contract_records'
  | 'business_entries'
  | 'knowledge_notes'
  | 'automation_workflows'
  | 'plugins'
  | 'agents'
  | 'audit_logs'
  | 'sync_queue'
  | 'settings'
  | 'schema_migrations';

export interface StoreTypeMap {
  users: UserProfile;
  projects: ProjectRecord;
  boq_items: BOQItemRecord;
  boq_revisions: BOQRevisionRecord;
  measurement_sheets: MeasurementSheetRecord;
  mrs_rates: MRSRateRecord;
  rate_analyses: RateAnalysisRecord;
  tasks: TaskRecord;
  documents: DocumentRecord;
  calculations: CalculationRecord;
  survey_points: SurveyPointRecord;
  gis_layers: GisLayerRecord;
  qaqc_records: QaqcRecord;
  cad_records: CadRecord;
  studio_scenes: StudioSceneRecord;
  contract_records: ContractRecord;
  business_entries: BusinessEntryRecord;
  knowledge_notes: KnowledgeNoteRecord;
  automation_workflows: AutomationWorkflowRecord;
  plugins: PluginManifestRecord;
  agents: AgentRecord;
  audit_logs: AuditLogRecord;
  sync_queue: SyncQueueItem;
  settings: AppSettingsRecord;
  schema_migrations: SchemaMigrationRecord;
}

export const ALL_STORES: StoreName[] = [
  'users',
  'projects',
  'boq_items',
  'boq_revisions',
  'measurement_sheets',
  'mrs_rates',
  'rate_analyses',
  'tasks',
  'documents',
  'calculations',
  'survey_points',
  'gis_layers',
  'qaqc_records',
  'cad_records',
  'studio_scenes',
  'contract_records',
  'business_entries',
  'knowledge_notes',
  'automation_workflows',
  'plugins',
  'agents',
  'audit_logs',
  'sync_queue',
  'settings',
  'schema_migrations',
];

export const CURRENT_SCHEMA_VERSION = 8;

export interface WorkspaceBackupIntegrity {
  codec: 'cep-forensic-value/v1';
  perStoreDigests: Record<StoreName, string>;
  perStoreCounts: Record<StoreName, number>;
  workspaceDigest: string;
  merkleRoot?: string;
  /**
   * Explicit security disclosure: embedded SHA-256 digests detect accidental corruption
   * and truncation only; they do NOT provide cryptographic authenticity against tampering.
   */
  integrityNotice: string;
}

export interface WorkspaceBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  application: 'CIVIL ENGINEER PRO';
  data: {
    [K in StoreName]: StoreTypeMap[K][];
  };
  integrity?: WorkspaceBackupIntegrity;
}

export class WorkspaceFrozenError extends Error {
  readonly code = 'WORKSPACE_FROZEN' as const;
  constructor(operation: string) {
    super(
      `Workspace is exclusively frozen for backup/restore; rejected concurrent write '${operation}'.`
    );
    this.name = 'WorkspaceFrozenError';
  }
}

export class WorkspaceBusyTimeoutError extends Error {
  readonly code = 'WORKSPACE_BUSY_TIMEOUT' as const;
  constructor(timeoutMs: number) {
    super(
      `Timed out after ${timeoutMs}ms waiting for active workspace writes to complete before exclusive freeze.`
    );
    this.name = 'WorkspaceBusyTimeoutError';
  }
}

export class LockApiUnavailableError extends Error {
  readonly code = 'LOCK_API_UNAVAILABLE' as const;
  constructor(operation: string) {
    super(
      `Web Locks API (navigator.locks) is unavailable; refused unsafe '${operation}' to prevent concurrent corruption.`
    );
    this.name = 'LockApiUnavailableError';
  }
}

export interface ExclusiveLockContext {
  readonly token: symbol;
  /**
   * Performs a single-transaction atomic replacement of all 25 stores under the active
   * exclusive lock without tripping the write-freeze barrier.
   */
  commitAtomicReplaceAll(payload: WorkspaceBackupPayload): Promise<void>;
  /**
   * Reads all 25 stores in a single snapshot-isolated readonly transaction under the active lock.
   */
  readAllStoresSnapshot(): Promise<WorkspaceBackupPayload['data']>;
  /**
   * Writes a single record under the active exclusive lock (e.g. TX #2 audit log).
   */
  putWithLock<K extends StoreName>(store: K, record: StoreTypeMap[K]): Promise<void>;
  /**
   * Bulk-puts records under the active exclusive lock (e.g. exclusive reset).
   */
  bulkPutWithLock<K extends StoreName>(store: K, records: StoreTypeMap[K][]): Promise<void>;
  /**
   * Clears a store under the active exclusive lock (e.g. exclusive reset).
   */
  clearStoreWithLock(store: StoreName): Promise<void>;
}

export interface StorageAdapter {
  init(): Promise<void>;
  getAll<K extends StoreName>(store: K): Promise<StoreTypeMap[K][]>;
  getById<K extends StoreName>(store: K, id: string): Promise<StoreTypeMap[K] | undefined>;
  put<K extends StoreName>(store: K, record: StoreTypeMap[K]): Promise<void>;
  bulkPut<K extends StoreName>(store: K, records: StoreTypeMap[K][]): Promise<void>;
  delete(store: StoreName, id: string): Promise<void>;
  clearStore(store: StoreName): Promise<void>;
  exportBackup(): Promise<WorkspaceBackupPayload>;
  importBackup(payload: WorkspaceBackupPayload): Promise<void>;
  getSchemaVersion(): Promise<number>;
  isWriteFrozen?(): boolean;
  withExclusiveWorkspaceLock?<T>(
    purpose: 'export' | 'import' | 'recovery' | 'reset',
    fn: (ctx: ExclusiveLockContext) => Promise<T>,
    options?: { timeoutMs?: number }
  ): Promise<T>;
}

/**
 * Deterministic in-memory adapter used in unit tests and non-browser SSR checks.
 * Implements copy-on-write atomic importBackup and exclusive write-freeze enforcement.
 */
export class InMemoryStorageAdapter implements StorageAdapter {
  private stores = new Map<StoreName, Map<string, unknown>>();
  private initialized = false;
  private exclusiveOwnerToken: symbol | null = null;
  private activeSharedCount = 0;
  private sharedDrainWaiters: Array<() => void> = [];
  private exclusiveQueue: Promise<void> = Promise.resolve();

  async init(): Promise<void> {
    if (this.initialized) return;
    for (const store of ALL_STORES) {
      this.stores.set(store, new Map());
    }
    const migrations = this.stores.get('schema_migrations')!;
    const now = new Date().toISOString();
    migrations.set('1', {
      version: 1,
      name: 'initial_engineering_os_schema',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    migrations.set('2', {
      version: 2,
      name: 'phase7_qaqc_cad_cpm_schema',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    migrations.set('3', {
      version: 3,
      name: 'phase8_business_knowledge_ai_ecosystem_schema',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    migrations.set('4', {
      version: 4,
      name: 'phase9_gis_overlays_3d_studio_schema',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    migrations.set('5', {
      version: 5,
      name: 'phase5b_boq_and_measurement_sheets_schema',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    migrations.set('6', {
      version: 6,
      name: 'phase5c_kpk_mrs_rate_database_schema',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    migrations.set('7', {
      version: 7,
      name: 'phase5d_rate_analysis_and_nsi_schema',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    migrations.set('8', {
      version: 8,
      name: 'phaseD02_declarative_indexes_and_forensic_hardening',
      appliedAt: now,
    } satisfies SchemaMigrationRecord);
    this.initialized = true;
  }

  isWriteFrozen(): boolean {
    return this.exclusiveOwnerToken !== null;
  }

  private assertNotFrozen(operation: string): void {
    if (this.exclusiveOwnerToken !== null) {
      throw new WorkspaceFrozenError(operation);
    }
  }

  private async runSharedWrite<T>(operation: string, fn: () => Promise<T> | T): Promise<T> {
    this.assertNotFrozen(operation);
    this.activeSharedCount += 1;
    try {
      return await fn();
    } finally {
      this.activeSharedCount -= 1;
      if (this.activeSharedCount === 0 && this.sharedDrainWaiters.length > 0) {
        const waiters = this.sharedDrainWaiters.splice(0, this.sharedDrainWaiters.length);
        for (const resolve of waiters) resolve();
      }
    }
  }

  private waitForSharedDrain(timeoutMs: number): Promise<void> {
    if (this.activeSharedCount === 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new WorkspaceBusyTimeoutError(timeoutMs));
      }, timeoutMs);
      this.sharedDrainWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  async withExclusiveWorkspaceLock<T>(
    _purpose: 'export' | 'import' | 'recovery' | 'reset',
    fn: (ctx: ExclusiveLockContext) => Promise<T>,
    options?: { timeoutMs?: number }
  ): Promise<T> {
    await this.init();
    const timeoutMs = options?.timeoutMs ?? 15_000;

    let releaseOuter!: () => void;
    const prevQueue = this.exclusiveQueue;
    this.exclusiveQueue = new Promise<void>((res) => {
      releaseOuter = res;
    });

    await prevQueue;
    await this.waitForSharedDrain(timeoutMs);

    const token = Symbol('cep-inmemory-exclusive-lock');
    this.exclusiveOwnerToken = token;

    const ctx: ExclusiveLockContext = {
      token,
      commitAtomicReplaceAll: async (payload: WorkspaceBackupPayload) => {
        this.commitAtomicReplaceInternal(payload);
      },
      readAllStoresSnapshot: async () => {
        return this.readAllStoresInternal();
      },
      putWithLock: async (store, record) => {
        this.stores.get(store)!.set(this.getKey(store, record), structuredClone(record));
      },
      bulkPutWithLock: async (store, records) => {
        const map = this.stores.get(store)!;
        for (const record of records) {
          map.set(this.getKey(store, record), structuredClone(record));
        }
      },
      clearStoreWithLock: async (store) => {
        this.stores.get(store)!.clear();
      },
    };

    try {
      return await fn(ctx);
    } finally {
      if (this.exclusiveOwnerToken === token) {
        this.exclusiveOwnerToken = null;
      }
      releaseOuter();
    }
  }

  private getKey(store: StoreName, record: unknown): string {
    if (store === 'schema_migrations') {
      return String((record as SchemaMigrationRecord).version);
    }
    const id = (record as { id?: unknown })?.id;
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new Error(`Invalid record key for store '${store}'.`);
    }
    return id;
  }

  private readAllStoresInternal(): WorkspaceBackupPayload['data'] {
    const data = {} as WorkspaceBackupPayload['data'];
    for (const store of ALL_STORES) {
      const map = this.stores.get(store)!;
      (data as Record<string, unknown[]>)[store] = Array.from(map.values()).map((row) =>
        structuredClone(row)
      );
    }
    return data;
  }

  private commitAtomicReplaceInternal(payload: WorkspaceBackupPayload): void {
    if (!payload || payload.application !== 'CIVIL ENGINEER PRO' || !payload.data) {
      throw new Error('Invalid CIVIL ENGINEER PRO backup archive.');
    }
    // Copy-on-write: build complete shadow Map first so any invalid key/clone throws
    // without mutating existing stores.
    const nextStores = new Map<StoreName, Map<string, unknown>>();
    for (const store of ALL_STORES) {
      const nextMap = new Map<string, unknown>();
      const rows = payload.data[store];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          nextMap.set(this.getKey(store, row), structuredClone(row));
        }
      }
      nextStores.set(store, nextMap);
    }
    this.stores = nextStores;
  }

  async getAll<K extends StoreName>(store: K): Promise<StoreTypeMap[K][]> {
    await this.init();
    const map = this.stores.get(store)!;
    return Array.from(map.values()).map((row) => structuredClone(row)) as StoreTypeMap[K][];
  }

  async getById<K extends StoreName>(store: K, id: string): Promise<StoreTypeMap[K] | undefined> {
    await this.init();
    const row = this.stores.get(store)!.get(id);
    return row === undefined ? undefined : (structuredClone(row) as StoreTypeMap[K]);
  }

  async put<K extends StoreName>(store: K, record: StoreTypeMap[K]): Promise<void> {
    await this.init();
    await this.runSharedWrite(`put(${store})`, () => {
      this.stores.get(store)!.set(this.getKey(store, record), structuredClone(record));
    });
  }

  async bulkPut<K extends StoreName>(store: K, records: StoreTypeMap[K][]): Promise<void> {
    await this.init();
    await this.runSharedWrite(`bulkPut(${store})`, () => {
      const map = this.stores.get(store)!;
      for (const record of records) {
        map.set(this.getKey(store, record), structuredClone(record));
      }
    });
  }

  async delete(store: StoreName, id: string): Promise<void> {
    await this.init();
    await this.runSharedWrite(`delete(${store})`, () => {
      this.stores.get(store)!.delete(id);
    });
  }

  async clearStore(store: StoreName): Promise<void> {
    await this.init();
    await this.runSharedWrite(`clearStore(${store})`, () => {
      this.stores.get(store)!.clear();
    });
  }

  async getSchemaVersion(): Promise<number> {
    const migrations = await this.getAll('schema_migrations');
    return migrations.reduce((max, m) => Math.max(max, m.version), 0);
  }

  async exportBackup(): Promise<WorkspaceBackupPayload> {
    await this.init();
    const data = this.readAllStoresInternal();
    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      application: 'CIVIL ENGINEER PRO',
      data,
    };
  }

  async importBackup(payload: WorkspaceBackupPayload): Promise<void> {
    await this.init();
    await this.withExclusiveWorkspaceLock('import', async (ctx) => {
      await ctx.commitAtomicReplaceAll(payload);
    });
  }
}
