import type { ConnectivityStateRecord, IndexedDbPersistenceHealth } from './syncStatus';

export const CONNECTIVITY_DB_NAME = 'CivilEngineerProConnectivityDB';
export const CONNECTIVITY_STORE_NAME = 'connectivity_state';
export const CONNECTIVITY_RECORD_KEY = 'workbench' as const;

export interface ConnectivityPersistenceBackend {
  isSupported(): boolean;
  read(): Promise<ConnectivityStateRecord | null>;
  write(record: ConnectivityStateRecord): Promise<void>;
}

/**
 * Lightweight, isolated IndexedDB store for persisting online/offline connectivity
 * state and local data persistence telemetry without modifying the primary
 * CivilEngineerProDB v8 forensic schema.
 */
export class IndexedDbConnectivityBackend implements ConnectivityPersistenceBackend {
  private dbPromise: Promise<IDBDatabase> | null = null;

  isSupported(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (!this.isSupported()) {
        this.dbPromise = null;
        reject(new Error('IndexedDB is unavailable in this environment.'));
        return;
      }

      const req = indexedDB.open(CONNECTIVITY_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CONNECTIVITY_STORE_NAME)) {
          db.createObjectStore(CONNECTIVITY_STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error ?? new Error('Failed to open connectivity IndexedDB store.'));
      };
    });
    return this.dbPromise;
  }

  async read(): Promise<ConnectivityStateRecord | null> {
    if (!this.isSupported()) return null;
    try {
      const db = await this.openDb();
      return await new Promise<ConnectivityStateRecord | null>((resolve, reject) => {
        const tx = db.transaction(CONNECTIVITY_STORE_NAME, 'readonly');
        const req = tx.objectStore(CONNECTIVITY_STORE_NAME).get(CONNECTIVITY_RECORD_KEY);
        req.onsuccess = () => resolve((req.result as ConnectivityStateRecord | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Failed to read connectivity state.'));
      });
    } catch {
      return null;
    }
  }

  async write(record: ConnectivityStateRecord): Promise<void> {
    if (!this.isSupported()) return;
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONNECTIVITY_STORE_NAME, 'readwrite');
      tx.objectStore(CONNECTIVITY_STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to persist connectivity state.'));
      tx.onabort = () => reject(tx.error ?? new Error('Connectivity persistence transaction aborted.'));
    });
  }
}

export class InMemoryConnectivityBackend implements ConnectivityPersistenceBackend {
  private record: ConnectivityStateRecord | null = null;
  constructor(private readonly supported = true) {}

  isSupported(): boolean {
    return this.supported;
  }

  async read(): Promise<ConnectivityStateRecord | null> {
    return this.record ? { ...this.record } : null;
  }

  async write(record: ConnectivityStateRecord): Promise<void> {
    if (!this.supported) {
      throw new Error('IndexedDB is unavailable.');
    }
    this.record = { ...record };
  }
}

export interface ConnectivityPersistenceInput {
  isOnline: boolean;
  persistenceHealth: IndexedDbPersistenceHealth;
  schemaVersion: number;
  persistedRecordCount: number;
  pendingSyncCount: number;
  conflictSyncCount: number;
  lastSyncedAt: string | null;
  nowIso?: string;
}

/**
 * Pure state-transition reducer for connectivity records persisted in IndexedDB.
 */
export function buildNextConnectivityRecord(
  previous: ConnectivityStateRecord | null,
  input: ConnectivityPersistenceInput
): ConnectivityStateRecord {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const statusChanged = previous === null || previous.isOnline !== input.isOnline;

  return {
    id: CONNECTIVITY_RECORD_KEY,
    isOnline: input.isOnline,
    persistenceHealth: input.persistenceHealth,
    schemaVersion: input.schemaVersion,
    persistedRecordCount: input.persistedRecordCount,
    pendingSyncCount: input.pendingSyncCount,
    conflictSyncCount: input.conflictSyncCount,
    lastOnlineAt: input.isOnline ? nowIso : previous?.lastOnlineAt ?? null,
    lastOfflineAt: !input.isOnline ? nowIso : previous?.lastOfflineAt ?? null,
    lastStateChangeAt: statusChanged ? nowIso : previous.lastStateChangeAt,
    lastPersistedAt: nowIso,
    lastSyncedAt: input.lastSyncedAt ?? previous?.lastSyncedAt ?? null,
  };
}

export class ConnectivityPersistenceStore {
  constructor(
    private readonly backend: ConnectivityPersistenceBackend = new IndexedDbConnectivityBackend()
  ) {}

  isSupported(): boolean {
    return this.backend.isSupported();
  }

  async load(): Promise<ConnectivityStateRecord | null> {
    return this.backend.read();
  }

  async persist(
    previous: ConnectivityStateRecord | null,
    input: ConnectivityPersistenceInput
  ): Promise<{ record: ConnectivityStateRecord; savedToIndexedDb: boolean }> {
    const next = buildNextConnectivityRecord(previous, input);
    if (!this.backend.isSupported()) {
      return {
        record: { ...next, persistenceHealth: 'unavailable' },
        savedToIndexedDb: false,
      };
    }

    try {
      await this.backend.write(next);
      return { record: next, savedToIndexedDb: true };
    } catch {
      return {
        record: { ...next, persistenceHealth: 'degraded' },
        savedToIndexedDb: false,
      };
    }
  }
}

export const defaultConnectivityStore = new ConnectivityPersistenceStore();
