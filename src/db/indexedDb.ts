import {
  ALL_STORES,
  CURRENT_SCHEMA_VERSION,
  LockApiUnavailableError,
  WorkspaceBusyTimeoutError,
  WorkspaceFrozenError,
  type ExclusiveLockContext,
  type StorageAdapter,
  type StoreName,
  type StoreTypeMap,
  type WorkspaceBackupPayload,
} from './storageAdapter';
import { applyDeclarativeSchemaV8 } from './schemaManifest';

const DB_NAME = 'CivilEngineerProDB';
export const WORKSPACE_RW_LOCK_NAME = 'cep-workspace-rw:CivilEngineerProDB';
const DEFAULT_FREEZE_TIMEOUT_MS = 15_000;

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function promisifyTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function getWebLocks(): LockManager | null {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks;
  }
  return null;
}

export class IndexedDbStorageAdapter implements StorageAdapter {
  private db: IDBDatabase | null = null;
  private initPromise: Promise<void> | null = null;
  private exclusiveOwnerToken: symbol | null = null;

  isWriteFrozen(): boolean {
    return this.exclusiveOwnerToken !== null;
  }

  async init(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        this.initPromise = null;
        reject(new Error('IndexedDB is unavailable in this runtime environment.'));
        return;
      }

      const request = indexedDB.open(DB_NAME, CURRENT_SCHEMA_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        const upgradeTx = request.transaction;
        if (!upgradeTx) {
          throw new Error('IndexedDB upgrade transaction unavailable during schema migration.');
        }
        applyDeclarativeSchemaV8(db, upgradeTx, CURRENT_SCHEMA_VERSION);
      };

      request.onblocked = () => {
        this.initPromise = null;
        reject(
          new Error(
            'Database upgrade to v8 is blocked by another open Civil Engineer Pro tab running an older version. Close other tabs and reload.'
          )
        );
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (this.db === db) {
            this.db = null;
            this.initPromise = null;
          }
        };
        this.db = db;
        resolve();
      };

      request.onerror = () => {
        this.initPromise = null;
        reject(request.error ?? new Error('Failed to open IndexedDB database'));
      };
    });

    return this.initPromise;
  }

  private async getDb(): Promise<IDBDatabase> {
    await this.init();
    if (!this.db) throw new Error('IndexedDB connection not initialized');
    return this.db;
  }

  /**
   * Acquires a shared Web Lock before any normal workspace mutation so an exclusive
   * backup/restore barrier waits for in-flight writes and blocks all new writes across
   * same-tab and cross-tab callers (AppStateContext, seed, WorkspaceService).
   */
  private async runSharedWrite<T>(operation: string, fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
    if (this.exclusiveOwnerToken !== null) {
      throw new WorkspaceFrozenError(operation);
    }
    const db = await this.getDb();
    const locks = getWebLocks();
    if (!locks) {
      if (this.exclusiveOwnerToken !== null) {
        throw new WorkspaceFrozenError(operation);
      }
      return fn(db);
    }

    return locks.request(WORKSPACE_RW_LOCK_NAME, { mode: 'shared' }, async () => {
      if (this.exclusiveOwnerToken !== null) {
        throw new WorkspaceFrozenError(operation);
      }
      return fn(db);
    });
  }

  private async readAllStoresSingleTx(db: IDBDatabase): Promise<WorkspaceBackupPayload['data']> {
    const tx = db.transaction(ALL_STORES, 'readonly');
    const requests = ALL_STORES.map((store) => ({
      store,
      req: tx.objectStore(store).getAll(),
    }));

    const settled = await Promise.all(
      requests.map(async ({ store, req }) => [store, await promisifyRequest(req)] as const)
    );
    await promisifyTransaction(tx);

    const data = {} as WorkspaceBackupPayload['data'];
    for (const [store, rows] of settled) {
      (data as Record<string, unknown[]>)[store] = rows;
    }
    return data;
  }

  /**
   * Single-transaction atomic replacement of all 25 stores with ZERO external awaits
   * inside the transaction loop. Any synchronous validation/put error explicitly aborts
   * the transaction so IndexedDB rolls back all 25 stores atomically.
   */
  private async commitAtomicReplaceSingleTx(
    db: IDBDatabase,
    payload: WorkspaceBackupPayload
  ): Promise<void> {
    if (!payload || payload.application !== 'CIVIL ENGINEER PRO' || !payload.data) {
      throw new Error('Invalid CIVIL ENGINEER PRO backup archive.');
    }

    const tx = db.transaction(ALL_STORES, 'readwrite');
    try {
      for (const store of ALL_STORES) {
        const os = tx.objectStore(store);
        os.clear();
        const rows = payload.data[store];
        if (Array.isArray(rows)) {
          for (const row of rows) {
            os.put(row);
          }
        }
      }
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore if already aborting
      }
      throw err;
    }

    await promisifyTransaction(tx);
  }

  async withExclusiveWorkspaceLock<T>(
    purpose: 'export' | 'import' | 'recovery' | 'reset',
    fn: (ctx: ExclusiveLockContext) => Promise<T>,
    options?: { timeoutMs?: number }
  ): Promise<T> {
    const db = await this.getDb();
    const locks = getWebLocks();
    const timeoutMs = options?.timeoutMs ?? DEFAULT_FREEZE_TIMEOUT_MS;

    if (!locks) {
      throw new LockApiUnavailableError(purpose);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      return await locks.request(
        WORKSPACE_RW_LOCK_NAME,
        { mode: 'exclusive', signal: controller.signal },
        async () => {
          clearTimeout(timer);
          const token = Symbol(`cep-idb-exclusive-${purpose}`);
          this.exclusiveOwnerToken = token;

          const ctx: ExclusiveLockContext = {
            token,
            commitAtomicReplaceAll: async (payload: WorkspaceBackupPayload) => {
              await this.commitAtomicReplaceSingleTx(db, payload);
            },
            readAllStoresSnapshot: async () => {
              return this.readAllStoresSingleTx(db);
            },
            putWithLock: async (store, record) => {
              const tx = db.transaction(store, 'readwrite');
              tx.objectStore(store).put(record);
              await promisifyTransaction(tx);
            },
            bulkPutWithLock: async (store, records) => {
              if (records.length === 0) return;
              const tx = db.transaction(store, 'readwrite');
              const os = tx.objectStore(store);
              for (const rec of records) os.put(rec);
              await promisifyTransaction(tx);
            },
            clearStoreWithLock: async (store) => {
              const tx = db.transaction(store, 'readwrite');
              tx.objectStore(store).clear();
              await promisifyTransaction(tx);
            },
          };

          try {
            return await fn(ctx);
          } finally {
            if (this.exclusiveOwnerToken === token) {
              this.exclusiveOwnerToken = null;
            }
          }
        }
      );
    } catch (err) {
      clearTimeout(timer);
      if (controller.signal.aborted) {
        throw new WorkspaceBusyTimeoutError(timeoutMs);
      }
      throw err;
    }
  }

  async getAll<K extends StoreName>(store: K): Promise<StoreTypeMap[K][]> {
    const db = await this.getDb();
    const tx = db.transaction(store, 'readonly');
    const os = tx.objectStore(store);
    const result = await promisifyRequest(os.getAll());
    await promisifyTransaction(tx);
    return result as StoreTypeMap[K][];
  }

  async getById<K extends StoreName>(store: K, id: string): Promise<StoreTypeMap[K] | undefined> {
    const db = await this.getDb();
    const tx = db.transaction(store, 'readonly');
    const os = tx.objectStore(store);
    const key = store === 'schema_migrations' ? Number(id) : id;
    const result = await promisifyRequest(os.get(key));
    await promisifyTransaction(tx);
    return result as StoreTypeMap[K] | undefined;
  }

  async put<K extends StoreName>(store: K, record: StoreTypeMap[K]): Promise<void> {
    await this.runSharedWrite(`put(${store})`, async (db) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(record);
      await promisifyTransaction(tx);
    });
  }

  async bulkPut<K extends StoreName>(store: K, records: StoreTypeMap[K][]): Promise<void> {
    if (records.length === 0) return;
    await this.runSharedWrite(`bulkPut(${store})`, async (db) => {
      const tx = db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      for (const record of records) {
        os.put(record);
      }
      await promisifyTransaction(tx);
    });
  }

  async delete(store: StoreName, id: string): Promise<void> {
    await this.runSharedWrite(`delete(${store})`, async (db) => {
      const tx = db.transaction(store, 'readwrite');
      const key = store === 'schema_migrations' ? Number(id) : id;
      tx.objectStore(store).delete(key);
      await promisifyTransaction(tx);
    });
  }

  async clearStore(store: StoreName): Promise<void> {
    await this.runSharedWrite(`clearStore(${store})`, async (db) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      await promisifyTransaction(tx);
    });
  }

  async getSchemaVersion(): Promise<number> {
    const migrations = await this.getAll('schema_migrations');
    return migrations.reduce((max, m) => Math.max(max, m.version), 0);
  }

  async exportBackup(): Promise<WorkspaceBackupPayload> {
    const locks = getWebLocks();
    if (locks) {
      return this.withExclusiveWorkspaceLock('export', async (ctx) => {
        const data = await ctx.readAllStoresSnapshot();
        return {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          application: 'CIVIL ENGINEER PRO',
          data,
        };
      });
    }

    // Safe single-transaction readonly snapshot fallback when Web Locks API is absent.
    const db = await this.getDb();
    const data = await this.readAllStoresSingleTx(db);
    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      application: 'CIVIL ENGINEER PRO',
      data,
    };
  }

  async importBackup(payload: WorkspaceBackupPayload): Promise<void> {
    await this.withExclusiveWorkspaceLock('import', async (ctx) => {
      await ctx.commitAtomicReplaceAll(payload);
    });
  }
}
