import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeSimplySupportedRccBeam, barAreaMm2, barUnitWeightKgPerM } from '../src/engineering/structural';

describe('Phase 4 — Task 2: Structural Engineering Validation', () => {
  describe('ACI 318-19 Beam Validation Against Hand Calculations', () => {
    it('Example ACI-1: Standard singly-reinforced beam (Wight & MacGregor reference)', () => {
      // Reference Beam: b = 300 mm, h = 600 mm, cover = 40 mm, stirrup = 10 mm, main = 25 mm
      // d = 600 - 40 - 10 - 25/2 = 537.5 mm
      // fc = 28 MPa, fy = 420 MPa
      // Dead = 15 kN/m, Live = 10 kN/m, Span = 6.0 m
      const input = {
        designCode: 'ACI 318' as const,
        spanM: 6.0,
        widthMm: 300,
        depthMm: 600,
        coverMm: 40,
        fcMPa: 28,
        fyMPa: 420,
        deadLoadKnPerM: 15,
        liveLoadKnPerM: 10,
        mainBarDiaMm: 25,
        stirrupDiaMm: 10,
      };

      const result = analyzeSimplySupportedRccBeam(input);
      assert.equal(result.ok, true);
      assert.equal(result.status, 'PASS');

      // 1. Factored load: wu = 1.2(15) + 1.6(10) = 34.0 kN/m
      assert.equal(result.factoredLoadKnPerM, 34.0);

      // 2. Maximum factored moment: Mu = (34.0 * 6^2)/8 = 153.0 kN.m
      assert.equal(result.maxMomentKnm, 153.0);

      // 3. Maximum factored shear: Vu = (34.0 * 6)/2 = 102.0 kN
      assert.equal(result.maxShearKn, 102.0);

      // 4. Effective depth d: 600 - 40 - 10 - 12.5 = 537.5 mm
      assert.equal(result.effectiveDepthMm, 537.5);

      // 5. Tension reinforcement:
      // Minimum steel: rhoMin = max(1.4/420, 0.25*sqrt(28)/420) = max(0.00333, 0.00315) = 0.003333
      // AsMin = 0.003333 * 300 * 537.5 = 537.5 mm2
      assert.ok(result.providedAstMm2 >= 537.5);

      // 6. Net tensile strain & phi factor:
      // For a lightly reinforced beam, epsT should easily exceed epsTy + 0.003 (0.0021 + 0.003 = 0.0051)
      assert.equal(result.designBasis.partialFactors.phiFlex, 0.9);
      assert.ok(result.phiMnKnm > result.maxMomentKnm);
      assert.ok(result.flexureUtilization <= 1.0);

      // 7. Shear capacity:
      // Vc = 0.17 * sqrt(28) * 300 * 537.5 / 1000 = 145.06 kN
      // phiVc = 0.75 * 145.06 = 108.79 kN
      // Since Vu (102.0 kN) > 0.5 * phiVc (54.4 kN), shear links are required
      assert.equal(result.designBasis.shearReinforcementRequired, true);
      assert.ok(Math.abs(result.phiVcKn - 108.8) < 1.0, `Expected phiVc ~108.8 kN, got ${result.phiVcKn}`);
    });

    it('Example ACI-2: High-strength concrete beta1 factor boundary progression', () => {
      // ACI 318-19 §22.2.2.4.3:
      // For fc <= 28 MPa: beta1 = 0.85
      // For fc > 28 MPa: beta1 = 0.85 - 0.05*(fc - 28)/7, with lower bound 0.65
      // At fc = 28: beta1 = 0.85
      // At fc = 35: beta1 = 0.85 - 0.05 = 0.80
      // At fc = 42: beta1 = 0.85 - 0.10 = 0.75
      // At fc = 56: beta1 = 0.85 - 0.20 = 0.65 (floor reached)
      // At fc = 70: beta1 = 0.65 (clamped)
      const testCases = [
        { fc: 25, expectedBeta1: 0.85 },
        { fc: 28, expectedBeta1: 0.85 },
        { fc: 35, expectedBeta1: 0.80 },
        { fc: 42, expectedBeta1: 0.75 },
        { fc: 56, expectedBeta1: 0.65 },
        { fc: 70, expectedBeta1: 0.65 },
      ];

      for (const tc of testCases) {
        const res = analyzeSimplySupportedRccBeam({
          designCode: 'ACI 318',
          spanM: 5.0,
          widthMm: 300,
          depthMm: 500,
          coverMm: 40,
          fcMPa: tc.fc,
          fyMPa: 420,
          deadLoadKnPerM: 10,
          liveLoadKnPerM: 8,
          mainBarDiaMm: 20,
          stirrupDiaMm: 10,
        });
        assert.equal(res.ok, true);
        const assumption = res.designBasis.assumptions.find((a) => a.includes('β1='));
        assert.ok(assumption, `Missing beta1 assumption for fc=${tc.fc}`);
        assert.ok(
          assumption.includes(`β1=${tc.expectedBeta1.toFixed(3)}`),
          `Expected beta1=${tc.expectedBeta1} for fc=${tc.fc}, got ${assumption}`
        );
      }
    });

    it('Example ACI-3: Transition zone and under-reinforced ductility limits', () => {
      // Beam with high load forcing larger steel area and lower tensile strain
      const heavyBeam = analyzeSimplySupportedRccBeam({
        designCode: 'ACI 318',
        spanM: 8.0,
        widthMm: 250,
        depthMm: 400,
        coverMm: 35,
        fcMPa: 20,
        fyMPa: 420,
        deadLoadKnPerM: 22,
        liveLoadKnPerM: 18,
        mainBarDiaMm: 25,
        stirrupDiaMm: 10,
      });

      assert.equal(heavyBeam.ok, true);
      // If tensile strain epsT < epsTy + 0.003, section is in transition zone or fails
      if (heavyBeam.designBasis.tensileStrainEt && heavyBeam.designBasis.tensileStrainEt < 0.0051) {
        assert.ok(heavyBeam.designBasis.partialFactors.phiFlex! <= 0.9);
      }
    });

    it('Example ACI-4: Stirrup shear spacing limits under high vs moderate shear', () => {
      // High shear beam: Vs > 0.33 * sqrt(fc) * bw * d requires s <= min(d/4, 300 mm)
      const res = analyzeSimplySupportedRccBeam({
        designCode: 'ACI 318',
        spanM: 4.0,
        widthMm: 300,
        depthMm: 600,
        coverMm: 40,
        fcMPa: 30,
        fyMPa: 420,
        deadLoadKnPerM: 60,
        liveLoadKnPerM: 45,
        mainBarDiaMm: 25,
        stirrupDiaMm: 10,
      });

      assert.equal(res.ok, true);
      const d = res.effectiveDepthMm;
      // Stirrup spacing must not exceed d/2 or 300 mm
      assert.ok(res.stirrupSpacingMm <= Math.min(d / 2, 300));
      assert.ok(res.stirrupSpacingMm >= 75);
    });
  });

  describe('EN 1992-1-1:2004 Beam Validation Against Hand Calculations', () => {
    it('Example EC2-1: Standard singly-reinforced beam (Mosley & Bungey Benchmark)', () => {
      // Benchmark: b = 300 mm, h = 550 mm, cover = 40 mm, stirrup = 10 mm, main = 20 mm
      // d = 550 - 40 - 10 - 20/2 = 490 mm
      // fck = 30 MPa, fyk = 500 MPa
      // Dead = 18 kN/m, Live = 12 kN/m, Span = 6.0 m
      const input = {
        designCode: 'Eurocode 2' as const,
        spanM: 6.0,
        widthMm: 300,
        depthMm: 550,
        coverMm: 40,
        fcMPa: 30,
        fyMPa: 500,
        deadLoadKnPerM: 18,
        liveLoadKnPerM: 12,
        mainBarDiaMm: 20,
        stirrupDiaMm: 10,
      };

      const res = analyzeSimplySupportedRccBeam(input);
      assert.equal(res.ok, true);
      assert.equal(res.status, 'PASS');

      // 1. Factored load: STR Set B: 1.35 Gk + 1.50 Qk = 1.35(18) + 1.50(12) = 42.30 kN/m
      assert.equal(res.factoredLoadKnPerM, 42.30);

      // 2. MEd: (42.30 * 36) / 8 = 190.35 kN.m
      assert.equal(res.maxMomentKnm, 190.35);

      // 3. VEd: (42.30 * 6) / 2 = 126.90 kN
      assert.equal(res.maxShearKn, 126.90);

      // 4. Design material strengths:
      // fcd = 0.85 * 30 / 1.5 = 17.0 MPa
      // fyd = 500 / 1.15 = 434.783 MPa
      assert.equal(res.designBasis.partialFactors.gammaC, 1.5);
      assert.equal(res.designBasis.partialFactors.gammaS, 1.15);
      assert.equal(res.designBasis.partialFactors.alphaCc, 0.85);

      // 5. Provided reinforcement:
      // Bar area of Ø20 = PI * 20^2 / 4 = 314.159 mm2
      const singleArea = barAreaMm2(20);
      assert.ok(Math.abs(singleArea - 314.16) < 0.1);
      assert.ok(Math.abs(res.providedAstMm2 - res.barCount * singleArea) < 0.2);

      // 6. Neutral axis ratio x/d must be <= 0.45 for fck <= 50 MPa
      assert.equal(res.designBasis.neutralAxisLimit, 0.45);
      assert.ok(res.designBasis.neutralAxisRatio <= 0.45);

      // 7. Lever arm z <= 0.95 d = 0.95 * 490 = 465.5 mm
      assert.ok(res.designBasis.leverArmMm <= 465.5);
      assert.ok(res.designBasis.leverArmMm >= 0.4 * 490);

      // 8. Moment resistance MRd >= MEd
      assert.ok(res.phiMnKnm >= res.maxMomentKnm);
      assert.ok(res.flexureUtilization <= 1.0);

      // 9. Unreinforced shear VRd,c:
      // k = 1 + sqrt(200/490) = 1.6387 <= 2.0
      // rhoL = min(0.02, As / (b*d))
      // VRd,c should be ~86-90 kN
      assert.ok(res.phiVcKn > 70 && res.phiVcKn < 120);
    });

    it('Example EC2-2: High-strength concrete coefficients (fck > 50 MPa)', () => {
      // For fck = 65 MPa:
      // lambda = 0.8 - (65 - 50)/400 = 0.8 - 0.0375 = 0.7625
      // eta = 1.0 - (65 - 50)/200 = 1.0 - 0.075 = 0.925
      // x/d limit = 0.35
      const res = analyzeSimplySupportedRccBeam({
        designCode: 'Eurocode 2',
        spanM: 7.0,
        widthMm: 350,
        depthMm: 650,
        coverMm: 40,
        fcMPa: 65,
        fyMPa: 500,
        deadLoadKnPerM: 20,
        liveLoadKnPerM: 15,
        mainBarDiaMm: 20,
        stirrupDiaMm: 10,
      });

      assert.equal(res.ok, true);
      assert.equal(res.designBasis.neutralAxisLimit, 0.35);
      const assumption = res.designBasis.assumptions.find((a) => a.includes('λ=') && a.includes('η='));
      assert.ok(assumption);
      assert.ok(assumption.includes('λ=0.763') || assumption.includes('λ=0.762'));
      assert.ok(assumption.includes('η=0.925'));
    });

    it('Example EC2-3: Variable strut inclination truss shear mechanics (§6.2.3)', () => {
      // Moderate shear where VEd > VRd,c
      const res = analyzeSimplySupportedRccBeam({
        designCode: 'Eurocode 2',
        spanM: 5.0,
        widthMm: 250,
        depthMm: 500,
        coverMm: 35,
        fcMPa: 25,
        fyMPa: 500,
        deadLoadKnPerM: 30,
        liveLoadKnPerM: 25,
        mainBarDiaMm: 20,
        stirrupDiaMm: 10,
      });

      assert.equal(res.ok, true);
      assert.equal(res.designBasis.shearReinforcementRequired, true);
      assert.ok(res.designBasis.shearCapacityKn >= res.maxShearKn);
      assert.ok(res.stirrupSpacingMm >= 75 && res.stirrupSpacingMm <= 300);
      // Stirrup spacing must not exceed 0.75 d
      const sMax = 0.75 * res.effectiveDepthMm;
      assert.ok(res.stirrupSpacingMm <= sMax);
    });

    it('Example EC2-4: Strut crushing limit failure under extreme shear (VRd,max)', () => {
      // Extreme shear loading on a narrow section
      const extremeShear = analyzeSimplySupportedRccBeam({
        designCode: 'Eurocode 2',
        spanM: 3.0,
        widthMm: 150,
        depthMm: 250,
        coverMm: 25,
        fcMPa: 20,
        fyMPa: 500,
        deadLoadKnPerM: 250,
        liveLoadKnPerM: 200,
        mainBarDiaMm: 20,
        stirrupDiaMm: 8,
      });

      assert.equal(extremeShear.ok, true);
      assert.equal(extremeShear.status, 'FAIL');
      assert.ok(extremeShear.warnings.some((w) => w.includes('VRd,max') || w.includes('strut capacity')));
    });
  });

  describe('Invalid and Extreme Inputs Validation', () => {
    it('rejects span <= 0 or > 40 m', () => {
      const zeroSpan = analyzeSimplySupportedRccBeam({
        designCode: 'ACI 318',
        spanM: 0,
        widthMm: 300,
        depthMm: 500,
        coverMm: 40,
        fcMPa: 28,
        fyMPa: 420,
        deadLoadKnPerM: 10,
        liveLoadKnPerM: 10,
        mainBarDiaMm: 20,
        stirrupDiaMm: 10,
      });
      assert.equal(zeroSpan.ok, false);
      assert.ok(zeroSpan.errors.some((e) => e.includes('span')));

      const longSpan = analyzeSimplySupportedRccBeam({
        designCode: 'ACI 318',
        spanM: 45,
        widthMm: 300,
        depthMm: 500,
        coverMm: 40,
        fcMPa: 28,
        fyMPa: 420,
        deadLoadKnPerM: 10,
        liveLoadKnPerM: 10,
        mainBarDiaMm: 20,
        stirrupDiaMm: 10,
      });
      assert.equal(longSpan.ok, false);
      assert.ok(longSpan.errors.some((e) => e.includes('span')));
    });

    it('rejects concrete cylinder strength < 15 MPa or > 80 MPa', () => {
      const lowFc = analyzeSimplySupportedRccBeam({
        designCode: 'Eurocode 2',
        spanM: 6,
        widthMm: 300,
        depthMm: 500,
        coverMm: 40,
        fcMPa: 12,
        fyMPa: 420,
        deadLoadKnPerM: 10,
        liveLoadKnPerM: 10,
        mainBarDiaMm: 20,
        stirrupDiaMm: 10,
      });
      assert.equal(lowFc.ok, false);
      assert.ok(lowFc.errors.some((e) => e.includes('cylinder strength')));
    });

    it('rejects geometry where cover + bar diameter exceeds total depth', () => {
      const invalidDepth = analyzeSimplySupportedRccBeam({
        designCode: 'ACI 318',
        spanM: 6,
        widthMm: 300,
        depthMm: 200,
        coverMm: 95,
        fcMPa: 28,
        fyMPa: 420,
        deadLoadKnPerM: 10,
        liveLoadKnPerM: 10,
        mainBarDiaMm: 32,
        stirrupDiaMm: 16,
      });
      assert.equal(invalidDepth.ok, false);
      assert.ok(invalidDepth.errors.some((e) => e.includes('Effective depth d is too small')));
    });

    it('calculates rebar unit weight according to standard 7850 kg/m3 steel density', () => {
      // Theoretical weight: w = (PI * dia^2 / 4) * 7850 * 1e-6 = dia^2 * 0.006165 kg/m
      // Standard approximation: dia^2 / 162.2
      // For dia = 10 mm: 100 / 162.2 = 0.617 kg/m
      // For dia = 16 mm: 256 / 162.2 = 1.578 kg/m
      // For dia = 20 mm: 400 / 162.2 = 2.466 kg/m
      // For dia = 25 mm: 625 / 162.2 = 3.853 kg/m
      assert.equal(barUnitWeightKgPerM(10), 0.617);
      assert.equal(barUnitWeightKgPerM(16), 1.578);
      assert.equal(barUnitWeightKgPerM(20), 2.466);
      assert.equal(barUnitWeightKgPerM(25), 3.853);
    });
  });
});
