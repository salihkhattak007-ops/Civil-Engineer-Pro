import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeStructuralBeam, buildBeamStationsCsv } from '../src/services/beamDiagramEngine';

test('analyzeStructuralBeam matches exact classical formulas for Simply Supported beam under UDL + Midspan Point Load', () => {
  // L = 8 m, w = 20 kN/m, P = 40 kN at a = 4 m
  // R_A = R_B = 20*8/2 + 40/2 = 100 kN
  // M_max = wL^2/8 + PL/4 = 160 + 80 = 240 kN.m at x = 4 m
  const res = analyzeStructuralBeam({
    supportType: 'simply_supported',
    spanM: 8,
    udlKnPerM: 20,
    pointLoadKn: 40,
    pointLoadPosM: 4,
    widthMm: 350,
    depthMm: 650,
    fcMpa: 28,
  });

  assert.equal(res.valid, true);
  assert.equal(res.reactionLeftKn, 100);
  assert.equal(res.reactionRightKn, 100);
  assert.ok(Math.abs(res.maxPosMomentKnM - 240) < 0.05);
  assert.equal(res.maxPosMomentXM, 4);
  assert.equal(res.maxNegMomentKnM, 0);

  // Exact midspan elastic deflection = (5wL^4)/(384EI) + (PL^3)/(48EI)
  const expectedDeflMm =
    (((5 * 20 * 8 ** 4) / (384 * res.eiKnM2)) + ((40 * 8 ** 3) / (48 * res.eiKnM2))) * 1000;
  assert.ok(Math.abs(res.maxDeflectionMm - expectedDeflMm) < 0.05);
  assert.equal(res.allowableDeflectionMm, 22.22); // 8000 / 360
  assert.equal(res.serviceabilityPass, true);
});

test('analyzeStructuralBeam matches exact Cantilever and Fixed-Fixed formulas and exports station CSV', () => {
  // Cantilever: L = 4 m, w = 15 kN/m, P = 25 kN at tip (a = 4 m)
  // R_A = 15*4 + 25 = 85 kN; M_A = -(15*16/2 + 25*4) = -220 kN.m
  const cant = analyzeStructuralBeam({
    supportType: 'cantilever',
    spanM: 4,
    udlKnPerM: 15,
    pointLoadKn: 25,
    pointLoadPosM: 4,
    widthMm: 350,
    depthMm: 600,
    fcMpa: 30,
  });
  assert.equal(cant.valid, true);
  assert.equal(cant.reactionLeftKn, 85);
  assert.equal(cant.reactionRightKn, 0);
  assert.equal(cant.fixedMomentLeftKnM, -220);
  assert.equal(cant.maxNegMomentKnM, -220);

  // Fixed-Fixed: L = 6 m, w = 24 kN/m, P = 0
  // M_end = -wL^2/12 = -72 kN.m; M_mid = +wL^2/24 = +36 kN.m
  const fixed = analyzeStructuralBeam({
    supportType: 'fixed_fixed',
    spanM: 6,
    udlKnPerM: 24,
    pointLoadKn: 0,
    pointLoadPosM: 3,
    widthMm: 300,
    depthMm: 550,
    fcMpa: 28,
  });
  assert.equal(fixed.valid, true);
  assert.equal(fixed.fixedMomentLeftKnM, -72);
  assert.equal(fixed.fixedMomentRightKnM, -72);
  assert.ok(Math.abs(fixed.maxPosMomentKnM - 36) < 0.05);

  const csv = buildBeamStationsCsv(fixed, 'KPR-2026-014');
  const lines = csv.split('\n');
  assert.equal(lines.length, fixed.points.length + 1);
  assert.ok(lines[0].includes('Bending Moment M (kN.m)'));

  const invalid = analyzeStructuralBeam({
    supportType: 'simply_supported',
    spanM: 0,
    udlKnPerM: 10,
    pointLoadKn: 0,
    pointLoadPosM: 0,
    widthMm: 300,
    depthMm: 500,
    fcMpa: 28,
  });
  assert.equal(invalid.valid, false);
  assert.ok(Boolean(invalid.error));
});
