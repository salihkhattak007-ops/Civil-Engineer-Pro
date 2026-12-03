import test from 'node:test';
import assert from 'node:assert/strict';
import { convertLatLonToUtm } from '../src/engineering/calculators';
import {
  buildProjectVectorGeoJson,
  combineVisibleOverlayLayers,
  computeInitialBearingDeg,
  computeMeasurementSummary,
  computeVectorMetrics,
  convertUtmToLatLon,
  createSampleSiteBoundaryGeoJson,
  measurementToGeoJsonFeatureCollection,
  parseSiteVectorGeoJson,
  parseUtmDatum,
  resolveFeatureRenderStyle,
  surveyPointToLatLon,
  type GeoJsonOverlayLayer,
} from '../src/engineering/geospatial';
import type { SurveyPointRecord } from '../src/types/domain';

function makePoint(
  id: string,
  pointNo: string,
  easting: number,
  northing: number,
  datum = 'WGS84 / UTM 42N'
): SurveyPointRecord {
  return {
    id,
    projectId: 'proj-1',
    pointNo,
    easting,
    northing,
    elevation: 342.1,
    code: 'TP',
    description: `Station ${pointNo}`,
    datum,
    createdAt: '2026-11-16T00:00:00.000Z',
    updatedAt: '2026-11-16T00:00:00.000Z',
    version: 1,
    syncState: 'synced',
  };
}

test('convertUtmToLatLon round-trips convertLatLonToUtm across Northern and Southern hemispheres', () => {
  const north = convertLatLonToUtm(34.0151, 71.5249);
  const northBack = convertUtmToLatLon(north.easting, north.northing, north.zone, north.hemisphere);
  assert.ok(Math.abs(northBack.lat - 34.0151) < 1e-4);
  assert.ok(Math.abs(northBack.lng - 71.5249) < 1e-4);

  const south = convertLatLonToUtm(-33.8688, 151.2093);
  assert.equal(south.hemisphere, 'S');
  const southBack = convertUtmToLatLon(south.easting, south.northing, south.zone, south.hemisphere);
  assert.ok(Math.abs(southBack.lat - -33.8688) < 1e-4);
  assert.ok(Math.abs(southBack.lng - 151.2093) < 1e-4);

  assert.throws(() => convertUtmToLatLon(Number.NaN, 3765110, 42, 'N'), /finite numbers/);
  assert.throws(() => convertUtmToLatLon(500000, 3765110, 61, 'N'), /between 1 and 60/);
});

test('parseUtmDatum and surveyPointToLatLon handle standard, EPSG, and fallback datums', () => {
  assert.deepEqual(parseUtmDatum('WGS84 / UTM 42N'), { zone: 42, hemisphere: 'N' });
  assert.deepEqual(parseUtmDatum('UTM 18S'), { zone: 18, hemisphere: 'S' });
  assert.deepEqual(parseUtmDatum('EPSG:32642'), { zone: 42, hemisphere: 'N' });
  assert.deepEqual(parseUtmDatum('EPSG:32718'), { zone: 18, hemisphere: 'S' });
  assert.equal(parseUtmDatum('Local Site Grid'), null);

  const projected = surveyPointToLatLon(
    makePoint('p1', 'BM-101', 734218.45, 3765110.22, 'WGS84 / UTM 42N')
  );
  assert.equal(projected.zone, 42);
  assert.equal(projected.hemisphere, 'N');
  assert.equal(projected.inferredDatum, false);
  assert.ok(projected.lat > 33.9 && projected.lat < 34.1);
  assert.ok(projected.lng > 71.4 && projected.lng < 71.6);

  const inferred = surveyPointToLatLon(makePoint('p2', 'BM-102', 734218.45, 3765110.22, 'Local'));
  assert.equal(inferred.inferredDatum, true);
  assert.equal(inferred.zone, 42);
});

test('parseSiteVectorGeoJson parses GeoJSON FeatureCollection, bare Polygon, lat/lng lists, and rejects invalid inputs', () => {
  const fcRes = parseSiteVectorGeoJson(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Site Parcel A' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [71.534, 34.0],
                [71.536, 34.0],
                [71.536, 34.002],
                [71.534, 34.002],
              ],
            ],
          },
        },
        {
          type: 'Feature',
          properties: { name: 'Access Road' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [71.533, 34.001],
              [71.537, 34.001],
            ],
          },
        },
      ],
    })
  );
  assert.equal(fcRes.ok, true);
  if (fcRes.ok) {
    assert.equal(fcRes.metrics.polygonCount, 1);
    assert.equal(fcRes.metrics.lineCount, 1);
    assert.ok(fcRes.metrics.totalAreaM2 > 35000 && fcRes.metrics.totalAreaM2 < 45000);
    assert.ok(fcRes.metrics.totalPerimeterM > 1000);
    assert.ok(fcRes.metrics.bounds !== null);
    assert.ok(fcRes.metrics.center !== null);
  }

  const listRes = parseSiteVectorGeoJson(
    '34.001, 71.534\n34.001, 71.536\n34.003, 71.536\n34.003, 71.534'
  );
  assert.equal(listRes.ok, true);
  if (listRes.ok) {
    assert.equal(listRes.collection.features[0].geometry.type, 'Polygon');
    assert.ok(listRes.metrics.totalAreaM2 > 30000);
  }

  const emptyRes = parseSiteVectorGeoJson('   ');
  assert.equal(emptyRes.ok, false);

  const badJsonRes = parseSiteVectorGeoJson('{bad json');
  assert.equal(badJsonRes.ok, false);

  const badCoordRes = parseSiteVectorGeoJson(
    JSON.stringify({
      type: 'Point',
      coordinates: [250, 120],
    })
  );
  assert.equal(badCoordRes.ok, false);
});

test('parseSiteVectorGeoJson supports MultiPoint, GeometryCollection, and UTM CRS auto-reprojection', () => {
  const multiRes = parseSiteVectorGeoJson(
    JSON.stringify({
      type: 'GeometryCollection',
      geometries: [
        {
          type: 'MultiPoint',
          coordinates: [
            [71.534, 34.001],
            [71.536, 34.002],
            [71.538, 34.003],
          ],
        },
        {
          type: 'Polygon',
          coordinates: [
            [
              [71.533, 34.0],
              [71.539, 34.0],
              [71.539, 34.004],
              [71.533, 34.004],
            ],
            [
              [71.535, 34.001],
              [71.537, 34.001],
              [71.537, 34.003],
              [71.535, 34.003],
            ],
          ],
        },
      ],
    })
  );
  assert.equal(multiRes.ok, true);
  if (multiRes.ok) {
    assert.equal(multiRes.collection.features.length, 2);
    assert.equal(multiRes.metrics.pointCount, 3);
    assert.equal(multiRes.metrics.polygonCount, 1);
    assert.ok(multiRes.metrics.totalAreaM2 > 150000);
  }

  const utmGeoJson = parseSiteVectorGeoJson(
    JSON.stringify({
      type: 'FeatureCollection',
      crs: { type: 'name', properties: { name: 'EPSG:32642' } },
      features: [
        {
          type: 'Feature',
          properties: { name: 'UTM Survey Borehole' },
          geometry: {
            type: 'Point',
            coordinates: [734218.45, 3765110.22],
          },
        },
      ],
    })
  );
  assert.equal(utmGeoJson.ok, true);
  if (utmGeoJson.ok) {
    const geom = utmGeoJson.collection.features[0].geometry;
    assert.equal(geom.type, 'Point');
    if (geom.type === 'Point') {
      assert.ok(geom.coordinates[0] > 71.4 && geom.coordinates[0] < 71.7);
      assert.ok(geom.coordinates[1] > 33.9 && geom.coordinates[1] < 34.1);
    }
    assert.ok(utmGeoJson.warnings.some((w) => w.includes('Reprojected UTM Zone 42N')));
  }
});

test('combineVisibleOverlayLayers and resolveFeatureRenderStyle manage multi-file GeoJSON overlays', () => {
  const parsedA = parseSiteVectorGeoJson(
    JSON.stringify({
      type: 'Feature',
      properties: { name: 'Parcel 1', stroke: '#10B981', fill: '#059669' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [71.534, 34.0],
            [71.536, 34.0],
            [71.536, 34.002],
            [71.534, 34.002],
          ],
        ],
      },
    })
  );
  const parsedB = parseSiteVectorGeoJson(
    JSON.stringify({
      type: 'Feature',
      properties: { name: 'Drainage Pipe' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [71.533, 34.001],
          [71.537, 34.001],
        ],
      },
    })
  );
  assert.equal(parsedA.ok, true);
  assert.equal(parsedB.ok, true);
  if (!parsedA.ok || !parsedB.ok) return;

  const layers: GeoJsonOverlayLayer[] = [
    {
      id: 'layer-1',
      fileName: 'parcels.geojson',
      visible: true,
      color: '#00B4D8',
      sourceType: 'file',
      importedAt: '2026-11-16T00:00:00.000Z',
      collection: parsedA.collection,
      metrics: parsedA.metrics,
      warnings: [],
    },
    {
      id: 'layer-2',
      fileName: 'utilities.geojson',
      visible: false,
      color: '#F59E0B',
      sourceType: 'file',
      importedAt: '2026-11-16T00:01:00.000Z',
      collection: parsedB.collection,
      metrics: parsedB.metrics,
      warnings: [],
    },
  ];

  const visibleOnly = combineVisibleOverlayLayers(layers);
  assert.equal(visibleOnly.features.length, 1);
  assert.equal(visibleOnly.features[0].properties._cepLayerName, 'parcels.geojson');
  const styleA = resolveFeatureRenderStyle(visibleOnly.features[0], '#00B4D8');
  assert.equal(styleA.strokeColor, '#10B981');
  assert.equal(styleA.fillColor, '#059669');

  layers[1].visible = true;
  const bothVisible = combineVisibleOverlayLayers(layers);
  assert.equal(bothVisible.features.length, 2);
  const styleB = resolveFeatureRenderStyle(bothVisible.features[1], '#F59E0B');
  assert.equal(styleB.strokeColor, '#F59E0B');
});

test('buildProjectVectorGeoJson and createSampleSiteBoundaryGeoJson build valid GeoJSON site boundaries', () => {
  const stations: SurveyPointRecord[] = [
    makePoint('1', 'TP-1', 734200, 3765100),
    makePoint('2', 'TP-2', 734400, 3765100),
    makePoint('3', 'TP-3', 734400, 3765250),
    makePoint('4', 'TP-4', 734200, 3765250),
    makePoint('5', 'TP-5', 734300, 3765175),
  ];

  const fc = buildProjectVectorGeoJson(stations, {
    includePoints: true,
    includeTraverseLine: true,
    includeBoundaryPolygon: true,
    boundaryName: 'Test Interchange Parcel',
  });
  // 1 Polygon + 1 LineString + 5 Points
  assert.equal(fc.features.length, 7);
  const metrics = computeVectorMetrics(fc);
  assert.equal(metrics.polygonCount, 1);
  assert.equal(metrics.lineCount, 1);
  assert.equal(metrics.pointCount, 5);
  // 200m x 150m rectangle = 30,000 m² (allow <1% spherical projection variance)
  assert.ok(Math.abs(metrics.totalAreaM2 - 30000) < 350);

  const sample = createSampleSiteBoundaryGeoJson({ lat: 34.0005, lng: 71.5364 }, 'KPR Flyover');
  const sampleMetrics = computeVectorMetrics(sample);
  assert.equal(sampleMetrics.polygonCount, 1);
  assert.equal(sampleMetrics.lineCount, 1);
  assert.ok(sampleMetrics.totalAreaM2 > 50000);
});

test('computeMeasurementSummary, computeInitialBearingDeg, and measurementToGeoJsonFeatureCollection calculate distance and area accurately', () => {
  // Cardinal bearings
  const northAz = computeInitialBearingDeg({ lat: 34.0, lng: 71.5 }, { lat: 34.01, lng: 71.5 });
  assert.ok(northAz < 0.5 || northAz > 359.5);
  const eastAz = computeInitialBearingDeg({ lat: 34.0, lng: 71.5 }, { lat: 34.0, lng: 71.51 });
  assert.ok(Math.abs(eastAz - 90) < 0.5);

  // Open distance polyline (3 vertices => 2 segments)
  const lineSummary = computeMeasurementSummary(
    [
      { lat: 34.0, lng: 71.53 },
      { lat: 34.001, lng: 71.53 },
      { lat: 34.001, lng: 71.5315 },
    ],
    'distance'
  );
  assert.equal(lineSummary.vertexCount, 3);
  assert.equal(lineSummary.segments.length, 2);
  assert.equal(lineSummary.areaM2, 0);
  assert.equal(lineSummary.isValidShape, true);
  assert.ok(lineSummary.totalDistanceM > 230 && lineSummary.totalDistanceM < 280);
  assert.ok(Math.abs(lineSummary.totalDistanceFt - lineSummary.totalDistanceM * 3.28084) < 0.5);

  // Closed area polygon (~200m x 150m rectangle in UTM 42N -> ~30,000 m²)
  const c1 = convertUtmToLatLon(734200, 3765100, 42, 'N');
  const c2 = convertUtmToLatLon(734400, 3765100, 42, 'N');
  const c3 = convertUtmToLatLon(734400, 3765250, 42, 'N');
  const c4 = convertUtmToLatLon(734200, 3765250, 42, 'N');
  const areaSummary = computeMeasurementSummary([c1, c2, c3, c4], 'area');
  assert.equal(areaSummary.vertexCount, 4);
  assert.equal(areaSummary.segments.length, 4); // includes closing edge P4 -> P1
  assert.equal(areaSummary.isValidShape, true);
  assert.ok(Math.abs(areaSummary.totalDistanceM - 700) < 3);
  assert.ok(Math.abs(areaSummary.areaM2 - 30000) < 300);
  assert.ok(areaSummary.areaHa > 2.9 && areaSummary.areaHa < 3.1);
  assert.ok(areaSummary.areaAcres > 7.2 && areaSummary.areaAcres < 7.6);
  assert.ok(areaSummary.centroid !== null);

  // Save to GeoJSON FeatureCollection
  const areaFc = measurementToGeoJsonFeatureCollection([c1, c2, c3, c4], 'area', 'Excavation Pit A');
  assert.equal(areaFc.features.length, 1);
  assert.equal(areaFc.features[0].geometry.type, 'Polygon');
  assert.equal(areaFc.features[0].properties.name, 'Excavation Pit A');
  assert.ok(Number(areaFc.features[0].properties.areaM2) > 29700);

  // Insufficient vertices throws
  assert.throws(
    () => measurementToGeoJsonFeatureCollection([c1, c2], 'area'),
    /At least 3 vertices/
  );
  assert.throws(
    () => measurementToGeoJsonFeatureCollection([c1], 'distance'),
    /At least 2 vertices/
  );
});
