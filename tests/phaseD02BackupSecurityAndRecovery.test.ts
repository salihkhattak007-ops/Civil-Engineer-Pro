import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryStorageAdapter,
  WorkspaceFrozenError,
  type WorkspaceBackupPayload,
} from '../src/db/storageAdapter';
import { WorkspaceRecoveryBlockedError, WorkspaceService } from '../src/services/workspaceService';
import {
  BackupSecurityError,
  InMemoryDurableFileBackend,
  parseAndValidateBackupJson,
  reconcileStartupRecovery,
  validateAndUpgradeBackupPayload,
  type CrashWindowId,
} from '../src/services/backupValidator';

async function buildBaselineAndTarget(backend: InMemoryDurableFileBackend) {
  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db, backend);
  const init = await service.initialize();
  const principal = init.users.find((u) => u.role === 'principal_engineer')!;

  const baselineProject = init.projects[0]!;
  const backupBefore = await service.exportBackup(principal);

  // Create a modified target backup with a distinct extra project
  const created = await service.createProject(principal, {
    code: 'RESTORE-TGT-01',
    name: 'Restored Target Project Alpha',
    clientName: 'Authority',
    location: 'Islamabad',
    contractAmount: 12_000_000,
    budget: 11_000_000,
    currency: 'PKR',
    startDate: '2026-01-01',
    completionDate: '2027-01-01',
    status: 'Active',
    progress: 25,
    designCode: 'ACI 318',
    unitSystem: 'SI',
  });
  const targetBackup = await service.exportBackup(principal);

  // Revert DB back to baseline state cleanly
  await service.importBackup(principal, backupBefore);
  assert.equal((await db.getById('projects', created.id)), undefined);
  assert.ok(await db.getById('projects', baselineProject.id));

  return { db, service, principal, baselineProjectId: baselineProject.id, targetProjectId: created.id, targetBackup };
}

test('Phase D0.2 — 9 Malicious JSON Defenses, Exclusive Write-Freeze & All 10 Crash Recovery Windows', async (t) => {
  await t.test('1. All 9 malicious JSON & backup payload defenses fail closed', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;
    const valid = await service.exportBackup(principal);

    // (1) Oversized backup (> 50 MB)
    await assert.rejects(
      () => parseAndValidateBackupJson(JSON.stringify(valid), { maxBytes: 1024 }),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'MAX_BACKUP_SIZE_EXCEEDED'
    );

    // (2) Duplicate JSON keys
    await assert.rejects(
      () => parseAndValidateBackupJson('{"application":"CIVIL ENGINEER PRO","application":"EVIL","schemaVersion":8,"data":{}}'),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'DUPLICATE_JSON_KEY'
    );

    // (3) Excessive nesting depth (> 24)
    const deep = '{"a":'.repeat(30) + '1' + '}'.repeat(30);
    await assert.rejects(
      () => parseAndValidateBackupJson(deep),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'MAX_NESTING_DEPTH_EXCEEDED'
    );

    // (4) Prototype pollution keys (__proto__, constructor, prototype)
    await assert.rejects(
      () =>
        parseAndValidateBackupJson(
          '{"application":"CIVIL ENGINEER PRO","schemaVersion":8,"exportedAt":"2026-01-01T00:00:00Z","data":{"__proto__":{"polluted":true}}}'
        ),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'PROTOTYPE_POLLUTION_KEY'
    );

    // (5) Invalid UTF-16 lone surrogate
    await assert.rejects(
      () => parseAndValidateBackupJson('{"application":"CIVIL ENGINEER PRO","bad":"\uD800"}'),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'UNPAIRED_SURROGATE'
    );

    // (6) Unknown / injected object store
    const withUnknownStore = structuredClone(valid) as unknown as Record<string, unknown>;
    (withUnknownStore.data as Record<string, unknown>).evil_store = [{ id: '1' }];
    await assert.rejects(
      () => validateAndUpgradeBackupPayload(withUnknownStore as unknown as WorkspaceBackupPayload),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'UNKNOWN_STORE_NAME'
    );

    // (7) Schema version out of range
    const badSchema: WorkspaceBackupPayload = { ...structuredClone(valid), schemaVersion: 99 };
    await assert.rejects(
      () => validateAndUpgradeBackupPayload(badSchema),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'UNSUPPORTED_SCHEMA_VERSION'
    );

    // (8) Per-store record size limit exceeded (Tier A users > 64 KB)
    const hugeUser = structuredClone(valid);
    delete hugeUser.integrity;
    hugeUser.data.users[0] = {
      ...hugeUser.data.users[0],
      organization: 'A'.repeat(70 * 1024),
    };
    await assert.rejects(
      () => validateAndUpgradeBackupPayload(hugeUser),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'RECORD_SIZE_EXCEEDED'
    );

    // (9) Embedded SHA-256 integrity tamper detected
    const tamperedIntegrity = structuredClone(valid);
    tamperedIntegrity.data.projects[0].name = 'Tampered Name After Export';
    await assert.rejects(
      () => validateAndUpgradeBackupPayload(tamperedIntegrity),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'CHECKSUM_MISMATCH'
    );
  });

  await t.test('2. Non-OPFS refusal policy blocks destructive restore without explicit opt-in', async () => {
    const db = new InMemoryStorageAdapter();
    const noOpfs = new InMemoryDurableFileBackend({ isAvailable: false });
    const service = new WorkspaceService(db, noOpfs);
    const init = await service.initialize();
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;
    const backup = await service.exportBackup(principal);

    await assert.rejects(
      () => service.importBackup(principal, backup),
      (err: unknown) => err instanceof BackupSecurityError && err.code === 'OPFS_UNAVAILABLE_REFUSED'
    );

    // Succeeds when caller explicitly acknowledges external pre-restore backup
    await service.importBackup(principal, backup, { allowNonOpfsWithoutRollback: true });
  });

  await t.test('3. Adapter-level exclusive write-freeze barrier rejects concurrent writes during freeze', async () => {
    const db = new InMemoryStorageAdapter();
    await db.init();

    await db.withExclusiveWorkspaceLock('export', async () => {
      assert.equal(db.isWriteFrozen(), true);
      await assert.rejects(
        () =>
          db.put('settings', {
            id: 'app-settings',
            theme: 'dark',
            unitSystem: 'SI',
            defaultDesignCode: 'ACI 318',
            currency: 'PKR',
            activeUserId: 'u1',
            activeProjectId: null,
            language: 'en',
            autoSyncOnReconnect: true,
            updatedAt: new Date().toISOString(),
          }),
        (err: unknown) => err instanceof WorkspaceFrozenError
      );
      await assert.rejects(
        () => db.delete('projects', 'non-existent'),
        (err: unknown) => err instanceof WorkspaceFrozenError
      );
    });
    assert.equal(db.isWriteFrozen(), false);
  });

  await t.test('4. All 10 crash windows recover deterministically via dual-slot OPFS journal + digest disambiguation', async () => {
    const preCommitWindows: CrashWindowId[] = [
      'W1_BEFORE_SNAPSHOT',
      'W2_DURING_SNAPSHOT',
      'W3_AFTER_SNAPSHOT_BEFORE_COMMITTING',
      'W4_DURING_TX1',
    ];
    for (const win of preCommitWindows) {
      const backend = new InMemoryDurableFileBackend();
      const { db, service, principal, baselineProjectId, targetProjectId, targetBackup } =
        await buildBaselineAndTarget(backend);

      await assert.rejects(
        () =>
          service.importBackup(principal, targetBackup, {
            faultHook: (w) => {
              if (w === win) throw new Error(`SIMULATED_CRASH:${w}`);
            },
          }),
        new RegExp(`SIMULATED_CRASH:${win}`)
      );

      // Simulate restart & startup reconciliation
      const outcome = await reconcileStartupRecovery(db, backend);
      assert.equal(outcome.workspaceBlocked, false, `Window ${win} must not block workspace`);
      assert.equal(outcome.status, 'RECOVERED_PRE_COMMIT_ABORT', `Window ${win} should abort pre-commit cleanly`);
      assert.ok(await db.getById('projects', baselineProjectId), `Window ${win} preserves baseline`);
      assert.equal(await db.getById('projects', targetProjectId), undefined, `Window ${win} has no partial target`);
    }

    // Post-TX#1 windows (#5, #6, #10): target committed & verified -> RECOVERED_COMMIT_COMPLETED
    const postCommitWindows: CrashWindowId[] = [
      'W5_AFTER_TX1_BEFORE_JOURNAL_UPDATE',
      'W6_DURING_POST_COMMIT_VERIFY',
      'W10_DURING_CLEANUP',
    ];
    for (const win of postCommitWindows) {
      const backend = new InMemoryDurableFileBackend();
      const { db, service, principal, targetProjectId, targetBackup } =
        await buildBaselineAndTarget(backend);

      await assert.rejects(
        () =>
          service.importBackup(principal, targetBackup, {
            faultHook: (w) => {
              if (w === win) throw new Error(`SIMULATED_CRASH:${w}`);
            },
          }),
        new RegExp(`SIMULATED_CRASH:${win}`)
      );

      const outcome = await reconcileStartupRecovery(db, backend);
      assert.equal(outcome.workspaceBlocked, false, `Window ${win} must recover cleanly`);
      assert.equal(outcome.status, 'RECOVERED_COMMIT_COMPLETED', `Window ${win} should disambiguate committed target`);
      assert.ok(await db.getById('projects', targetProjectId), `Window ${win} retains verified target`);
    }

    // Rollback windows (#7, #8, #9): post-commit Gate failure triggers TX #3 compensating rollback
    const rollbackWindows: CrashWindowId[] = [
      'W7_AFTER_VERIFY_FAIL_BEFORE_ROLLBACK_REQUIRED',
      'W8_DURING_TX3_ROLLBACK',
      'W9_AFTER_TX3_BEFORE_ROLLBACK_VERIFY',
    ];
    for (const win of rollbackWindows) {
      const backend = new InMemoryDurableFileBackend();
      const { db, service, principal, baselineProjectId, targetProjectId, targetBackup } =
        await buildBaselineAndTarget(backend);

      const failVerify = () => ['Forced Gate 3 mismatch for rollback test'];
      await assert.rejects(
        () =>
          service.importBackup(principal, targetBackup, {
            verifyOverride: failVerify,
            faultHook: (w) => {
              if (w === win) throw new Error(`SIMULATED_CRASH:${w}`);
            },
          }),
        new RegExp(`SIMULATED_CRASH:${win}`)
      );

      // Restart & verify startup recovery restores baseline cleanly!
      const outcome = await reconcileStartupRecovery(db, backend, {
        verifyOverride: win === 'W7_AFTER_VERIFY_FAIL_BEFORE_ROLLBACK_REQUIRED' ? failVerify : undefined,
      });
      assert.equal(outcome.workspaceBlocked, false, `Window ${win} must recover via rollback`);
      assert.equal(outcome.status, 'RECOVERED_ROLLED_BACK', `Window ${win} should roll back to baseline`);
      assert.ok(await db.getById('projects', baselineProjectId), `Window ${win} restored baseline project`);
      assert.equal(
        await db.getById('projects', targetProjectId),
        undefined,
        `Window ${win} rolled back target project`
      );
    }
  });

  await t.test('5. Corrupted OPFS pre-restore snapshot blocks workspace startup fail-closed (BLOCKED_UNRECOVERABLE)', async () => {
    const backend = new InMemoryDurableFileBackend();
    const { db, service, principal, targetBackup } = await buildBaselineAndTarget(backend);

    // Crash right after verify failure (leaving ROLLING_BACK journal + snapshot)
    await assert.rejects(
      () =>
        service.importBackup(principal, targetBackup, {
          verifyOverride: () => ['Gate 5 failure'],
          faultHook: (w) => {
            if (w === 'W8_DURING_TX3_ROLLBACK') throw new Error('CRASH_TX3');
          },
        }),
      /CRASH_TX3/
    );

    // Corrupt the OPFS pre-restore snapshot file on disk before next startup
    let corruptedCount = 0;
    for (const key of backend.files.keys()) {
      if (key.includes('cep-prerestore-')) {
        await backend.writeText(key, '{"corrupted":true}');
        corruptedCount += 1;
      }
    }
    assert.equal(corruptedCount, 1, 'Expected exactly one staged OPFS pre-restore snapshot file');

    const restartedService = new WorkspaceService(db, backend);
    await assert.rejects(
      () => restartedService.initialize(),
      (err: unknown) =>
        err instanceof WorkspaceRecoveryBlockedError &&
        err.outcome.status === 'BLOCKED_UNRECOVERABLE' &&
        err.outcome.workspaceBlocked === true
    );
  });
});
