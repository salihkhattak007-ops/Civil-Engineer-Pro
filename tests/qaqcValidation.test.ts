import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateConcreteCubeSet } from '../src/engineering/qaqc';

describe('Phase 4 — Task 3: QA/QC Concrete Acceptance Validation', () => {
  describe('ACI 318-19 §26.12.3.1(b) Cylinder Criteria & Boundary Tests', () => {
    it('normal strength (fc <= 35 MPa): individual floor is fc - 3.5 MPa', () => {
      // fc = 28 MPa -> Required mean >= 28 MPa, Min individual >= 28 - 3.5 = 24.5 MPa
      const passSet = evaluateConcreteCubeSet({
        specifiedFcMPa: 28,
        cube1MPa: 30.5,
        cube2MPa: 29.0,
        cube3MPa: 24.5, // exactly on floor
        specimenStandard: 'aci318_cylinder',
      });
      assert.equal(passSet.ok, true);
      assert.equal(passSet.requiredMeanMpa, 28);
      assert.equal(passSet.minAllowedIndividualMpa, 24.5);
      assert.equal(passSet.passesMeanCriteria, true);
      assert.equal(passSet.passesIndividualCriteria, true);
      assert.equal(passSet.overallStatus, 'Passed');
      assert.match(passSet.clauseRef, /f'c ≤ 35 MPa: f'c - 3.5 MPa floor/);

      // Failing individual by 0.1 MPa
      const failIndividual = evaluateConcreteCubeSet({
        specifiedFcMPa: 28,
        cube1MPa: 34.0,
        cube2MPa: 32.0,
        cube3MPa: 24.4, // below 24.5 MPa floor
        specimenStandard: 'aci318_cylinder',
      });
      assert.equal(failIndividual.ok, true);
      assert.equal(failIndividual.passesMeanCriteria, true); // mean 30.13 >= 28
      assert.equal(failIndividual.passesIndividualCriteria, false);
      assert.equal(failIndividual.overallStatus, 'Failed');
      assert.match(failIndividual.notes, /Raise NCR/);

      // Failing mean criteria
      const failMean = evaluateConcreteCubeSet({
        specifiedFcMPa: 28,
        cube1MPa: 27.5,
        cube2MPa: 27.0,
        cube3MPa: 26.5,
        specimenStandard: 'aci318_cylinder',
      });
      assert.equal(failMean.ok, true);
      assert.equal(failMean.passesMeanCriteria, false);
      assert.equal(failMean.passesIndividualCriteria, true); // all > 24.5
      assert.equal(failMean.overallStatus, 'Failed');
    });

    it('exact boundary at fc = 35.0 MPa: uses fc - 3.5 MPa (31.5 MPa floor)', () => {
      const at35 = evaluateConcreteCubeSet({
        specifiedFcMPa: 35.0,
        cube1MPa: 37.0,
        cube2MPa: 36.5,
        cube3MPa: 31.5, // exactly on floor
        specimenStandard: 'aci318_cylinder',
      });
      assert.equal(at35.ok, true);
      assert.equal(at35.requiredMeanMpa, 35.0);
      assert.equal(at35.minAllowedIndividualMpa, 31.5);
      assert.equal(at35.passesMeanCriteria, true);
      assert.equal(at35.passesIndividualCriteria, true);
      assert.equal(at35.overallStatus, 'Passed');
      assert.match(at35.clauseRef, /f'c ≤ 35 MPa/);
    });

    it('high strength boundary at fc > 35 MPa: uses 0.90 * fc floor (not fc - 3.5 MPa)', () => {
      // For fc = 40 MPa:
      // ACI 318-19 §26.12.3.1(b)(2) requires 0.90 * 40 = 36.0 MPa floor
      // If the old fc - 3.5 rule were used, the floor would be 36.5 MPa
      const at40 = evaluateConcreteCubeSet({
        specifiedFcMPa: 40.0,
        cube1MPa: 42.0,
        cube2MPa: 42.5,
        cube3MPa: 36.2, // Passes under 36.0 MPa floor, would fail under 36.5 MPa
        specimenStandard: 'aci318_cylinder',
      });
      assert.equal(at40.ok, true);
      assert.equal(at40.requiredMeanMpa, 40.0);
      assert.equal(at40.minAllowedIndividualMpa, 36.0);
      assert.equal(at40.overallStatus, 'Passed');
      assert.match(at40.clauseRef, /f'c > 35 MPa: 0.90·f'c floor/);

      // For fc = 60 MPa:
      // Floor is 0.90 * 60 = 54.0 MPa
      const at60Fail = evaluateConcreteCubeSet({
        specifiedFcMPa: 60.0,
        cube1MPa: 65.0,
        cube2MPa: 63.0,
        cube3MPa: 53.5, // below 54.0 MPa floor
        specimenStandard: 'aci318_cylinder',
      });
      assert.equal(at60Fail.minAllowedIndividualMpa, 54.0);
      assert.equal(at60Fail.passesIndividualCriteria, false);
      assert.equal(at60Fail.overallStatus, 'Failed');
    });
  });

  describe('BS EN 206 Cube Conformity Criteria', () => {
    it('Table B.1 (Identity Testing for Certified Mixes, n=3): requires Mean >= fck,cube + 1.0 MPa and min >= fck,cube - 4.0 MPa', () => {
      const specified = 30; // C25/30 cube target 30 MPa
      const identityPass = evaluateConcreteCubeSet({
        specifiedFcMPa: specified,
        cube1MPa: 32.0,
        cube2MPa: 31.5,
        cube3MPa: 30.0,
        specimenStandard: 'bs_en206_cube_identity',
      });
      assert.equal(identityPass.ok, true);
      assert.equal(identityPass.requiredMeanMpa, 31.0); // 30 + 1.0
      assert.equal(identityPass.minAllowedIndividualMpa, 26.0); // 30 - 4.0
      assert.equal(identityPass.passesMeanCriteria, true);
      assert.equal(identityPass.passesIndividualCriteria, true);
      assert.equal(identityPass.overallStatus, 'Passed');
      assert.equal(identityPass.strengthBasisLabel, 'fck,cube (150 mm Cube)');
      assert.match(identityPass.clauseRef, /Table B\.1/);

      // Fails identity mean even when all individual cubes exceed target
      const identityFailMean = evaluateConcreteCubeSet({
        specifiedFcMPa: specified,
        cube1MPa: 30.5,
        cube2MPa: 30.5,
        cube3MPa: 30.2, // mean = 30.4 < 31.0
        specimenStandard: 'bs_en206_cube_identity',
      });
      assert.equal(identityFailMean.passesMeanCriteria, false);
      assert.equal(identityFailMean.overallStatus, 'Failed');
    });

    it('Table 17 Method A (Initial Production, n=3): requires Mean >= fck,cube + 4.0 MPa and min >= fck,cube - 4.0 MPa', () => {
      const specified = 30;
      // Break set with Mean = 33.0 MPa passes identity (+1.0) but fails initial (+4.0)
      const initialFail = evaluateConcreteCubeSet({
        specifiedFcMPa: specified,
        cube1MPa: 34.0,
        cube2MPa: 33.0,
        cube3MPa: 32.0, // mean = 33.0 < 34.0 (30 + 4.0)
        specimenStandard: 'bs_en206_cube_initial',
      });
      assert.equal(initialFail.ok, true);
      assert.equal(initialFail.requiredMeanMpa, 34.0);
      assert.equal(initialFail.minAllowedIndividualMpa, 26.0);
      assert.equal(initialFail.passesMeanCriteria, false);
      assert.equal(initialFail.overallStatus, 'Failed');
      assert.match(initialFail.clauseRef, /Table 17/);

      const initialPass = evaluateConcreteCubeSet({
        specifiedFcMPa: specified,
        cube1MPa: 36.0,
        cube2MPa: 35.0,
        cube3MPa: 33.0, // mean = 34.67 >= 34.0
        specimenStandard: 'bs_en206_cube_initial',
      });
      assert.equal(initialPass.passesMeanCriteria, true);
      assert.equal(initialPass.passesIndividualCriteria, true);
      assert.equal(initialPass.overallStatus, 'Passed');
    });
  });

  describe('Specimen Standard Distinction and Mixing Prevention', () => {
    it('provides clear caution notes warning against mixing cube breaks with cylinder targets', () => {
      const cubeEval = evaluateConcreteCubeSet({
        specifiedFcMPa: 30,
        cube1MPa: 35,
        cube2MPa: 35,
        cube3MPa: 35,
        specimenStandard: 'bs_en206_cube_initial',
      });
      assert.match(cubeEval.cautionNote, /fck,cube/);
      assert.match(cubeEval.cautionNote, /Do not mix cylinder f'c targets directly with cube breaks/i);

      const identityEval = evaluateConcreteCubeSet({
        specifiedFcMPa: 30,
        cube1MPa: 35,
        cube2MPa: 35,
        cube3MPa: 35,
        specimenStandard: 'bs_en206_cube_identity',
      });
      assert.match(identityEval.cautionNote, /Requires certified continuous production conformity/);

      const cylEval = evaluateConcreteCubeSet({
        specifiedFcMPa: 30,
        cube1MPa: 35,
        cube2MPa: 35,
        cube3MPa: 35,
        specimenStandard: 'aci318_cylinder',
      });
      assert.match(cylEval.cautionNote, /cured 150×300 mm cylinder/i);
    });
  });

  describe('Missing, Invalid, and Boundary Specimen Inputs', () => {
    it('rejects specified strength outside 10 to 100 MPa range', () => {
      const tooLow = evaluateConcreteCubeSet({
        specifiedFcMPa: 8,
        cube1MPa: 25,
        cube2MPa: 25,
        cube3MPa: 25,
      });
      assert.equal(tooLow.ok, false);
      assert.ok(tooLow.errors.some((e) => e.includes('between 10 MPa and 100 MPa')));

      const tooHigh = evaluateConcreteCubeSet({
        specifiedFcMPa: 110,
        cube1MPa: 115,
        cube2MPa: 115,
        cube3MPa: 115,
      });
      assert.equal(tooHigh.ok, false);
      assert.ok(tooHigh.errors.some((e) => e.includes('between 10 MPa and 100 MPa')));
    });

    it('rejects NaN, zero, negative, or excessive break values (> 150 MPa)', () => {
      const nanTest = evaluateConcreteCubeSet({
        specifiedFcMPa: 30,
        cube1MPa: Number.NaN,
        cube2MPa: 32,
        cube3MPa: 30,
      });
      assert.equal(nanTest.ok, false);
      assert.equal(nanTest.overallStatus, 'Failed');

      const negativeTest = evaluateConcreteCubeSet({
        specifiedFcMPa: 30,
        cube1MPa: -5,
        cube2MPa: 32,
        cube3MPa: 30,
      });
      assert.equal(negativeTest.ok, false);

      const excessiveTest = evaluateConcreteCubeSet({
        specifiedFcMPa: 30,
        cube1MPa: 200,
        cube2MPa: 32,
        cube3MPa: 30,
      });
      assert.equal(excessiveTest.ok, false);
      assert.ok(excessiveTest.errors.some((e) => e.includes('between 0.1 MPa and 150 MPa')));
    });
  });
});
