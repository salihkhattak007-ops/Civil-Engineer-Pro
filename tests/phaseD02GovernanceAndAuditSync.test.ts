import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import { WorkspaceService } from '../src/services/workspaceService';
import {
  ForensicRetentionError,
  InMemoryDurableFileBackend,
  buildRetainedCoalescedHistoryEntry,
  casBlobPathForDigest,
} from '../src/services/backupValidator';
import type { SyncQueueItem } from '../src/types/domain';

test('Phase D0.2 — BOQ Delete Governance & 6-State Sync Queue Forensics', async (t) => {
  await t.test('1. deleteBoqItem enforces rate_analysis:approve RBAC on certified items and referential integrity on linked records (DEF-06)', async () => {
    const db = new InMemoryStorageAdapter();
    const service = new WorkspaceService(db);
    const init = await service.initialize();
    const qs = init.users.find((u) => u.role === 'quantity_surveyor')!;
    const principal = init.users.find((u) => u.role === 'principal_engineer')!;
    const project = init.projects[0]!;

    // Draft unlinked BOQ item: QS can create and delete
    const draftBoq = await service.createBoqItem(qs, {
      projectId: project.id,
      itemNo: '88.01',
      category: 'Misc',
      description: 'Temporary Draft BOQ Line',
      unit: 'No.',
      quantity: 5,
      rate: 100,
      isNSI: true,
    });
    await service.deleteBoqItem(qs, draftBoq.id);
    assert.equal(await db.getById('boq_items', draftBoq.id), undefined);

    // Approved/certified MRS item: verify an MRS rate first (Phase 5D policy), then QS cannot delete, Principal can if unlinked
    const verifiedMrs = init.mrsRates[0]!;
    await service.verifyMRSRate(
      verifiedMrs.id,
      'Verified Official MRS Rate',
      principal.name,
      'Verified against KP Finance Dept Official MRS Gazette',
      principal
    );
    const certifiedBoq = await service.insertMRSRateIntoBOQ(
      project.id,
      verifiedMrs.id,
      10,
      verifiedMrs.district === 'All Districts' ? 'Peshawar' : verifiedMrs.district,
      verifiedMrs.edition,
      qs
    );
    await assert.rejects(
      () => service.deleteBoqItem(qs, certifiedBoq.id),
      /requires 'rate_analysis:approve' authority/i
    );

    // Attach a Measurement Sheet -> even Principal is blocked by referential integrity
    const sheet = await service.createMeasurementSheet(qs, {
      projectId: project.id,
      boqItemId: certifiedBoq.id,
      sheetNo: 'MS-GUARD-01',
      title: 'Linked Measurement Sheet',
      unit: certifiedBoq.unit,
      entries: [
        {
          id: 'e1',
          itemRef: certifiedBoq.itemNo,
          location: 'Pier P1',
          description: 'Measured length',
          count: 1,
          lengthM: 10,
          widthM: 1,
          heightDepthM: 1,
          multiplier: 1,
          isDeduction: false,
          quantity: 10,
          unit: certifiedBoq.unit,
        },
      ],
    });
    await assert.rejects(
      () => service.deleteBoqItem(principal, certifiedBoq.id),
      /Referential integrity violation.*Measurement Sheet/i
    );
    await service.deleteMeasurementSheet(principal, sheet.id);

    // Attach an active Rate Analysis -> Principal is blocked until RA is rejected/removed
    const nsiBoq = await service.createBoqItem(qs, {
      projectId: project.id,
      itemNo: '88.02',
      category: 'Special',
      description: 'NSI Linked Item',
      unit: 'm²',
      quantity: 12,
      rate: 0,
      isNSI: true,
    });
    await service.saveRateAnalysis(qs, {
      projectId: project.id,
      boqItemId: nsiBoq.id,
      itemNo: '88.02',
      chapter: 'Chapter 20',
      description: 'NSI Linked Rate Analysis',
      unit: 'm²',
      sourceJustification: 'Market quote',
      resources: [
        {
          id: 'r1',
          category: 'material',
          description: 'Tile',
          unit: 'm²',
          quantity: 1,
          unitRate: 500,
          totalAmount: 500,
        },
      ],
      components: [],
    });
    await assert.rejects(
      () => service.deleteBoqItem(principal, nsiBoq.id),
      /Referential integrity violation.*Rate Analysis/i
    );

    // Unlinked certified MRS item can be deleted by Principal
    await service.deleteBoqItem(principal, certifiedBoq.id);
    assert.equal(await db.getById('boq_items', certifiedBoq.id), undefined);
  });

  await t.test('2. Local CREATE -> DELETE transitions sync_queue to cancelled_locally (never synced) and preserves frozen forensic history', async () => {
    const db = new InMemoryStorageAdapter();
    const backend = new InMemoryDurableFileBackend();
    const service = new WorkspaceService(db, backend);
    const init = await service.initialize();
    const qs = init.users.find((u) => u.role === 'quantity_surveyor')!;
    const project = init.projects[0]!;

    const created = await service.createBoqItem(qs, {
      projectId: project.id,
      itemNo: '91.01',
      category: 'Special',
      description: 'Created then edited then deleted offline',
      unit: 'm³',
      quantity: 20,
      rate: 100,
      isNSI: true,
    });
    await service.updateBoqItem(qs, created.id, { quantity: 35 });
    await service.deleteBoqItem(qs, created.id);

    const verifiedQueue = await service.getVerifiedSyncQueue();
    const entry = verifiedQueue.find((q) => q.entityId === created.id)!;
    assert.ok(entry);
    assert.equal(entry.status, 'cancelled_locally');
    assert.notEqual(entry.status, 'synced');
    assert.equal(entry.resolution, 'cancelled_local_create_delete');
    assert.equal(entry.coalescedHistory?.length, 3, 'Must retain CREATE, UPDATE, and DELETE snapshots');
    assert.equal(Object.isFrozen(entry), true, 'Hydrated sync queue item must be deeply frozen');
    assert.equal(Object.isFrozen(entry.coalescedHistory), true);

    // Mutating stored payload in DB triggers tamper detection -> requires_manual_review
    const raw = (await db.getById('sync_queue', entry.id))!;
    await db.put('sync_queue', {
      ...raw,
      payload: { id: created.id, projectId: 'TAMPERED-PROJECT' },
    });
    const rechecked = await service.getVerifiedSyncQueue();
    const tampered = rechecked.find((q) => q.id === entry.id)!;
    assert.equal(tampered.status, 'requires_manual_review');
    assert.equal(tampered.resolution, 'forensic_digest_mismatch');
    assert.equal(tampered.requiresReviewBeforeReplay, true);
  });

  await t.test('3. > 64 KB forensic retention: OPFS CAS, safe GC of synced blobs only, inline fallback, and fail-closed quota rejection (DEF-03)', async () => {
    const bigPayload = {
      id: 'boq-big-1',
      description: 'X'.repeat(80 * 1024), // ~80 KB (> 64 KB inline threshold)
    };

    // (a) OPFS available -> stored in verified OPFS CAS
    const opfs = new InMemoryDurableFileBackend({ isAvailable: true, quotaBytes: 5 * 1024 * 1024 });
    const casEntry = await buildRetainedCoalescedHistoryEntry(
      {
        operationId: 'op-1',
        operation: 'UPDATE',
        recordedAt: new Date().toISOString(),
        entityType: 'boq_items',
        payload: bigPayload,
      },
      { backend: opfs, syncQueueSnapshot: [] }
    );
    assert.equal(casEntry.storageMode, 'opfs_cas');
    assert.ok(casEntry.casDigest);
    assert.ok(await opfs.readText(casBlobPathForDigest(casEntry.casDigest!)));

    // (b) Quota pressure: safe GC reclaims ONLY terminal 'synced' blobs, never 'pending' blobs
    const tightOpfs = new InMemoryDurableFileBackend({ isAvailable: true, quotaBytes: 200 * 1024 });
    const syncedOld = await buildRetainedCoalescedHistoryEntry(
      {
        operationId: 'op-old-synced',
        operation: 'UPDATE',
        recordedAt: new Date().toISOString(),
        entityType: 'boq_items',
        payload: { id: 'old', blob: 'A'.repeat(90 * 1024) },
      },
      { backend: tightOpfs, syncQueueSnapshot: [] }
    );
    const pendingProtected = await buildRetainedCoalescedHistoryEntry(
      {
        operationId: 'op-pending-keep',
        operation: 'UPDATE',
        recordedAt: new Date().toISOString(),
        entityType: 'boq_items',
        payload: { id: 'keep', blob: 'B'.repeat(85 * 1024) },
      },
      { backend: tightOpfs, syncQueueSnapshot: [] }
    );
    const queueSnap: SyncQueueItem[] = [
      {
        id: 'sq-synced',
        entityType: 'boq_items',
        entityId: 'old',
        operation: 'UPDATE',
        payload: {},
        createdAt: new Date().toISOString(),
        status: 'synced',
        coalescedHistory: [syncedOld],
      },
      {
        id: 'sq-pending',
        entityType: 'boq_items',
        entityId: 'keep',
        operation: 'UPDATE',
        payload: {},
        createdAt: new Date().toISOString(),
        status: 'pending',
        coalescedHistory: [pendingProtected],
      },
    ];

    const afterGc = await buildRetainedCoalescedHistoryEntry(
      {
        operationId: 'op-new',
        operation: 'UPDATE',
        recordedAt: new Date().toISOString(),
        entityType: 'boq_items',
        payload: { id: 'new', blob: 'C'.repeat(80 * 1024) },
      },
      { backend: tightOpfs, syncQueueSnapshot: queueSnap }
    );
    assert.equal(afterGc.storageMode, 'opfs_cas');
    assert.equal(
      await tightOpfs.readText(casBlobPathForDigest(syncedOld.casDigest!)),
      null,
      'Synced CAS blob should be reclaimed by safe GC'
    );
    assert.notEqual(
      await tightOpfs.readText(casBlobPathForDigest(pendingProtected.casDigest!)),
      null,
      'Pending CAS blob must NEVER be reclaimed by GC'
    );

    // (c) Still exhausted with no reclaimable synced blobs -> fail-closed ForensicRetentionError
    await assert.rejects(
      () =>
        buildRetainedCoalescedHistoryEntry(
          {
            operationId: 'op-overflow',
            operation: 'UPDATE',
            recordedAt: new Date().toISOString(),
            entityType: 'boq_items',
            payload: { id: 'overflow', blob: 'D'.repeat(80 * 1024) },
          },
          { backend: tightOpfs, syncQueueSnapshot: [queueSnap[1]] }
        ),
      (err: unknown) => err instanceof ForensicRetentionError && err.code === 'FORENSIC_QUOTA_EXHAUSTED'
    );

    // (d) OPFS unavailable: <= 2 MB financial falls back inline; > 2 MB fails closed
    const noOpfs = new InMemoryDurableFileBackend({ isAvailable: false });
    const inlineFallback = await buildRetainedCoalescedHistoryEntry(
      {
        operationId: 'op-inline-fb',
        operation: 'UPDATE',
        recordedAt: new Date().toISOString(),
        entityType: 'boq_items',
        payload: bigPayload,
      },
      { backend: noOpfs, syncQueueSnapshot: [] }
    );
    assert.equal(inlineFallback.storageMode, 'inline');

    await assert.rejects(
      () =>
        buildRetainedCoalescedHistoryEntry(
          {
            operationId: 'op-too-big',
            operation: 'UPDATE',
            recordedAt: new Date().toISOString(),
            entityType: 'boq_items',
            payload: { id: 'huge', blob: 'Z'.repeat(2_200_000) },
          },
          { backend: noOpfs, syncQueueSnapshot: [] }
        ),
      (err: unknown) => err instanceof ForensicRetentionError && err.code === 'FORENSIC_RETENTION_REQUIRED'
    );
  });
});
