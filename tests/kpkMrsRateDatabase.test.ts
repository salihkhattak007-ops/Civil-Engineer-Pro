import test from 'node:test';
import assert from 'node:assert';
import { normalizeRateBasis } from '../src/engineering/quantitySurveying';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import { WorkspaceService } from '../src/services/workspaceService';
import { createDefaultUsers } from '../src/security/rbac';

test('Phase 5C — KPK MRS Rate Database & Unit Basis Integrity', async (t) => {
  await t.test('1. Rate Basis Normalization & Conversion', () => {
    // Per 100 CFT to Per CFT conversion factor 0.01
    const res1 = normalizeRateBasis(38250.00, 'Per 100 CFT', 'Per CFT');
    assert.strictEqual(res1.conversionFactor, 0.01);
    assert.strictEqual(res1.normalizedRate, 382.5);

    // Per CFT to Per 100 CFT conversion factor 100.0
    const res2 = normalizeRateBasis(450.00, 'Per CFT', 'Per 100 CFT');
    assert.strictEqual(res2.conversionFactor, 100.0);
    assert.strictEqual(res2.normalizedRate, 45000.0);

    // Incompatible unit conversion throws error
    assert.throws(() => {
      normalizeRateBasis(1000, 'Per Metric Ton', 'Per Cubic Metre');
    }, /Incompatible rate basis conversion/);
  });

  await t.test('2. MRS Rate Database Operations, CSV Import & Verification Workflow', async () => {
    const adapter = new InMemoryStorageAdapter();
    const service = new WorkspaceService(adapter);
    await service.initialize();

    const users = createDefaultUsers(new Date().toISOString());
    const principal = users.find((u) => u.role === 'principal_engineer')!;

    // Test CSV import
    const csvData = `itemCode,department,chapter,description,unit,rateBasis,compositeRate,labourRate,pageReference
06-080,Buildings & Roads,Chapter 6: Concrete,Precast RCC Girder M30,m³,Per Cubic Metre,32500,8100,Page 105 Table 6.30`;

    const importedCount = await service.importMRSRatesCSV(csvData, '2025 First Bi-Annual', 'Peshawar', 'KPK Gazette No. 42', principal);
    assert.strictEqual(importedCount, 1);

    const snapshot = await service.getSnapshot();
    const imported = snapshot.mrsRates.find((r) => r.itemCode === '06-080');
    assert.ok(imported);
    assert.strictEqual(imported.verificationStatus, 'Imported — Not Verified');
    assert.strictEqual(imported.compositeRate, 32500);

    // Test Verification Workflow
    await service.verifyMRSRate(
      imported.id,
      'Verified Official MRS Rate',
      principal.name,
      'Checked against official KPK MRS 2025 First Bi-Annual PDF Gazette Table 6.30.',
      principal
    );

    const updatedSnap = await service.getSnapshot();
    const verified = updatedSnap.mrsRates.find((r) => r.id === imported.id);
    assert.ok(verified);
    assert.strictEqual(verified.verificationStatus, 'Verified Official MRS Rate');
    assert.strictEqual(verified.verifiedBy, principal.name);
    assert.ok(verified.verificationEvidence);
    assert.match(verified.verificationEvidence, /PDF Gazette/);

    // Test Insertion into BOQ
    const project = updatedSnap.projects[0];
    assert.ok(project);

    const boqItem = await service.insertMRSRateIntoBOQ(
      project.id,
      verified.id,
      45.5,
      'Peshawar',
      '2025 First Bi-Annual',
      principal
    );

    assert.ok(boqItem);
    assert.strictEqual(boqItem.mrsCode, '06-080');
    assert.strictEqual(boqItem.quantity, 45.5);
    assert.strictEqual(boqItem.rate, 32500);
    assert.strictEqual(boqItem.amount, 45.5 * 32500);
    assert.strictEqual(boqItem.isNSI, false);
  });
});
