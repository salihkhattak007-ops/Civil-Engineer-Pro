import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBbsScheduleCsv,
  computeBbsLineItem,
  createDefaultBbsSeedItems,
  rebarUnitWeightKgPerM,
  summarizeBbsSchedule,
} from '../src/services/barBendingSchedule';

test('rebarUnitWeightKgPerM matches standard steel unit weights (7850 kg/m³)', () => {
  assert.ok(Math.abs(rebarUnitWeightKgPerM(10) - 0.617) < 0.002);
  assert.ok(Math.abs(rebarUnitWeightKgPerM(12) - 0.888) < 0.002);
  assert.ok(Math.abs(rebarUnitWeightKgPerM(16) - 1.578) < 0.003);
  assert.ok(Math.abs(rebarUnitWeightKgPerM(20) - 2.466) < 0.003);
  assert.ok(Math.abs(rebarUnitWeightKgPerM(25) - 3.853) < 0.003);
});

test('computeBbsLineItem applies ACI 315 / BS 8666 bend deductions for L-bar, U-bar, and 135° seismic stirrups', () => {
  const lBar = computeBbsLineItem({
    id: '1',
    barMark: 'BM-01',
    member: 'Column Starter',
    shape: 'l_bar',
    diameterMm: 20,
    dimAMm: 3000,
    dimBMm: 500,
    count: 10,
  });
  // 3000 + 500 - 2*20 = 3460 mm
  assert.equal(lBar.cutLengthMm, 3460);
  assert.equal(lBar.totalLengthM, 34.6);
  assert.equal(lBar.stockBars12m, 3);

  const uBar = computeBbsLineItem({
    id: '2',
    barMark: 'BM-02',
    member: 'Pier Cap',
    shape: 'u_bar',
    diameterMm: 25,
    dimAMm: 4000,
    dimBMm: 600,
    count: 4,
  });
  // 4000 + 2*600 - 4*25 = 5100 mm
  assert.equal(uBar.cutLengthMm, 5100);

  const stirrup = computeBbsLineItem({
    id: '3',
    barMark: 'BM-03',
    member: 'Seismic Tie',
    shape: 'stirrup_135',
    diameterMm: 10,
    dimAMm: 500,
    dimBMm: 500,
    coverMm: 40,
    count: 20,
  });
  // innerA = innerB = 500 - 80 - 10 = 410; 2*(410+410) + 200 - 120 = 1720 mm
  assert.equal(stirrup.cutLengthMm, 1720);
  assert.equal(stirrup.totalLengthM, 34.4);
});

test('summarizeBbsSchedule aggregates diameter subtotals, stock bars, and exports valid CSV', () => {
  const summary = summarizeBbsSchedule(createDefaultBbsSeedItems());
  assert.equal(summary.items.length, 3);
  assert.equal(summary.byDiameter.length, 3);
  assert.ok(summary.grandTotalWeightKg > 300);
  assert.ok(summary.grandTotalTonnes > 0.3);
  assert.ok(summary.totalStockBars12m >= 10);

  const csv = buildBbsScheduleCsv(summary, 'KPR-2026-014');
  const lines = csv.split('\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[0].includes('Cut Length (mm)'));
  assert.ok(lines[1].includes('KPR-2026-014,BM-01'));
});
