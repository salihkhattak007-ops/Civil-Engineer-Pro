import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_STORES,
  CURRENT_SCHEMA_VERSION,
  InMemoryStorageAdapter,
  type StoreName,
  type WorkspaceBackupPayload,
} from '../src/db/storageAdapter';
import { WorkspaceService } from '../src/services/workspaceService';
import {
  BACKUP_INTEGRITY_NOTICE,
  getAllowedStoresForSchemaVersion,
  validateAndUpgradeBackupPayload,
} from '../src/services/backupValidator';
import type { ProjectRecord, SyncQueueItem, UserProfile } from '../src/types/domain';

function makeLegacyFixture(version: number): WorkspaceBackupPayload {
  const now = '2026-01-15T12:00:00.000Z';
  const allowed = getAllowedStoresForSchemaVersion(version);
  const data = {} as Record<StoreName, unknown[]>;
  for (const store of allowed) {
    data[store] = [];
  }

  const user: UserProfile = {
    id: 'user-legacy-01',
    name: 'Engr. Legacy Principal',
    email: 'legacy@civilengineer.pro',
    role: 'principal_engineer',
    licenseNo: 'PEC-0001',
    organization: 'Legacy Civil Consultants',
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'synced',
  };
  const project: ProjectRecord = {
    id: `proj-legacy-v${version}`,
    code: `LEG-V${version}`,
    name: `Legacy Workspace Project v${version}`,
    clientName: 'Provincial Works Dept',
    consultantName: 'Legacy Consultants',
    contractorName: 'Frontier Builders',
    location: 'Peshawar',
    contractAmount: 100_000_000,
    budget: 95_000_000,
    currency: 'PKR',
    startDate: '2025-01-01',
    completionDate: '2026-12-31',
    status: 'Active',
    progress: 40,
    designCode: 'ACI 318',
    unitSystem: 'SI',
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'synced',
  };
  const legacyPendingQueue: SyncQueueItem = {
    id: `sq-legacy-v${version}`,
    entityType: 'projects',
    entityId: project.id,
    operation: 'UPDATE',
    payload: project,
    createdAt: now,
    status: 'pending',
  };

  data.users = [user];
  data.projects = [project];
  data.sync_queue = [legacyPendingQueue];
  data.settings = [
    {
      id: 'app-settings',
      theme: 'dark',
      unitSystem: 'SI',
      defaultDesignCode: 'ACI 318',
      currency: 'PKR',
      activeUserId: user.id,
      activeProjectId: project.id,
      language: 'en',
      autoSyncOnReconnect: true,
      updatedAt: now,
    },
  ];
  data.schema_migrations = [
    { version, name: `legacy_schema_v${version}`, appliedAt: now },
  ];

  return {
    schemaVersion: version,
    exportedAt: now,
    application: 'CIVIL ENGINEER PRO',
    data: data as WorkspaceBackupPayload['data'],
  };
}

test('Phase D0.2 — Legacy Backup Migration Fixtures (v1..v7 -> v8) & Export/Import Integrity Round-Trip', async (t) => {
  for (const legacyVersion of [1, 2, 3, 4, 5, 6, 7]) {
    await t.test(`Upgrades schema v${legacyVersion} backup cleanly to v${CURRENT_SCHEMA_VERSION} across all 25 stores`, async () => {
      const fixture = makeLegacyFixture(legacyVersion);
      const upgraded = await validateAndUpgradeBackupPayload(fixture);

      assert.equal(upgraded.schemaVersion, CURRENT_SCHEMA_VERSION);

      // All 25 stores must be populated as arrays post-upgrade
      assert.equal(Object.keys(upgraded.data).length, 25);
      for (const store of ALL_STORES) {
        assert.ok(Array.isArray(upgraded.data[store]), `Store '${store}' missing after v${legacyVersion}->v8 upgrade`);
      }

      // v8 schema migration marker recorded
      assert.ok(
        upgraded.data.schema_migrations.some((m) => m.version === CURRENT_SCHEMA_VERSION),
        'v8 schema_migrations record must be appended'
      );

      // Legacy pending sync_queue entry preserved as requires_manual_review (never silently deleted or auto-replayed)
      assert.equal(upgraded.data.sync_queue.length, 1);
      assert.equal(upgraded.data.sync_queue[0].status, 'requires_manual_review');
      assert.equal(upgraded.data.sync_queue[0].resolution, 'restored_from_backup_unreviewed');
      assert.equal(upgraded.data.sync_queue[0].requiresReviewBeforeReplay, true);

      // Full end-to-end restore into WorkspaceService
      const db = new InMemoryStorageAdapter();
      const service = new WorkspaceService(db);
      const init = await service.initialize();
      const principal = init.users.find((u) => u.role === 'principal_engineer')!;

      await service.importBackup(principal, fixture);
      const snap = await service.getSnapshot();
      assert.equal(snap.schemaVersion, CURRENT_SCHEMA_VERSION);
      assert.equal(snap.projects.length, 1);
      assert.equal(snap.projects[0].id, `proj-legacy-v${legacyVersion}`);
      assert.equal(snap.syncQueue[0].status, 'requires_manual_review');
    });
  }

  await t.test('v8 exportBackup attaches 25-store SHA-256 digests + merkleRoot + disclosure notice and round-trips via raw JSON string', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;

    const exported = await service.exportBackup(principal);
    assert.equal(exported.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.ok(exported.integrity);
    assert.equal(exported.integrity.codec, 'cep-forensic-value/v1');
    assert.equal(Object.keys(exported.integrity.perStoreDigests).length, 25);
    assert.equal(Object.keys(exported.integrity.perStoreCounts).length, 25);
    assert.equal(exported.integrity.workspaceDigest.length, 64);
    assert.equal(exported.integrity.merkleRoot?.length, 64);
    assert.equal(exported.integrity.integrityNotice, BACKUP_INTEGRITY_NOTICE);

    // Round-trip via raw JSON string path (same path Settings UI uses)
    const rawJson = JSON.stringify(exported);
    await service.importBackup(principal, rawJson);
    const snap = await service.getSnapshot();
    assert.equal(snap.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(snap.projects.length, init.projects.length);
  });
});
