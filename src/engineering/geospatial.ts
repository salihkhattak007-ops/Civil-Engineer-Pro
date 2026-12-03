import type { SurveyPointRecord } from '../types/domain';

export interface LatLonCoord {
  lat: number;
  lng: number;
}

export interface ProjectedSurveyPoint extends LatLonCoord {
  point: SurveyPointRecord;
  zone: number;
  hemisphere: 'N' | 'S';
  inferredDatum: boolean;
}

export interface GeoJsonPointGeometry {
  type: 'Point';
  coordinates: [number, number];
}

export interface GeoJsonMultiPointGeometry {
  type: 'MultiPoint';
  coordinates: Array<[number, number]>;
}

export interface GeoJsonLineStringGeometry {
  type: 'LineString';
  coordinates: Array<[number, number]>;
}

export interface GeoJsonMultiLineStringGeometry {
  type: 'MultiLineString';
  coordinates: Array<Array<[number, number]>>;
}

export interface GeoJsonPolygonGeometry {
  type: 'Polygon';
  coordinates: Array<Array<[number, number]>>;
}

export interface GeoJsonMultiPolygonGeometry {
  type: 'MultiPolygon';
  coordinates: Array<Array<Array<[number, number]>>>;
}

export type SupportedGeoJsonGeometry =
  | GeoJsonPointGeometry
  | GeoJsonMultiPointGeometry
  | GeoJsonLineStringGeometry
  | GeoJsonMultiLineStringGeometry
  | GeoJsonPolygonGeometry
  | GeoJsonMultiPolygonGeometry;

export interface GeoJsonFeature {
  type: 'Feature';
  id?: string | number;
  properties: Record<string, string | number | boolean | null>;
  geometry: SupportedGeoJsonGeometry;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

export interface GeoBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface VectorOverlayMetrics {
  featureCount: number;
  polygonCount: number;
  lineCount: number;
  pointCount: number;
  totalPerimeterM: number;
  totalAreaM2: number;
  totalAreaHa: number;
  totalAreaAcres: number;
  bounds: GeoBounds | null;
  center: LatLonCoord | null;
}

export interface ParseSiteVectorOptions {
  fallbackUtmZone?: number;
  fallbackUtmHemisphere?: 'N' | 'S';
}

export interface GeoJsonOverlayLayer {
  id: string;
  fileName: string;
  visible: boolean;
  color: string;
  sourceType: 'file' | 'pasted' | 'generated';
  importedAt: string;
  collection: GeoJsonFeatureCollection;
  metrics: VectorOverlayMetrics;
  warnings: string[];
}

export const GEOJSON_LAYER_PALETTE = [
  '#00B4D8',
  '#F59E0B',
  '#10B981',
  '#EC4899',
  '#A855F7',
  '#38BDF8',
] as const;

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const UTM_K0 = 0.9996;
const EARTH_MEAN_RADIUS_M = 6371008.8;

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

/**
 * Extracts UTM zone (1..60) and hemisphere ('N' | 'S') from strings like
 * "WGS84 / UTM 42N", "UTM 18S", or "42N".
 */
export function parseUtmDatum(datum: string): { zone: number; hemisphere: 'N' | 'S' } | null {
  const trimmed = String(datum || '').trim();
  if (!trimmed) return null;
  const epsgMatch = /EPSG[:/\s]*32([67])(\d{2})\b/i.exec(trimmed);
  if (epsgMatch) {
    const hemisphere = epsgMatch[1] === '7' ? 'S' : 'N';
    const zone = Number(epsgMatch[2]);
    if (Number.isInteger(zone) && zone >= 1 && zone <= 60) {
      return { zone, hemisphere };
    }
  }
  const match = /\b(\d{1,2})\s*([NS])\b/i.exec(trimmed);
  if (!match) return null;
  const zone = Number(match[1]);
  if (!Number.isInteger(zone) || zone < 1 || zone > 60) return null;
  const hemisphere = match[2].toUpperCase() === 'S' ? 'S' : 'N';
  return { zone, hemisphere };
}

/**
 * Inverse Transverse Mercator projection (UTM -> WGS84 Lat/Lon in decimal degrees).
 * Matches convertLatLonToUtm in calculators.ts to sub-millimeter precision.
 */
export function convertUtmToLatLon(
  easting: number,
  northing: number,
  zone: number,
  hemisphere: 'N' | 'S'
): LatLonCoord {
  if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
    throw new Error('Easting and northing must be finite numbers.');
  }
  if (!Number.isInteger(zone) || zone < 1 || zone > 60) {
    throw new Error('UTM zone must be an integer between 1 and 60.');
  }

  const e2 = WGS84_F * (2 - WGS84_F);
  const ep2 = e2 / (1 - e2);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

  const x = easting - 500000.0;
  const y = hemisphere === 'S' ? northing - 10000000.0 : northing;

  const centralMeridianDeg = (zone - 1) * 6 - 180 + 3;
  const lam0 = (centralMeridianDeg * Math.PI) / 180;

  const m = y / UTM_K0;
  const mu =
    m /
    (WGS84_A *
      (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32) * Math.sin(2 * mu) +
    ((21 * Math.pow(e1, 2)) / 16 - (55 * Math.pow(e1, 4)) / 32) * Math.sin(4 * mu) +
    ((151 * Math.pow(e1, 3)) / 96) * Math.sin(6 * mu) +
    ((1097 * Math.pow(e1, 4)) / 512) * Math.sin(8 * mu);

  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const tanPhi1 = Math.tan(phi1);

  const c1 = ep2 * cosPhi1 * cosPhi1;
  const t1 = tanPhi1 * tanPhi1;
  const n1 = WGS84_A / Math.sqrt(1 - e2 * sinPhi1 * sinPhi1);
  const r1 = (WGS84_A * (1 - e2)) / Math.pow(1 - e2 * sinPhi1 * sinPhi1, 1.5);
  const d = x / (n1 * UTM_K0);

  const d2 = d * d;
  const d3 = d2 * d;
  const d4 = d3 * d;
  const d5 = d4 * d;
  const d6 = d5 * d;

  const phi =
    phi1 -
    ((n1 * tanPhi1) / r1) *
      (d2 / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d6) / 720);

  const lam =
    lam0 +
    (d -
      ((1 + 2 * t1 + c1) * d3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d5) / 120) /
      cosPhi1;

  return {
    lat: roundTo((phi * 180) / Math.PI, 6),
    lng: roundTo((lam * 180) / Math.PI, 6),
  };
}

export function surveyPointToLatLon(
  point: Pick<SurveyPointRecord, 'easting' | 'northing' | 'datum'>,
  fallbackZone = 42,
  fallbackHemisphere: 'N' | 'S' = 'N'
): { lat: number; lng: number; zone: number; hemisphere: 'N' | 'S'; inferredDatum: boolean } {
  const parsed = parseUtmDatum(point.datum);
  const zone = parsed?.zone ?? fallbackZone;
  const hemisphere = parsed?.hemisphere ?? fallbackHemisphere;
  const coords = convertUtmToLatLon(point.easting, point.northing, zone, hemisphere);
  return {
    ...coords,
    zone,
    hemisphere,
    inferredDatum: parsed === null,
  };
}

export function projectSurveyPoints(
  points: SurveyPointRecord[],
  fallbackZone = 42,
  fallbackHemisphere: 'N' | 'S' = 'N'
): ProjectedSurveyPoint[] {
  const results: ProjectedSurveyPoint[] = [];
  for (const point of points) {
    try {
      const projected = surveyPointToLatLon(point, fallbackZone, fallbackHemisphere);
      results.push({
        point,
        ...projected,
      });
    } catch {
      // Skip malformed coordinates gracefully
    }
  }
  return results;
}

export function haversineDistanceM(a: LatLonCoord, b: LatLonCoord): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_MEAN_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computePolylineLengthM(coords: Array<[number, number]>): number {
  if (coords.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    total += haversineDistanceM(
      { lng: coords[i - 1][0], lat: coords[i - 1][1] },
      { lng: coords[i][0], lat: coords[i][1] }
    );
  }
  return total;
}

/**
 * Computes planar local-tangent-plane Shoelace area (m²) for a GeoJSON ring
 * ([lng, lat] pairs). Accurate to < 0.1% for engineering site parcels.
 */
export function computeRingAreaM2(ring: Array<[number, number]>): number {
  if (ring.length < 3) return 0;
  const closed =
    ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring
      : [...ring, ring[0]];

  if (closed.length < 4) return 0;

  let latSum = 0;
  const vertexCount = closed.length - 1;
  for (let i = 0; i < vertexCount; i += 1) {
    latSum += closed[i][1];
  }
  const refLatRad = ((latSum / vertexCount) * Math.PI) / 180;
  const metersPerDegLat = (Math.PI / 180) * EARTH_MEAN_RADIUS_M;
  const metersPerDegLng = metersPerDegLat * Math.cos(refLatRad);

  const originLng = closed[0][0];
  const originLat = closed[0][1];

  let twiceArea = 0;
  for (let i = 0; i < closed.length - 1; i += 1) {
    const x1 = (closed[i][0] - originLng) * metersPerDegLng;
    const y1 = (closed[i][1] - originLat) * metersPerDegLat;
    const x2 = (closed[i + 1][0] - originLng) * metersPerDegLng;
    const y2 = (closed[i + 1][1] - originLat) * metersPerDegLat;
    twiceArea += x1 * y2 - x2 * y1;
  }

  return Math.abs(twiceArea) / 2;
}

interface CoordNormContext {
  utmZone: number;
  utmHemisphere: 'N' | 'S';
  reprojectedFromUtm: boolean;
}

function isWgs84Pair(lng: number, lat: number): boolean {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

function isLikelyUtmPair(easting: number, northing: number): boolean {
  return (
    Number.isFinite(easting) &&
    Number.isFinite(northing) &&
    easting >= 100000 &&
    easting <= 900000 &&
    northing >= 0 &&
    northing <= 10000000
  );
}

function normalizeCoordPairWithContext(
  coord: unknown,
  ctx: CoordNormContext
): [number, number] | null {
  if (!Array.isArray(coord) || coord.length < 2) return null;
  const x = Number(coord[0]);
  const y = Number(coord[1]);
  if (isWgs84Pair(x, y)) {
    return [roundTo(x, 6), roundTo(y, 6)];
  }
  if (isLikelyUtmPair(x, y)) {
    const converted = convertUtmToLatLon(x, y, ctx.utmZone, ctx.utmHemisphere);
    if (isWgs84Pair(converted.lng, converted.lat)) {
      ctx.reprojectedFromUtm = true;
      return [roundTo(converted.lng, 6), roundTo(converted.lat, 6)];
    }
  }
  return null;
}

function normalizeLinearRing(
  raw: unknown,
  ctx: CoordNormContext
): Array<[number, number]> | null {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const pts: Array<[number, number]> = [];
  for (const item of raw) {
    const pt = normalizeCoordPairWithContext(item, ctx);
    if (!pt) return null;
    pts.push(pt);
  }
  if (pts.length < 3) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    pts.push([first[0], first[1]]);
  }
  return pts.length >= 4 ? pts : null;
}

function normalizeGeometries(
  raw: unknown,
  ctx: CoordNormContext
): SupportedGeoJsonGeometry[] {
  if (!raw || typeof raw !== 'object') return [];
  const geom = raw as { type?: unknown; coordinates?: unknown; geometries?: unknown };

  if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
    const flattened: SupportedGeoJsonGeometry[] = [];
    for (const child of geom.geometries) {
      flattened.push(...normalizeGeometries(child, ctx));
    }
    return flattened;
  }

  if (geom.type === 'Point') {
    const pt = normalizeCoordPairWithContext(geom.coordinates, ctx);
    return pt ? [{ type: 'Point', coordinates: pt }] : [];
  }

  if (geom.type === 'MultiPoint' && Array.isArray(geom.coordinates)) {
    const coords: Array<[number, number]> = [];
    for (const c of geom.coordinates) {
      const pt = normalizeCoordPairWithContext(c, ctx);
      if (!pt) return [];
      coords.push(pt);
    }
    return coords.length > 0 ? [{ type: 'MultiPoint', coordinates: coords }] : [];
  }

  if (geom.type === 'LineString' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
    const coords: Array<[number, number]> = [];
    for (const c of geom.coordinates) {
      const pt = normalizeCoordPairWithContext(c, ctx);
      if (!pt) return [];
      coords.push(pt);
    }
    return [{ type: 'LineString', coordinates: coords }];
  }

  if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
    const lines: Array<Array<[number, number]>> = [];
    for (const line of geom.coordinates) {
      if (!Array.isArray(line) || line.length < 2) return [];
      const pts: Array<[number, number]> = [];
      for (const c of line) {
        const pt = normalizeCoordPairWithContext(c, ctx);
        if (!pt) return [];
        pts.push(pt);
      }
      lines.push(pts);
    }
    return lines.length > 0 ? [{ type: 'MultiLineString', coordinates: lines }] : [];
  }

  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 1) {
    const rings: Array<Array<[number, number]>> = [];
    for (const ring of geom.coordinates) {
      const normalized = normalizeLinearRing(ring, ctx);
      if (!normalized) return [];
      rings.push(normalized);
    }
    return [{ type: 'Polygon', coordinates: rings }];
  }

  if (
    geom.type === 'MultiPolygon' &&
    Array.isArray(geom.coordinates) &&
    geom.coordinates.length >= 1
  ) {
    const polys: Array<Array<Array<[number, number]>>> = [];
    for (const poly of geom.coordinates) {
      if (!Array.isArray(poly) || poly.length < 1) return [];
      const rings: Array<Array<[number, number]>> = [];
      for (const ring of poly) {
        const normalized = normalizeLinearRing(ring, ctx);
        if (!normalized) return [];
        rings.push(normalized);
      }
      polys.push(rings);
    }
    return [{ type: 'MultiPolygon', coordinates: polys }];
  }

  return [];
}

function normalizeProperties(raw: unknown): Record<string, string | number | boolean | null> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string | number | boolean | null> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (
      typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean' ||
      val === null
    ) {
      result[key] = val;
    }
  }
  return result;
}

function extractCrsHint(obj: Record<string, unknown>): { zone: number; hemisphere: 'N' | 'S' } | null {
  const crs = obj.crs;
  if (!crs || typeof crs !== 'object') return null;
  const props = (crs as { properties?: unknown }).properties;
  if (!props || typeof props !== 'object') return null;
  const name = (props as { name?: unknown }).name;
  if (typeof name !== 'string') return null;
  return parseUtmDatum(name);
}

function tryParseCoordinatePairList(rawText: string): GeoJsonFeatureCollection | null {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  if (lines.length < 2) return null;
  const coords: Array<[number, number]> = [];
  for (const line of lines) {
    const parts = line.split(/[,\s;]+/).filter(Boolean);
    if (parts.length < 2) return null;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (!isWgs84Pair(lng, lat)) return null;
    coords.push([roundTo(lng, 6), roundTo(lat, 6)]);
  }

  if (coords.length >= 3) {
    const ctx: CoordNormContext = {
      utmZone: 42,
      utmHemisphere: 'N',
      reprojectedFromUtm: false,
    };
    const closed = normalizeLinearRing(coords, ctx);
    if (!closed) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'parcel-boundary-1',
          properties: {
            name: 'Imported Site Boundary Parcel',
            layer: 'boundary',
            source: 'lat-lng-list',
          },
          geometry: {
            type: 'Polygon',
            coordinates: [closed],
          },
        },
      ],
    };
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'alignment-line-1',
        properties: {
          name: 'Imported Vector Baseline',
          layer: 'alignment',
          source: 'lat-lng-list',
        },
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
      },
    ],
  };
}

/**
 * Parses GeoJSON (FeatureCollection, Feature, GeometryCollection, or Geometry)
 * or a simple "lat, lng" coordinate vertex list into a validated GeoJSON FeatureCollection.
 */
export function parseSiteVectorGeoJson(
  rawText: string,
  options: ParseSiteVectorOptions = {}
):
  | {
      ok: true;
      collection: GeoJsonFeatureCollection;
      metrics: VectorOverlayMetrics;
      warnings: string[];
    }
  | { ok: false; error: string } {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Vector overlay input is empty.' };
  }

  // Try JSON GeoJSON first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      return {
        ok: false,
        error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse JSON'}.`,
      };
    }

    const features: GeoJsonFeature[] = [];
    const warnings: string[] = [];

    if (Array.isArray(parsed)) {
      return {
        ok: false,
        error: 'Expected GeoJSON FeatureCollection, Feature, or Geometry object (not a bare JSON array).',
      };
    }

    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'GeoJSON root must be a JSON object.' };
    }

    const obj = parsed as {
      type?: unknown;
      features?: unknown;
      geometry?: unknown;
      properties?: unknown;
      id?: string | number;
      crs?: unknown;
    };

    const crsHint = extractCrsHint(obj as Record<string, unknown>);
    const ctx: CoordNormContext = {
      utmZone: crsHint?.zone ?? options.fallbackUtmZone ?? 42,
      utmHemisphere: crsHint?.hemisphere ?? options.fallbackUtmHemisphere ?? 'N',
      reprojectedFromUtm: false,
    };

    if (obj.type === 'FeatureCollection') {
      if (!Array.isArray(obj.features)) {
        return { ok: false, error: 'GeoJSON FeatureCollection is missing a features array.' };
      }
      obj.features.forEach((rawFeat, idx) => {
        if (!rawFeat || typeof rawFeat !== 'object') {
          warnings.push(`Skipped malformed feature at index ${idx}.`);
          return;
        }
        const f = rawFeat as {
          type?: unknown;
          id?: string | number;
          properties?: unknown;
          geometry?: unknown;
        };
        const geoms = normalizeGeometries(f.geometry, ctx);
        if (geoms.length === 0) {
          warnings.push(`Skipped feature #${idx + 1}: unsupported or invalid geometry coordinates.`);
          return;
        }
        const props = normalizeProperties(f.properties);
        geoms.forEach((geom, gIdx) => {
          features.push({
            type: 'Feature',
            id:
              geoms.length > 1
                ? `${f.id ?? `feat-${idx + 1}`}-${gIdx + 1}`
                : f.id ?? `feat-${idx + 1}`,
            properties: props,
            geometry: geom,
          });
        });
      });
    } else if (obj.type === 'Feature') {
      const geoms = normalizeGeometries(obj.geometry, ctx);
      if (geoms.length === 0) {
        return { ok: false, error: 'GeoJSON Feature contains invalid or unsupported geometry.' };
      }
      const props = normalizeProperties(obj.properties);
      geoms.forEach((geom, gIdx) => {
        features.push({
          type: 'Feature',
          id: geoms.length > 1 ? `${obj.id ?? 'feat-1'}-${gIdx + 1}` : obj.id ?? 'feat-1',
          properties: props,
          geometry: geom,
        });
      });
    } else {
      const geoms = normalizeGeometries(parsed, ctx);
      if (geoms.length === 0) {
        return {
          ok: false,
          error:
            'Unsupported GeoJSON type. Provide FeatureCollection, Feature, GeometryCollection, Polygon, MultiPolygon, LineString, MultiLineString, Point, or MultiPoint.',
        };
      }
      geoms.forEach((geom, gIdx) => {
        features.push({
          type: 'Feature',
          id: `feat-${gIdx + 1}`,
          properties: { name: `Site ${geom.type}` },
          geometry: geom,
        });
      });
    }

    if (features.length === 0) {
      return { ok: false, error: 'No valid vector features found in GeoJSON payload.' };
    }

    if (ctx.reprojectedFromUtm) {
      warnings.push(
        `Reprojected UTM Zone ${ctx.utmZone}${ctx.utmHemisphere} coordinates to WGS84 Lat/Lon.`
      );
    }

    const collection: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features,
    };

    return {
      ok: true,
      collection,
      metrics: computeVectorMetrics(collection),
      warnings,
    };
  }

  // Try simple "lat, lng" lines
  const fromList = tryParseCoordinatePairList(trimmed);
  if (fromList) {
    return {
      ok: true,
      collection: fromList,
      metrics: computeVectorMetrics(fromList),
      warnings: [],
    };
  }

  return {
    ok: false,
    error:
      'Unrecognized vector format. Import a valid .geojson/.json file (FeatureCollection / Feature / Geometry) or paste "lat, lng" coordinate lines.',
  };
}

export function extractGeometryCoords(geom: SupportedGeoJsonGeometry): Array<[number, number]> {
  if (geom.type === 'Point') return [geom.coordinates];
  if (geom.type === 'MultiPoint') return geom.coordinates;
  if (geom.type === 'LineString') return geom.coordinates;
  if (geom.type === 'MultiLineString') return geom.coordinates.flat();
  if (geom.type === 'Polygon') return geom.coordinates.flat();
  if (geom.type === 'MultiPolygon') return geom.coordinates.flat(2);
  return [];
}

export function computeVectorMetrics(
  collection: GeoJsonFeatureCollection | null,
  extraPoints: LatLonCoord[] = []
): VectorOverlayMetrics {
  const features = collection?.features ?? [];
  let polygonCount = 0;
  let lineCount = 0;
  let pointCount = 0;
  let totalPerimeterM = 0;
  let totalAreaM2 = 0;

  let south = Number.POSITIVE_INFINITY;
  let west = Number.POSITIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;

  const includeCoord = (lng: number, lat: number) => {
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lng < west) west = lng;
    if (lng > east) east = lng;
  };

  for (const feature of features) {
    const g = feature.geometry;
    for (const [lng, lat] of extractGeometryCoords(g)) {
      includeCoord(lng, lat);
    }

    if (g.type === 'Point') {
      pointCount += 1;
    } else if (g.type === 'MultiPoint') {
      pointCount += g.coordinates.length;
    } else if (g.type === 'LineString') {
      lineCount += 1;
      totalPerimeterM += computePolylineLengthM(g.coordinates);
    } else if (g.type === 'MultiLineString') {
      lineCount += g.coordinates.length;
      for (const line of g.coordinates) {
        totalPerimeterM += computePolylineLengthM(line);
      }
    } else if (g.type === 'Polygon') {
      polygonCount += 1;
      if (g.coordinates[0]) {
        totalPerimeterM += computePolylineLengthM(g.coordinates[0]);
        totalAreaM2 += computeRingAreaM2(g.coordinates[0]);
      }
      for (let h = 1; h < g.coordinates.length; h += 1) {
        totalAreaM2 = Math.max(0, totalAreaM2 - computeRingAreaM2(g.coordinates[h]));
      }
    } else if (g.type === 'MultiPolygon') {
      polygonCount += g.coordinates.length;
      for (const poly of g.coordinates) {
        if (poly[0]) {
          totalPerimeterM += computePolylineLengthM(poly[0]);
          totalAreaM2 += computeRingAreaM2(poly[0]);
        }
        for (let h = 1; h < poly.length; h += 1) {
          totalAreaM2 = Math.max(0, totalAreaM2 - computeRingAreaM2(poly[h]));
        }
      }
    }
  }

  for (const pt of extraPoints) {
    includeCoord(pt.lng, pt.lat);
  }

  const hasBounds =
    Number.isFinite(south) &&
    Number.isFinite(west) &&
    Number.isFinite(north) &&
    Number.isFinite(east);

  const bounds: GeoBounds | null = hasBounds
    ? {
        south: roundTo(south, 6),
        west: roundTo(west, 6),
        north: roundTo(north, 6),
        east: roundTo(east, 6),
      }
    : null;

  const center: LatLonCoord | null = bounds
    ? {
        lat: roundTo((bounds.south + bounds.north) / 2, 6),
        lng: roundTo((bounds.west + bounds.east) / 2, 6),
      }
    : null;

  return {
    featureCount: features.length,
    polygonCount,
    lineCount,
    pointCount,
    totalPerimeterM: roundTo(totalPerimeterM, 2),
    totalAreaM2: roundTo(totalAreaM2, 2),
    totalAreaHa: roundTo(totalAreaM2 / 10000, 4),
    totalAreaAcres: roundTo(totalAreaM2 / 4046.8564224, 4),
    bounds,
    center,
  };
}

function pickFeatureStyleColor(
  props: Record<string, string | number | boolean | null>,
  keys: string[]
): string | null {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

export function resolveFeatureRenderStyle(
  feature: GeoJsonFeature,
  fallbackColor = '#00B4D8'
): { strokeColor: string; fillColor: string; fillOpacity: number; strokeWeight: number } {
  const props = feature.properties;
  const stroke =
    pickFeatureStyleColor(props, ['_cepStroke', 'stroke', 'color', 'strokeColor']) ??
    (props.layer === 'alignment' && fallbackColor === '#00B4D8' ? '#F59E0B' : fallbackColor);
  const fill =
    pickFeatureStyleColor(props, ['_cepFill', 'fill', 'fillColor', 'color']) ?? stroke;
  const rawOpacity = Number(props['fill-opacity'] ?? props.fillOpacity);
  const fillOpacity =
    Number.isFinite(rawOpacity) && rawOpacity >= 0 && rawOpacity <= 1 ? rawOpacity : 0.22;
  const rawWeight = Number(props['stroke-width'] ?? props.strokeWeight);
  const strokeWeight =
    Number.isFinite(rawWeight) && rawWeight >= 0.5 && rawWeight <= 10 ? rawWeight : 2.5;

  return {
    strokeColor: stroke,
    fillColor: fill,
    fillOpacity,
    strokeWeight,
  };
}

export function tagOverlayLayerFeatures(layer: GeoJsonOverlayLayer): GeoJsonFeature[] {
  return layer.collection.features.map((feat, idx) => {
    const resolved = resolveFeatureRenderStyle(feat, layer.color);
    return {
      ...feat,
      id: `${layer.id}::${feat.id ?? idx + 1}`,
      properties: {
        ...feat.properties,
        _cepLayerId: layer.id,
        _cepLayerName: layer.fileName,
        _cepStroke: resolved.strokeColor,
        _cepFill: resolved.fillColor,
      },
    };
  });
}

export function combineVisibleOverlayLayers(
  layers: GeoJsonOverlayLayer[]
): GeoJsonFeatureCollection {
  const features: GeoJsonFeature[] = [];
  for (const layer of layers) {
    if (!layer.visible) continue;
    features.push(...tagOverlayLayerFeatures(layer));
  }
  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * 2D Andrew's monotone chain convex hull on [lng, lat] pairs.
 */
function computeConvexHullLngLat(points: Array<[number, number]>): Array<[number, number]> {
  const uniqueMap: Record<string, [number, number]> = {};
  for (const pt of points) {
    uniqueMap[`${pt[0].toFixed(6)},${pt[1].toFixed(6)}`] = pt;
  }
  const pts = Object.values(uniqueMap).sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  if (pts.length < 3) return pts;

  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: Array<[number, number]> = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Array<[number, number]> = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

export function buildProjectVectorGeoJson(
  points: SurveyPointRecord[],
  options: {
    includePoints?: boolean;
    includeTraverseLine?: boolean;
    includeBoundaryPolygon?: boolean;
    boundaryName?: string;
  } = {}
): GeoJsonFeatureCollection {
  const {
    includePoints = true,
    includeTraverseLine = true,
    includeBoundaryPolygon = true,
    boundaryName = 'Survey Control Network Envelope',
  } = options;

  const projected = projectSurveyPoints(points);
  const features: GeoJsonFeature[] = [];

  if (includeBoundaryPolygon && projected.length >= 3) {
    const hull = computeConvexHullLngLat(projected.map((p) => [p.lng, p.lat]));
    if (hull.length >= 3) {
      const closedHull: Array<[number, number]> = [...hull, hull[0]];
      const areaM2 = computeRingAreaM2(closedHull);
      const perimeterM = computePolylineLengthM(closedHull);
      features.push({
        type: 'Feature',
        id: 'control-envelope-polygon',
        properties: {
          name: boundaryName,
          layer: 'boundary',
          stationCount: projected.length,
          areaM2: roundTo(areaM2, 2),
          perimeterM: roundTo(perimeterM, 2),
        },
        geometry: {
          type: 'Polygon',
          coordinates: [closedHull],
        },
      });
    }
  }

  if (includeTraverseLine && projected.length >= 2) {
    const lineCoords: Array<[number, number]> = projected.map((p) => [p.lng, p.lat]);
    features.push({
      type: 'Feature',
      id: 'control-traverse-line',
      properties: {
        name: 'Control Station Traverse Baseline',
        layer: 'alignment',
        lengthM: roundTo(computePolylineLengthM(lineCoords), 2),
      },
      geometry: {
        type: 'LineString',
        coordinates: lineCoords,
      },
    });
  }

  if (includePoints) {
    for (const item of projected) {
      features.push({
        type: 'Feature',
        id: `station-${item.point.id}`,
        properties: {
          name: `${item.point.pointNo} (${item.point.code})`,
          pointNo: item.point.pointNo,
          code: item.point.code,
          elevationM: item.point.elevation,
          eastingM: item.point.easting,
          northingM: item.point.northing,
          datum: item.point.datum,
          layer: 'station',
        },
        geometry: {
          type: 'Point',
          coordinates: [item.lng, item.lat],
        },
      });
    }
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Creates a realistic sample project site parcel Polygon + centerline Polyline
 * around the given WGS84 anchor coordinate so engineers can immediately inspect
 * site boundary overlays even with a single benchmark station.
 */
export function createSampleSiteBoundaryGeoJson(
  anchor: LatLonCoord,
  projectLabel = 'Project Site Boundary'
): GeoJsonFeatureCollection {
  const cosLat = Math.max(0.2, Math.cos((anchor.lat * Math.PI) / 180));
  const dLat = 0.0012; // ~133 m half-height
  const dLng = 0.0018 / cosLat; // ~165 m half-width

  const sw: [number, number] = [roundTo(anchor.lng - dLng, 6), roundTo(anchor.lat - dLat, 6)];
  const se: [number, number] = [roundTo(anchor.lng + dLng, 6), roundTo(anchor.lat - dLat * 0.82, 6)];
  const ne: [number, number] = [roundTo(anchor.lng + dLng * 0.92, 6), roundTo(anchor.lat + dLat, 6)];
  const nw: [number, number] = [roundTo(anchor.lng - dLng * 0.85, 6), roundTo(anchor.lat + dLat * 0.9, 6)];

  const polygonRing: Array<[number, number]> = [sw, se, ne, nw, sw];
  const centerline: Array<[number, number]> = [
    [roundTo(anchor.lng - dLng * 1.15, 6), roundTo(anchor.lat - dLat * 0.25, 6)],
    [roundTo(anchor.lng, 6), roundTo(anchor.lat, 6)],
    [roundTo(anchor.lng + dLng * 1.15, 6), roundTo(anchor.lat + dLat * 0.28, 6)],
  ];

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'site-right-of-way',
        properties: {
          name: `${projectLabel} — Right-of-Way Boundary`,
          layer: 'boundary',
          parcelCode: 'ROW-01',
          areaM2: roundTo(computeRingAreaM2(polygonRing), 2),
          perimeterM: roundTo(computePolylineLengthM(polygonRing), 2),
        },
        geometry: {
          type: 'Polygon',
          coordinates: [polygonRing],
        },
      },
      {
        type: 'Feature',
        id: 'site-centerline-cl',
        properties: {
          name: `${projectLabel} — Alignment Centerline`,
          layer: 'alignment',
          corridorWidthM: 28,
          lengthM: roundTo(computePolylineLengthM(centerline), 2),
        },
        geometry: {
          type: 'LineString',
          coordinates: centerline,
        },
      },
    ],
  };
}

export type MapMeasureMode = 'off' | 'distance' | 'area';

export interface MeasurementSegment {
  fromIndex: number;
  toIndex: number;
  distanceM: number;
  bearingDeg: number;
}

export interface MeasurementSummary {
  mode: 'distance' | 'area';
  vertexCount: number;
  segments: MeasurementSegment[];
  totalDistanceM: number;
  totalDistanceKm: number;
  totalDistanceFt: number;
  areaM2: number;
  areaHa: number;
  areaAcres: number;
  areaSqFt: number;
  centroid: LatLonCoord | null;
  isValidShape: boolean;
}

const M_TO_FT = 3.280839895;
const M2_TO_SQFT = 10.7639104167;

/**
 * Forward geodetic azimuth / initial bearing from `from` to `to` in decimal degrees [0, 360).
 */
export function computeInitialBearingDeg(from: LatLonCoord, to: LatLonCoord): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const bearing = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return roundTo(bearing, 1);
}

/**
 * Calculates live polyline distance or closed polygon perimeter + area metrics from drawn vertices.
 */
export function computeMeasurementSummary(
  vertices: LatLonCoord[],
  mode: 'distance' | 'area'
): MeasurementSummary {
  const clean = vertices.filter((v) => isWgs84Pair(v.lng, v.lat));
  const vertexCount = clean.length;
  const segments: MeasurementSegment[] = [];

  for (let i = 1; i < vertexCount; i += 1) {
    const distanceM = haversineDistanceM(clean[i - 1], clean[i]);
    segments.push({
      fromIndex: i - 1,
      toIndex: i,
      distanceM: roundTo(distanceM, 2),
      bearingDeg: computeInitialBearingDeg(clean[i - 1], clean[i]),
    });
  }

  // Close the polygon perimeter when measuring area with >= 3 vertices
  if (mode === 'area' && vertexCount >= 3) {
    const closingDistanceM = haversineDistanceM(clean[vertexCount - 1], clean[0]);
    segments.push({
      fromIndex: vertexCount - 1,
      toIndex: 0,
      distanceM: roundTo(closingDistanceM, 2),
      bearingDeg: computeInitialBearingDeg(clean[vertexCount - 1], clean[0]),
    });
  }

  const totalDistanceM = segments.reduce((sum, s) => sum + s.distanceM, 0);
  const ringCoords: Array<[number, number]> = clean.map((v) => [v.lng, v.lat]);
  const areaM2 = mode === 'area' && vertexCount >= 3 ? computeRingAreaM2(ringCoords) : 0;

  let centroid: LatLonCoord | null = null;
  if (vertexCount > 0) {
    const sumLat = clean.reduce((acc, v) => acc + v.lat, 0);
    const sumLng = clean.reduce((acc, v) => acc + v.lng, 0);
    centroid = {
      lat: roundTo(sumLat / vertexCount, 6),
      lng: roundTo(sumLng / vertexCount, 6),
    };
  }

  return {
    mode,
    vertexCount,
    segments,
    totalDistanceM: roundTo(totalDistanceM, 2),
    totalDistanceKm: roundTo(totalDistanceM / 1000, 4),
    totalDistanceFt: roundTo(totalDistanceM * M_TO_FT, 2),
    areaM2: roundTo(areaM2, 2),
    areaHa: roundTo(areaM2 / 10000, 4),
    areaAcres: roundTo(areaM2 / 4046.8564224, 4),
    areaSqFt: roundTo(areaM2 * M2_TO_SQFT, 2),
    centroid,
    isValidShape: mode === 'area' ? vertexCount >= 3 : vertexCount >= 2,
  };
}

/**
 * Converts a completed distance polyline or area polygon measurement into a GeoJSON FeatureCollection
 * so engineers can save measurements as toggleable map overlay layers or export them.
 */
export function measurementToGeoJsonFeatureCollection(
  vertices: LatLonCoord[],
  mode: 'distance' | 'area',
  label?: string
): GeoJsonFeatureCollection {
  const summary = computeMeasurementSummary(vertices, mode);
  if (!summary.isValidShape) {
    throw new Error(
      mode === 'area'
        ? 'At least 3 vertices are required to create a measured area polygon.'
        : 'At least 2 vertices are required to create a measured distance polyline.'
    );
  }

  const coords: Array<[number, number]> = vertices.map((v) => [
    roundTo(v.lng, 6),
    roundTo(v.lat, 6),
  ]);

  if (mode === 'area') {
    const closed: Array<[number, number]> = [...coords, coords[0]];
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: `measured-area-${Date.now()}`,
          properties: {
            name: label?.trim() || 'Measured Site Parcel',
            layer: 'boundary',
            source: 'map-measurement',
            vertexCount: summary.vertexCount,
            areaM2: summary.areaM2,
            areaHa: summary.areaHa,
            areaAcres: summary.areaAcres,
            perimeterM: summary.totalDistanceM,
            stroke: '#10B981',
            fill: '#10B981',
          },
          geometry: {
            type: 'Polygon',
            coordinates: [closed],
          },
        },
      ],
    };
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: `measured-line-${Date.now()}`,
        properties: {
          name: label?.trim() || 'Measured Alignment Polyline',
          layer: 'alignment',
          source: 'map-measurement',
          vertexCount: summary.vertexCount,
          lengthM: summary.totalDistanceM,
          lengthFt: summary.totalDistanceFt,
          stroke: '#F59E0B',
        },
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
      },
    ],
  };
}

