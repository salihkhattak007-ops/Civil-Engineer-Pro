import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConnectivityStatusModel,
  countPersistedWorkspaceRecords,
} from '../src/services/syncStatus';
import {
  buildNextConnectivityRecord,
  ConnectivityPersistenceStore,
  InMemoryConnectivityBackend,
} from '../src/services/connectivityPersistence';

test('countPersistedWorkspaceRecords totals all local IndexedDB entity collections plus settings', () => {
  assert.equal(countPersistedWorkspaceRecords(null), 0);

  const count = countPersistedWorkspaceRecords({
    users: [{} as never, {} as never],
    projects: [{} as never],
    boqItems: [{} as never, {} as never, {} as never],
    boqRevisions: [],
    measurementSheets: [{} as never],
    mrsRates: [{} as never, {} as never],
    rateAnalyses: [],
    tasks: [{} as never],
    documents: [],
    calculations: [{} as never],
    surveyPoints: [],
    gisLayers: [],
    qaqcRecords: [],
    cadRecords: [],
    studioScenes: [],
    contractRecords: [],
    businessEntries: [],
    knowledgeNotes: [],
    automationWorkflows: [],
    plugins: [],
    agents: [],
    auditLogs: [{} as never, {} as never],
    syncQueue: [{} as never],
  });

  // 2 + 1 + 3 + 1 + 2 + 1 + 1 + 2 + 1 + 1 (settings) = 15
  assert.equal(count, 15);
});

test('buildConnectivityStatusModel reflects online/offline and IndexedDB persistence states accurately', () => {
  const onlineReady = buildConnectivityStatusModel({
    isOnline: true,
    syncingNow: false,
    loading: false,
    indexedDbSupported: true,
    hasSnapshot: true,
    hasDbError: false,
    schemaVersion: 8,
    persistedRecordCount: 142,
    pendingSyncCount: 0,
    conflictSyncCount: 0,
    lastSyncedAt: '2026-12-01T10:15:00.000Z',
    lastPersistedAt: '2026-12-01T10:16:00.000Z',
    storageUsageMb: 2.45,
  });

  assert.equal(onlineReady.connectivityLabel, 'Online');
  assert.equal(onlineReady.connectivityTone, 'ok');
  assert.equal(onlineReady.persistenceHealth, 'ready');
  assert.equal(onlineReady.persistenceShortLabel, 'IndexedDB');
  assert.equal(onlineReady.persistenceDetailLabel, 'IndexedDB v8 Ready');
  assert.equal(onlineReady.storageUsageLabel, '2.45 MB');
  assert.match(onlineReady.ariaLabel, /Offline Status: Online, IndexedDB v8 Ready/);

  const offlineQueued = buildConnectivityStatusModel({
    isOnline: false,
    syncingNow: false,
    loading: false,
    indexedDbSupported: true,
    hasSnapshot: true,
    hasDbError: false,
    schemaVersion: 8,
    persistedRecordCount: 145,
    pendingSyncCount: 4,
    conflictSyncCount: 0,
    lastSyncedAt: null,
    lastPersistedAt: '2026-12-01T10:18:00.000Z',
    storageUsageMb: null,
  });

  assert.equal(offlineQueued.connectivityLabel, 'Offline');
  assert.equal(offlineQueued.connectivityTone, 'warn');
  assert.equal(offlineQueued.persistenceHealth, 'ready');
  assert.equal(offlineQueued.persistenceDetailLabel, 'IndexedDB v8 · Offline Store');
  assert.equal(offlineQueued.storageUsageLabel, 'Local Browser Quota');

  const conflictState = buildConnectivityStatusModel({
    isOnline: true,
    syncingNow: false,
    loading: false,
    indexedDbSupported: true,
    hasSnapshot: true,
    hasDbError: false,
    schemaVersion: 8,
    persistedRecordCount: 145,
    pendingSyncCount: 2,
    conflictSyncCount: 1,
    lastSyncedAt: null,
    lastPersistedAt: null,
    storageUsageMb: 1.1,
  });

  assert.equal(conflictState.persistenceHealth, 'degraded');
  assert.equal(conflictState.persistenceTone, 'err');
  assert.equal(conflictState.persistenceShortLabel, 'IDB · 1!');

  const unavailableIdb = buildConnectivityStatusModel({
    isOnline: true,
    syncingNow: false,
    loading: false,
    indexedDbSupported: false,
    hasSnapshot: false,
    hasDbError: false,
    schemaVersion: 0,
    persistedRecordCount: 0,
    pendingSyncCount: 0,
    conflictSyncCount: 0,
    lastSyncedAt: null,
    lastPersistedAt: null,
    storageUsageMb: null,
  });

  assert.equal(unavailableIdb.persistenceHealth, 'unavailable');
  assert.equal(unavailableIdb.persistenceShortLabel, 'No IDB');
});

test('ConnectivityPersistenceStore persists online/offline transitions and recovers gracefully when IndexedDB is unavailable', async () => {
  const store = new ConnectivityPersistenceStore(new InMemoryConnectivityBackend(true));

  const initial = await store.load();
  assert.equal(initial, null);

  const first = await store.persist(null, {
    isOnline: true,
    persistenceHealth: 'ready',
    schemaVersion: 8,
    persistedRecordCount: 120,
    pendingSyncCount: 0,
    conflictSyncCount: 0,
    lastSyncedAt: '2026-12-01T09:00:00.000Z',
    nowIso: '2026-12-01T09:01:00.000Z',
  });

  assert.equal(first.savedToIndexedDb, true);
  assert.equal(first.record.isOnline, true);
  assert.equal(first.record.lastOnlineAt, '2026-12-01T09:01:00.000Z');
  assert.equal(first.record.lastOfflineAt, null);

  const offline = await store.persist(first.record, {
    isOnline: false,
    persistenceHealth: 'ready',
    schemaVersion: 8,
    persistedRecordCount: 122,
    pendingSyncCount: 2,
    conflictSyncCount: 0,
    lastSyncedAt: null,
    nowIso: '2026-12-01T09:05:00.000Z',
  });

  assert.equal(offline.savedToIndexedDb, true);
  assert.equal(offline.record.isOnline, false);
  assert.equal(offline.record.lastOnlineAt, '2026-12-01T09:01:00.000Z');
  assert.equal(offline.record.lastOfflineAt, '2026-12-01T09:05:00.000Z');
  assert.equal(offline.record.lastStateChangeAt, '2026-12-01T09:05:00.000Z');
  assert.equal(offline.record.lastSyncedAt, '2026-12-01T09:00:00.000Z');

  const reloaded = await store.load();
  assert.deepEqual(reloaded, offline.record);

  // Unchanged connectivity state preserves lastStateChangeAt
  const sameState = buildNextConnectivityRecord(offline.record, {
    isOnline: false,
    persistenceHealth: 'ready',
    schemaVersion: 8,
    persistedRecordCount: 123,
    pendingSyncCount: 3,
    conflictSyncCount: 0,
    lastSyncedAt: null,
    nowIso: '2026-12-01T09:06:00.000Z',
  });
  assert.equal(sameState.lastStateChangeAt, '2026-12-01T09:05:00.000Z');
  assert.equal(sameState.lastPersistedAt, '2026-12-01T09:06:00.000Z');

  // Unsupported IndexedDB fallback
  const unsupportedStore = new ConnectivityPersistenceStore(new InMemoryConnectivityBackend(false));
  const fallback = await unsupportedStore.persist(null, {
    isOnline: true,
    persistenceHealth: 'ready',
    schemaVersion: 8,
    persistedRecordCount: 0,
    pendingSyncCount: 0,
    conflictSyncCount: 0,
    lastSyncedAt: null,
    nowIso: '2026-12-01T09:10:00.000Z',
  });
  assert.equal(fallback.savedToIndexedDb, false);
  assert.equal(fallback.record.persistenceHealth, 'unavailable');
});
