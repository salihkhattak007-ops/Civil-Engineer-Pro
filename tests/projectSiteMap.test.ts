import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectRecord } from '../src/types/domain';
import {
  buildSiteMapGeoJson,
  buildSiteMapLayout,
  canvasPointToLatLng,
  findHitSitePin,
  formatDistanceKm,
  formatLatLng,
  formatQuadrantBearing,
  geodesicBearingDeg,
  haversineDistanceKm,
  resolveProjectSiteCoordinate,
} from '../src/services/projectSiteMap';

function makeProject(
  overrides: Partial<ProjectRecord> & { id: string; code: string; name: string }
): ProjectRecord {
  return {
    id: overrides.id,
    code: overrides.code,
    name: overrides.name,
    clientName: overrides.clientName ?? 'Highway Authority',
    consultantName: overrides.consultantName ?? 'Civil Consultants',
    contractorName: overrides.contractorName ?? 'Heavy Civil Works',
    location: overrides.location ?? 'Peshawar, KP',
    siteCoordinates: overrides.siteCoordinates,
    contractAmount: overrides.contractAmount ?? 150_000_000,
    budget: overrides.budget ?? 140_000_000,
    currency: overrides.currency ?? 'PKR',
    startDate: overrides.startDate ?? '2026-01-15',
    completionDate: overrides.completionDate ?? '2027-06-30',
    status: overrides.status ?? 'Active',
    progress: overrides.progress ?? 50,
    designCode: overrides.designCode ?? 'ACI 318',
    unitSystem: overrides.unitSystem ?? 'SI',
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00Z',
    updatedAt: overrides.updatedAt ?? '2026-06-01T00:00:00Z',
    version: overrides.version ?? 1,
    syncState: overrides.syncState ?? 'synced',
  };
}

test('resolveProjectSiteCoordinate prioritizes saved GPS coordinates, then embedded lat/lng, then regional gazetteer', () => {
  const gpsPinned = makeProject({
    id: 'p1',
    code: 'GPS-01',
    name: 'Bridge Pier',
    location: 'Islamabad',
    siteCoordinates: { lat: 34.1234, lng: 71.5678, accuracyM: 12, source: 'geolocation' },
  });
  const r1 = resolveProjectSiteCoordinate(gpsPinned);
  assert.equal(r1.lat, 34.1234);
  assert.equal(r1.lng, 71.5678);
  assert.equal(r1.source, 'geolocation');

  const embedded = makeProject({
    id: 'p2',
    code: 'EMB-02',
    name: 'Canal Intake',
    location: 'Site 33.9125, 72.4410',
  });
  const r2 = resolveProjectSiteCoordinate(embedded);
  assert.equal(r2.lat, 33.9125);
  assert.equal(r2.lng, 72.441);
  assert.equal(r2.source, 'manual');

  const gazetteer = makeProject({
    id: 'p3',
    code: 'GAZ-03',
    name: 'Chitral Footbridge',
    location: 'Chitral Valley',
  });
  const r3 = resolveProjectSiteCoordinate(gazetteer);
  assert.ok(r3.lat > 35.5 && r3.lat < 36.2);
  assert.equal(r3.source, 'gazetteer');
});

test('buildSiteMapLayout projects pins within canvas bounds, computes Haversine distances, and supports inverse projection & hit testing', () => {
  const projects: ProjectRecord[] = [
    makeProject({ id: 'p1', code: 'KPR-01', name: 'Peshawar Ring Road', location: 'Peshawar, KP' }),
    makeProject({ id: 'p2', code: 'BLD-02', name: 'Islamabad Complex', location: 'Islamabad, Sector G-11' }),
    makeProject({ id: 'p3', code: 'STR-03', name: 'Chitral Bridge', location: 'Chitral Valley' }),
  ];

  // User standing near Peshawar
  const userLocation = { lat: 34.0151, lng: 71.5249, accuracyM: 25 };

  const layout = buildSiteMapLayout({
    projects,
    userLocation,
    width: 800,
    height: 500,
    zoom: 1,
  });

  assert.equal(layout.pins.length, 3);
  assert.ok(layout.userFix !== null);
  assert.ok(layout.gridLines.length >= 2);
  assert.ok(layout.scaleBarPx >= 36);

  // All pins should fall inside visible canvas bounds
  for (const pin of layout.pins) {
    assert.ok(pin.x >= 40 && pin.x <= 760, `Pin ${pin.code} x=${pin.x} out of bounds`);
    assert.ok(pin.y >= 40 && pin.y <= 460, `Pin ${pin.code} y=${pin.y} out of bounds`);
  }

  // Chitral (north) must have a smaller canvas Y than Islamabad (south)
  const chitral = layout.pins.find((p) => p.code === 'STR-03')!;
  const islamabad = layout.pins.find((p) => p.code === 'BLD-02')!;
  const peshawar = layout.pins.find((p) => p.code === 'KPR-01')!;
  assert.ok(chitral.y < islamabad.y);

  // Distance from Peshawar user to Peshawar site ~0 km; to Islamabad ~140 km
  assert.equal(peshawar.distanceFromUserKm, 0);
  assert.ok(
    islamabad.distanceFromUserKm !== null &&
      islamabad.distanceFromUserKm > 125 &&
      islamabad.distanceFromUserKm < 160
  );

  // Hit-testing directly on a pin returns that exact pin; far away returns null
  const hit = findHitSitePin(layout.pins, islamabad.x + 4, islamabad.y - 3, 24);
  assert.equal(hit?.code, 'BLD-02');
  assert.equal(findHitSitePin(layout.pins, 5, 5, 10), null);

  // Inverse canvas projection round-trips accurately
  const roundTrip = canvasPointToLatLng(layout.bounds, chitral.x, chitral.y);
  assert.ok(Math.abs(roundTrip.lat - chitral.lat) < 0.01);
  assert.ok(Math.abs(roundTrip.lng - chitral.lng) < 0.01);

  assert.equal(formatLatLng(34.0151, 71.5249), '34.0151° N, 71.5249° E');
  assert.equal(formatDistanceKm(0.45), '450 m');
  assert.equal(formatDistanceKm(14.26), '14.3 km');
  assert.ok(haversineDistanceKm(34.0151, 71.5249, 33.6686, 72.999) > 130);
});

test('geodesicBearingDeg, formatQuadrantBearing, and buildSiteMapGeoJson produce survey-accurate bearings and RFC-7946 GeoJSON', () => {
  // Due north from (34, 72) to (35, 72) -> ~0° (N 0.0° E)
  const north = geodesicBearingDeg(34, 72, 35, 72);
  assert.ok(north < 0.5 || north > 359.5);
  assert.equal(formatQuadrantBearing(42.5), 'N 42.5° E');
  assert.equal(formatQuadrantBearing(135), 'S 45.0° E');
  assert.equal(formatQuadrantBearing(215), 'S 35.0° W');
  assert.equal(formatQuadrantBearing(330), 'N 30.0° W');

  const layout = buildSiteMapLayout({
    projects: [
      makeProject({ id: 'p1', code: 'KPR-01', name: 'Ring Road', location: 'Peshawar, KP' }),
    ],
    userLocation: null,
    width: 600,
    height: 400,
  });
  const parsed = JSON.parse(buildSiteMapGeoJson(layout.pins)) as {
    type: string;
    features: Array<{ geometry: { type: string; coordinates: number[] }; properties: { code: string } }>;
  };
  assert.equal(parsed.type, 'FeatureCollection');
  assert.equal(parsed.features.length, 1);
  assert.equal(parsed.features[0].geometry.type, 'Point');
  // GeoJSON uses [lng, lat]
  assert.ok(parsed.features[0].geometry.coordinates[0] > 70);
  assert.equal(parsed.features[0].properties.code, 'KPR-01');
});
