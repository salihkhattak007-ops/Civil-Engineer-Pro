import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import {
  DEFAULT_FLOOR_PLAN_ROOMS,
  generateFloorPlanDxf,
  parseCadExchangeText,
  summarizeFloorPlan,
} from '../src/engineering/cadArchitecture';
import { solveCpmAndEvm } from '../src/engineering/construction';
import {
  analyzeHighwayGeometryAndPavement,
  evaluateGeotechBearingAndSoil,
  evaluateHydraulicsAndStormwater,
} from '../src/engineering/infrastructure';
import { evaluateConcreteCubeSet } from '../src/engineering/qaqc';
import { analyzeSimplySupportedRccBeam } from '../src/engineering/structural';
import {
  evaluateTopoSurfaceAndEarthworks,
  generateLandXmlSurface,
  generateTopoPointsDxf,
  parseTopoCsvText,
  SAMPLE_TOPO_CSV,
} from '../src/engineering/topography';
import {
  validateCadInput,
  validateQaqcInput,
  validateTaskInput,
} from '../src/services/domainValidators';
import { WorkspaceService } from '../src/services/workspaceService';
import type { TaskRecord, UserProfile } from '../src/types/domain';

test('Topographic engine parses XYZ/CSV, computes IDW DTM cut/fill, and emits valid LandXML & DXF', () => {
  const raw = `Point,Easting,Northing,Elevation,Code\n${SAMPLE_TOPO_CSV}\nBAD_LINE\n100,200`;
  const parsed = parseTopoCsvText(raw);
  assert.equal(parsed.points.length, 11);
  assert.equal(parsed.rejectedLines, 2);

  const surface = evaluateTopoSurfaceAndEarthworks({
    points: parsed.points,
    designElevationM: 341.0,
    gridCols: 6,
    gridRows: 6,
  });
  assert.equal(surface.ok, true);
  assert.ok(surface.bounds);
  assert.equal(surface.bounds.areaM2, 2500);
  assert.equal(surface.cells.length, 36);
  assert.ok(surface.cutVolumeM3 > 0);
  assert.ok(surface.fillVolumeM3 > 0);
  assert.equal(surface.contourLevels.length, 4);

  const xml = generateLandXmlSurface('Test Pad', parsed.points);
  assert.ok(xml.includes('<LandXML'));
  assert.ok(xml.includes('<Surface name="Test Pad">'));

  const dxf = generateTopoPointsDxf(parsed.points);
  const dxfSummary = parseCadExchangeText(dxf);
  assert.equal(dxfSummary.format, 'DXF');
  assert.equal(dxfSummary.entityTypes.POINT, 11);
  assert.equal(dxfSummary.entityTypes.TEXT, 11);

  const landSummary = parseCadExchangeText(xml);
  assert.equal(landSummary.format, 'LANDXML');
  assert.equal(landSummary.entityTypes.POINT_P, 11);
});

test('Structural RCC beam solver computes ACI 318 vs Eurocode 2 design, 21-point SFD/BMD, and BBS', () => {
  const aci = analyzeSimplySupportedRccBeam({
    designCode: 'ACI 318',
    spanM: 6.0,
    widthMm: 300,
    depthMm: 550,
    coverMm: 40,
    fcMPa: 28,
    fyMPa: 420,
    deadLoadKnPerM: 18,
    liveLoadKnPerM: 12,
    mainBarDiaMm: 20,
    stirrupDiaMm: 10,
  });
  assert.equal(aci.ok, true);
  assert.equal(aci.status, 'PASS');
  assert.equal(aci.factoredLoadKnPerM, 40.8); // 1.2*18 + 1.6*12
  assert.equal(aci.diagramSamples.length, 21);
  assert.equal(aci.diagramSamples[0].shearKn, aci.maxShearKn);
  assert.equal(aci.diagramSamples[10].momentKnm, aci.maxMomentKnm);
  assert.ok(aci.bbs.length === 3);
  assert.ok(aci.totalSteelKg > 50);

  const ec2 = analyzeSimplySupportedRccBeam({
    designCode: 'Eurocode 2',
    spanM: 6.0,
    widthMm: 300,
    depthMm: 550,
    coverMm: 40,
    fcMPa: 28,
    fyMPa: 420,
    deadLoadKnPerM: 18,
    liveLoadKnPerM: 12,
    mainBarDiaMm: 20,
    stirrupDiaMm: 10,
  });
  assert.equal(ec2.ok, true);
  assert.equal(ec2.factoredLoadKnPerM, 42.3); // 1.35*18 + 1.5*12

  const bad = analyzeSimplySupportedRccBeam({
    designCode: 'ACI 318',
    spanM: 0,
    widthMm: 100,
    depthMm: 150,
    coverMm: 40,
    fcMPa: 10,
    fyMPa: 420,
    deadLoadKnPerM: 10,
    liveLoadKnPerM: 5,
    mainBarDiaMm: 20,
    stirrupDiaMm: 10,
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 4);
});

test('Architecture floor plan summary and ASCII DXF generator round-trip cleanly', () => {
  const summary = summarizeFloorPlan(DEFAULT_FLOOR_PLAN_ROOMS, 3.2, 230);
  assert.equal(summary.totalRooms, 6);
  assert.equal(summary.footprintWidthM, 11.5);
  assert.equal(summary.footprintHeightM, 10.7);
  assert.ok(summary.netFloorAreaM2 > 110);
  assert.equal(summary.totalDoors, 8);
  assert.equal(summary.totalWindows, 6);

  const dxf = generateFloorPlanDxf(DEFAULT_FLOOR_PLAN_ROOMS);
  const parsed = parseCadExchangeText(dxf);
  assert.equal(parsed.format, 'DXF');
  assert.equal(parsed.entityTypes.LINE, 24);
  assert.equal(parsed.entityTypes.TEXT, 6);
  assert.ok(parsed.layerCount >= 3);
});

test('Infrastructure engines evaluate AASHTO curves, USCS & Terzaghi geotech, and Manning hydraulics', () => {
  const road = analyzeHighwayGeometryAndPavement({
    designSpeedKmh: 80,
    radiusM: 250,
    deflectionAngleDeg: 36,
    maxSuperelevationPct: 6,
    laneWidthM: 3.65,
    cbrPct: 8,
    trafficEsalMillions: 12,
  });
  assert.equal(road.ok, true);
  assert.ok(road.tangentLengthM > 80);
  assert.ok(road.curveLengthM > 150);
  assert.ok(road.totalPavementMm >= 350);

  const sharpCurve = analyzeHighwayGeometryAndPavement({
    designSpeedKmh: 110,
    radiusM: 120,
    deflectionAngleDeg: 40,
    maxSuperelevationPct: 6,
    laneWidthM: 3.65,
    cbrPct: 8,
    trafficEsalMillions: 5,
  });
  assert.equal(sharpCurve.ok, true);
  assert.ok(sharpCurve.warnings.some((w) => w.includes('below AASHTO minimum')));

  const geo = evaluateGeotechBearingAndSoil({
    footingShape: 'square',
    widthM: 2.5,
    depthM: 1.5,
    unitWeightKnM3: 18.5,
    cohesionKpa: 18,
    frictionAngleDeg: 28,
    factorOfSafety: 3.0,
    passing200Pct: 62,
    liquidLimitPct: 38,
    plasticLimitPct: 19,
  });
  assert.equal(geo.ok, true);
  assert.equal(geo.uscsSymbol, 'CL');
  assert.equal(geo.plasticityIndex, 19);
  assert.ok(geo.qUltKpa > 500);
  assert.ok(geo.qAllowKpa > 150);

  const water = evaluateHydraulicsAndStormwater({
    channelShape: 'trapezoidal',
    bottomWidthOrDiaM: 1.5,
    flowDepthM: 0.9,
    sideSlopeZ: 1.5,
    slopePct: 0.4,
    manningN: 0.015,
    catchmentAreaHa: 18,
    runoffCoeffC: 0.65,
    rainfallMmHr: 65,
    pumpTotalHeadM: 14,
    pumpEfficiencyPct: 75,
  });
  assert.equal(water.ok, true);
  assert.equal(water.capacityStatus, 'ADEQUATE');
  assert.ok(water.channelCapacityM3s > water.stormRunoffM3s);
  assert.ok(water.pumpPowerKw > 200);
});

test('Construction CPM solver finds critical path, total float, cycles, and EVM metrics', () => {
  const baseTasks: TaskRecord[] = [
    {
      id: 't1',
      projectId: 'proj-1',
      title: 'Substructure Excavation',
      discipline: 'Civil',
      dueDate: '2026-11-10',
      status: 'Completed',
      priority: 'High',
      assignee: 'Engr',
      progress: 100,
      startOffsetDays: 0,
      durationDays: 10,
      predecessorIds: [],
      plannedValue: 100_000,
      actualCost: 95_000,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      version: 1,
      syncState: 'synced',
    },
    {
      id: 't2',
      projectId: 'proj-1',
      title: 'Pier Columns',
      discipline: 'Structural',
      dueDate: '2026-11-30',
      status: 'In Progress',
      priority: 'High',
      assignee: 'Engr',
      progress: 50,
      startOffsetDays: 0,
      durationDays: 20,
      predecessorIds: ['t1'],
      plannedValue: 200_000,
      actualCost: 110_000,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      version: 1,
      syncState: 'synced',
    },
    {
      id: 't3',
      projectId: 'proj-1',
      title: 'Site Signboard & Fencing',
      discipline: 'HSE',
      dueDate: '2026-11-20',
      status: 'In Progress',
      priority: 'Low',
      assignee: 'HSE',
      progress: 50,
      startOffsetDays: 0,
      durationDays: 5,
      predecessorIds: ['t1'],
      plannedValue: 20_000,
      actualCost: 10_000,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      version: 1,
      syncState: 'synced',
    },
  ];

  const cpm = solveCpmAndEvm(baseTasks);
  assert.equal(cpm.hasCycle, false);
  assert.equal(cpm.projectDurationDays, 30);
  assert.deepEqual(cpm.criticalPathIds.sort(), ['t1', 't2']);
  const t3Node = cpm.nodes.find((n) => n.task.id === 't3')!;
  assert.equal(t3Node.totalFloatDays, 15);
  assert.equal(t3Node.isCritical, false);
  assert.equal(cpm.evm.totalPlannedValue, 320_000);
  assert.equal(cpm.evm.earnedValue, 210_000); // 100k*1 + 200k*0.5 + 20k*0.5
  assert.equal(cpm.evm.actualCost, 215_000);
  assert.ok(cpm.evm.cpi < 1);

  const cyclicTasks = [
    { ...baseTasks[0], predecessorIds: ['t2'] },
    { ...baseTasks[1], predecessorIds: ['t1'] },
  ];
  const cyclic = solveCpmAndEvm(cyclicTasks);
  assert.equal(cyclic.hasCycle, true);
});

test('QA/QC concrete 3-cube evaluator applies ACI 318 / BS EN 206 mean & minimum thresholds', () => {
  const pass = evaluateConcreteCubeSet({
    specifiedFcMPa: 28,
    cube1MPa: 30.2,
    cube2MPa: 29.4,
    cube3MPa: 27.6,
  });
  assert.equal(pass.ok, true);
  assert.equal(pass.overallStatus, 'Passed');
  assert.equal(pass.passesMeanCriteria, true);
  assert.equal(pass.passesIndividualCriteria, true);

  // Mean >= 28 (29.0) but one cube falls below fc - 3.5 = 24.5
  const failInd = evaluateConcreteCubeSet({
    specifiedFcMPa: 28,
    cube1MPa: 32.0,
    cube2MPa: 31.0,
    cube3MPa: 24.0,
  });
  assert.equal(failInd.ok, true);
  assert.equal(failInd.passesMeanCriteria, true);
  assert.equal(failInd.passesIndividualCriteria, false);
  assert.equal(failInd.overallStatus, 'Failed');
});

test('Phase 07 domain validators validate QA/QC, CAD, and Task inputs cleanly', () => {
  assert.deepEqual(
    validateQaqcInput({
      projectId: 'proj-01',
      recordNo: 'CUBE-01',
      title: 'Pier P4 Pour Cube Set',
      measuredValue: 31.2,
      targetValue: 28,
    }),
    []
  );
  assert.ok(validateQaqcInput({ projectId: '', recordNo: '', title: 'X' }).length >= 2);

  assert.deepEqual(
    validateCadInput({
      projectId: 'proj-01',
      modelNo: 'ARC-101',
      title: 'Clinic Ground Floor Plan',
      layerCount: 3,
      entityCount: 30,
    }),
    []
  );

  assert.deepEqual(
    validateTaskInput({
      projectId: 'proj-01',
      title: 'Cast Girder G1',
      durationDays: 14,
      startOffsetDays: 10,
    }),
    []
  );
});

test('WorkspaceService persists Tasks, QA/QC, and CAD records and enforces RBAC sign-off rules', async () => {
  const adapter = new InMemoryStorageAdapter();
  const service = new WorkspaceService(adapter);
  const init = await service.initialize();

  const engineer = init.users.find((u) => u.role === 'principal_engineer')!;
  const viewer = init.users.find((u) => u.role === 'viewer')!;
  const surveyor: UserProfile = { ...engineer, id: 'user-surv-1', role: 'land_surveyor' };
  const project = init.projects[0]!;

  await assert.rejects(
    () =>
      service.createTask(viewer, {
        projectId: project.id,
        title: 'Blocked Task',
      }),
    /Permission denied/
  );

  await assert.rejects(
    () =>
      service.createQaqcRecord(surveyor, {
        projectId: project.id,
        recordNo: 'NCR-99',
        recordType: 'NCR',
        title: 'Unauthorized Close',
        status: 'Closed',
      }),
    /cannot close QA\/QC records/
  );

  const task = await service.createTask(engineer, {
    projectId: project.id,
    title: 'Deck Slab Waterproofing',
    discipline: 'Construction Management',
    durationDays: 8,
    startOffsetDays: 20,
    plannedValue: 350_000,
    actualCost: 0,
  });
  const updatedTask = await service.updateTask(engineer, task.id, { progress: 100, status: 'Completed' });
  assert.equal(updatedTask.progress, 100);

  const qaqc = await service.createQaqcRecord(engineer, {
    projectId: project.id,
    recordNo: 'IR-701',
    recordType: 'IR',
    title: 'Deck Rebar Pre-Pour Inspection',
    measuredValue: 31.2,
    targetValue: 28,
    unit: 'MPa',
    status: 'Passed',
  });
  const closedQaqc = await service.updateQaqcRecord(engineer, qaqc.id, { status: 'Closed' });
  assert.equal(closedQaqc.status, 'Closed');

  const cad = await service.createCadRecord(engineer, {
    projectId: project.id,
    modelNo: 'DXF-701',
    kind: 'DXF_EXCHANGE',
    title: 'Flyover Pier Framing DXF',
    layerCount: 5,
    entityCount: 142,
    metrics: { lines: 120, texts: 22 },
    status: 'Coordinated',
  });

  const snap = await service.getSnapshot();
  assert.ok(snap.tasks.some((t) => t.id === task.id));
  assert.ok(snap.qaqcRecords.some((q) => q.id === qaqc.id && q.status === 'Closed'));
  assert.ok(snap.cadRecords.some((c) => c.id === cad.id));

  await service.deleteTask(engineer, task.id);
  await service.deleteQaqcRecord(engineer, qaqc.id);
  await service.deleteCadRecord(engineer, cad.id);

  const afterDel = await service.getSnapshot();
  assert.equal(afterDel.tasks.some((t) => t.id === task.id), false);
  assert.equal(afterDel.qaqcRecords.some((q) => q.id === qaqc.id), false);
  assert.equal(afterDel.cadRecords.some((c) => c.id === cad.id), false);
});
