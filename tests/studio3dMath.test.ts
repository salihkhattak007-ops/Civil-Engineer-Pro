import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compute3DPointMeasurement,
  computeBoxPartMetrics,
  summarizeAssemblyStats,
  type Studio3DPartMeta,
} from '../src/engineering/studio3dMath';

test('computeBoxPartMetrics calculates volume and mass accurately by structural grade', () => {
  const rcc = computeBoxPartMetrics([10, 0.5, 8], 'C35/45 RCC');
  assert.equal(rcc.volumeM3, 40);
  assert.equal(rcc.densityKgM3, 2400);
  assert.equal(rcc.massTonnes, 96);

  const steel = computeBoxPartMetrics([2, 1, 1], 'ASTM A992 Structural Steel', 0.25);
  assert.equal(steel.volumeM3, 0.5);
  assert.equal(steel.massTonnes, 3.93);
});

test('summarizeAssemblyStats aggregates concrete volume, steel mass, and total tonnage', () => {
  const parts: Studio3DPartMeta[] = [
    {
      id: 'p1',
      name: 'Pile Cap',
      category: 'Foundation',
      materialGrade: 'C40/50 High-Strength Concrete',
      densityKgM3: 2450,
      dimensionsM: [8, 1, 4],
      volumeM3: 32,
      massTonnes: 78.4,
      baseY: 0.5,
      explodeWeight: 0,
    },
    {
      id: 'p2',
      name: 'Steel Chord',
      category: 'Superstructure',
      materialGrade: 'ASTM A992 Structural Steel',
      densityKgM3: 7850,
      dimensionsM: [12, 0.3, 0.3],
      volumeM3: 1.08,
      massTonnes: 8.48,
      baseY: 4,
      explodeWeight: 1.2,
    },
    {
      id: 'p3',
      name: 'Subgrade',
      category: 'Earthworks',
      materialGrade: 'Compacted Engineered Soil',
      densityKgM3: 1900,
      dimensionsM: [10, 1, 5],
      volumeM3: 50,
      massTonnes: 95,
      baseY: 0.5,
      explodeWeight: 0,
    },
  ];

  const stats = summarizeAssemblyStats(parts);
  assert.equal(stats.partCount, 3);
  assert.equal(stats.concreteVolumeM3, 32);
  assert.equal(stats.steelMassTonnes, 8.5);
  assert.equal(stats.totalEstimatedMassTonnes, 181.9);
});

test('compute3DPointMeasurement computes 3D slope distance, horizontal plan, delta-Y, and grade', () => {
  const m = compute3DPointMeasurement({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 4 });
  assert.equal(m.horizontalDistanceM, 5);
  assert.equal(m.deltaYM, 4);
  assert.equal(m.slopeDistanceM, 6.403);
  assert.equal(m.gradePercent, 80);
  assert.equal(m.inclinationDeg, 38.7);

  const flat = compute3DPointMeasurement({ x: 2, y: 5, z: -1 }, { x: 2, y: 5, z: 9 });
  assert.equal(flat.horizontalDistanceM, 10);
  assert.equal(flat.deltaYM, 0);
  assert.equal(flat.slopeDistanceM, 10);
  assert.equal(flat.gradePercent, 0);
  assert.equal(flat.inclinationDeg, 0);
});
