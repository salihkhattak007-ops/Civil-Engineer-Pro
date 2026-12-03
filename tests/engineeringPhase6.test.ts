import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import {
  calculateConcreteMix,
  computePlanarDistanceAndBearing,
  convertLatLonToUtm,
  formatCalculationScalarMap,
} from '../src/engineering/calculators';
import {
  CALC_LIMITS,
  sanitizeScalarMap,
  SURVEY_LIMITS,
  validateCalculationInput,
  validateSurveyPointInput,
} from '../src/services/domainValidators';
import { WorkspaceService } from '../src/services/workspaceService';

test('calculateConcreteMix computes deterministic M25 1:1:2 quantities and rejects invalid inputs', () => {
  const evalOk = calculateConcreteMix({
    mode: 'volume',
    directVolumeM3: 10,
    grade: 'M25',
    waterCementRatio: 0.45,
    wastagePct: 0,
  });

  assert.equal(evalOk.ok, true);
  assert.ok(evalOk.result);
  assert.equal(evalOk.result.wetVolumeM3, 10);
  assert.equal(evalOk.result.dryVolumeM3, 15.4);
  assert.equal(evalOk.result.cementVolumeM3, 3.85);
  assert.equal(evalOk.result.cementKg, 5544);
  assert.equal(evalOk.result.cementBagsRounded, 111);
  assert.equal(evalOk.result.sandVolumeM3, 3.85);
  assert.equal(evalOk.result.aggregateVolumeM3, 7.7);
  assert.equal(evalOk.result.waterLiters, 2494.8);
  assert.ok(evalOk.formulaSteps.length >= 6);

  const evalBad = calculateConcreteMix({
    mode: 'dimensions',
    lengthM: 0,
    widthM: 4,
    depthM: 0.5,
    grade: 'M25',
    waterCementRatio: 0.9,
    wastagePct: 5,
  });
  assert.equal(evalBad.ok, false);
  assert.ok(evalBad.errors.length >= 2);
});

test('calculateConcreteMix computes full Imperial dimensions, takeoff units, and derivation trace', () => {
  const evalImp = calculateConcreteMix({
    unitSystem: 'Imperial',
    mode: 'dimensions',
    length: 20,
    width: 10,
    depth: 1.5,
    grade: 'M25',
    waterCementRatio: 0.45,
    wastagePct: 0,
  });

  assert.equal(evalImp.ok, true);
  assert.ok(evalImp.result);
  assert.equal(evalImp.result.unitSystem, 'Imperial');
  assert.equal(evalImp.result.wetVolumeCuFt, 300);
  assert.equal(evalImp.result.wetVolumeCuYd, 11.111);
  assert.equal(evalImp.result.dryVolumeCuFt, 462);
  assert.equal(evalImp.result.dryVolumeCuYd, 17.111);
  assert.equal(evalImp.result.cementVolumeCuFt, 115.5);
  assert.equal(evalImp.result.sandVolumeCuFt, 115.5);
  assert.equal(evalImp.result.aggregateVolumeCuFt, 231);
  assert.ok(evalImp.result.cementLb > 10300 && evalImp.result.cementLb < 10450);
  assert.equal(evalImp.result.cementBags94LbRounded, 111);
  assert.ok(evalImp.result.waterGallons > 550 && evalImp.result.waterGallons < 570);

  // Every derivation step and assumption in Imperial mode must use Imperial units (no SI m³, kg, or L)
  const combinedTrace = [...evalImp.formulaSteps, ...evalImp.assumptions].join('\n');
  assert.match(combinedTrace, /cu ft/);
  assert.match(combinedTrace, /cu yd/);
  assert.match(combinedTrace, /94 lb/);
  assert.match(combinedTrace, /US gal/);
  assert.doesNotMatch(combinedTrace, /m³|\bkg\b|50 kg/);

  // Imperial validation errors cite ft / cu ft
  const evalImpBad = calculateConcreteMix({
    unitSystem: 'Imperial',
    mode: 'dimensions',
    length: 0,
    width: 10,
    depth: 1.5,
    grade: 'M25',
    waterCementRatio: 0.45,
    wastagePct: 5,
  });
  assert.equal(evalImpBad.ok, false);
  assert.match(evalImpBad.errors[0], /0 ft/);

  // Scalar map formatter converts SI records into Imperial cleanly
  const impMap = formatCalculationScalarMap(
    { f_c_MPa: 28, b_mm: 1400, wetVolumeM3: 10, cementKg: 5544, waterLiters: 2494.8 },
    'Imperial'
  );
  assert.match(impMap, /f_c_psi=4061/);
  assert.match(impMap, /b_in=55\.12/);
  assert.match(impMap, /wetVolumeCuFt=353\.15/);
  assert.match(impMap, /cementLb=12222\.4/);
  assert.match(impMap, /waterGallons=659\.1/);
});

test('convertLatLonToUtm & computePlanarDistanceAndBearing compute accurate geodetic UTM & traverse math', () => {
  const utm = convertLatLonToUtm(34.0151, 71.5249);
  assert.equal(utm.zone, 42);
  assert.equal(utm.hemisphere, 'N');
  assert.equal(utm.centralMeridianDeg, 69);
  assert.ok(utm.easting > 732000 && utm.easting < 735000);
  assert.ok(utm.northing > 3765000 && utm.northing < 3768000);
  assert.equal(utm.datum, 'WGS84 / UTM 42N');

  const south = convertLatLonToUtm(-33.8688, 151.2093);
  assert.equal(south.zone, 56);
  assert.equal(south.hemisphere, 'S');
  assert.ok(south.northing > 6000000);

  const geom = computePlanarDistanceAndBearing(
    { easting: 1000, northing: 2000, elevation: 100 },
    { easting: 1000, northing: 2100, elevation: 102 }
  );
  assert.equal(geom.horizontalDistanceM, 100);
  assert.equal(geom.elevationDiffM, 2);
  assert.equal(geom.azimuthDeg, 0);
  assert.equal(geom.gradePct, 2);
});

test('Calculation and SurveyPoint domain validators sanitize scalar maps and enforce bounds', () => {
  const oversizedMap: Record<string, unknown> = {};
  for (let i = 0; i < 40; i += 1) {
    oversizedMap[`k_${i}`] = i;
  }
  const sanitized = sanitizeScalarMap(oversizedMap);
  assert.equal(Object.keys(sanitized).length, CALC_LIMITS.maxMapKeys);

  assert.deepEqual(
    validateCalculationInput({
      projectId: 'proj-khyber-01',
      title: 'Pier Pad Mix',
      code: 'IS 456 / ACI 318 (M25)',
    }),
    []
  );
  assert.ok(
    validateCalculationInput({
      projectId: '',
      title: 'X',
      code: '',
    }).length >= 2
  );

  assert.deepEqual(
    validateSurveyPointInput({
      projectId: 'proj-khyber-01',
      pointNo: 'TP-201',
      easting: 734218.45,
      northing: 3766700.125,
      elevation: 342.15,
    }),
    []
  );
  assert.ok(
    validateSurveyPointInput({
      projectId: 'proj-khyber-01',
      pointNo: 'TP-202',
      easting: SURVEY_LIMITS.maxCoord + 100,
      northing: 3766700.125,
      elevation: 342.15,
    }).length >= 1
  );
});

test('WorkspaceService enforces RBAC and persists BOQ, Calculation, and SurveyPoint records with sync_queue entries', async () => {
  const adapter = new InMemoryStorageAdapter();
  const service = new WorkspaceService(adapter);
  const initial = await service.initialize();

  const engineer = initial.users.find((u) => u.role === 'principal_engineer')!;
  const viewer = initial.users.find((u) => u.role === 'viewer')!;
  const project = initial.projects[0]!;

  await assert.rejects(
    () =>
      service.createBoqItem(viewer, {
        projectId: project.id,
        itemNo: '9.99',
        description: 'Unauthorized BOQ',
        unit: 'm³',
        quantity: 10,
        rate: 1000,
        isNSI: true,
      }),
    /Permission denied/
  );

  await assert.rejects(
    () =>
      service.createCalculation(viewer, {
        projectId: project.id,
        module: 'Civil',
        title: 'Blocked Calc',
        code: 'ACI 318',
        inputs: { wetVolumeM3: 1 },
        results: { cementBags: 11 },
        status: 'Draft',
      }),
    /Permission denied/
  );

  const boq = await service.createBoqItem(engineer, {
    projectId: project.id,
    itemNo: '6.01',
    category: 'Concrete',
    description: 'M25 Pile Cap Concrete',
    unit: 'm³',
    quantity: 50,
    rate: 25000,
    isNSI: true,
    mrsCode: 'NSI-CAP-01',
  });
  assert.equal(boq.amount, 0);
  assert.equal(boq.isRateLocked, true);
  assert.equal(boq.eligibleForCertification, false);
  assert.equal(boq.syncState, 'pending');

  const calc = await service.createCalculation(engineer, {
    projectId: project.id,
    module: 'Civil',
    title: 'Pile Cap Mix Sheet',
    code: 'IS 456 (M25)',
    inputs: { wetVolumeM3: 50 },
    results: { cementBags: 555 },
    status: 'Draft',
  });
  assert.equal(calc.syncState, 'pending');

  const pt = await service.createSurveyPoint(engineer, {
    projectId: project.id,
    pointNo: 'TP-901',
    easting: 733500.5,
    northing: 3766200.25,
    elevation: 340.5,
    datum: 'WGS84 / UTM 42N',
  });
  assert.equal(pt.syncState, 'pending');

  const snap = await service.getSnapshot();
  assert.ok(snap.boqItems.some((b) => b.id === boq.id));
  assert.ok(snap.calculations.some((c) => c.id === calc.id));
  assert.ok(snap.surveyPoints.some((p) => p.id === pt.id));

  const ackCount = await service.markSyncQueueAcknowledged(engineer);
  assert.equal(ackCount, 3);

  const syncedSnap = await service.getSnapshot();
  assert.equal(syncedSnap.boqItems.find((b) => b.id === boq.id)?.syncState, 'synced');
  assert.equal(syncedSnap.calculations.find((c) => c.id === calc.id)?.syncState, 'synced');
  assert.equal(syncedSnap.surveyPoints.find((p) => p.id === pt.id)?.syncState, 'synced');

  await service.deleteBoqItem(engineer, boq.id);
  await service.deleteCalculation(engineer, calc.id);
  await service.deleteSurveyPoint(engineer, pt.id);

  const afterDel = await service.getSnapshot();
  assert.equal(afterDel.boqItems.some((b) => b.id === boq.id), false);
  assert.equal(afterDel.calculations.some((c) => c.id === calc.id), false);
  assert.equal(afterDel.surveyPoints.some((p) => p.id === pt.id), false);
});
