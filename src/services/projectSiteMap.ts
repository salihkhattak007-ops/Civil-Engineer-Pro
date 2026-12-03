import type { ProjectRecord, ProjectSiteCoordinates } from '../types/domain';

export interface SiteGeoPoint {
  lat: number;
  lng: number;
  accuracyM?: number;
  source: 'geolocation' | 'manual' | 'gazetteer';
  pinnedAt?: string;
}

export interface ProjectedSitePin {
  projectId: string;
  code: string;
  name: string;
  location: string;
  status: ProjectRecord['status'];
  progress: number;
  contractAmount: number;
  budget: number;
  currency: string;
  startDate: string;
  completionDate: string;
  designCode: ProjectRecord['designCode'];
  clientName: string;
  lat: number;
  lng: number;
  source: SiteGeoPoint['source'];
  accuracyM?: number;
  pinnedAt?: string;
  x: number;
  y: number;
  distanceFromUserKm: number | null;
}

export interface ProjectedUserFix {
  lat: number;
  lng: number;
  accuracyM: number;
  x: number;
  y: number;
  accuracyRadiusPx: number;
}

export interface SiteMapGridLine {
  axis: 'lat' | 'lng';
  value: number;
  label: string;
  posPx: number;
}

export interface SiteMapBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  centerLat: number;
  centerLng: number;
  cosLat: number;
  pixelsPerDegreeLat: number;
  pixelsPerDegreeLng: number;
  originX: number;
  originY: number;
}

export interface SiteMapLayout {
  width: number;
  height: number;
  bounds: SiteMapBounds;
  pins: ProjectedSitePin[];
  userFix: ProjectedUserFix | null;
  gridLines: SiteMapGridLine[];
  scaleBarPx: number;
  scaleBarLabel: string;
}

const EARTH_RADIUS_KM = 6371;
const METERS_PER_DEGREE_LAT = 111_320;

const SITE_GAZETTEER: Array<{ match: RegExp; lat: number; lng: number }> = [
  { match: /peshawar/i, lat: 34.0151, lng: 71.5249 },
  { match: /islamabad|g-11|rawalpindi/i, lat: 33.6686, lng: 72.999 },
  { match: /mingora|swat/i, lat: 34.7717, lng: 72.3602 },
  { match: /chitral/i, lat: 35.8518, lng: 71.7864 },
  { match: /mardan/i, lat: 34.1986, lng: 72.0404 },
  { match: /abbottabad|hazara/i, lat: 34.1688, lng: 73.2215 },
  { match: /d\.?\s*i\.?\s*khan|dera ismail/i, lat: 31.8326, lng: 70.9024 },
  { match: /kohat/i, lat: 33.5869, lng: 71.4414 },
  { match: /lahore/i, lat: 31.5204, lng: 74.3587 },
  { match: /karachi/i, lat: 24.8607, lng: 67.0011 },
  { match: /quetta/i, lat: 30.1798, lng: 66.975 },
  { match: /multan/i, lat: 30.1575, lng: 71.5249 },
  { match: /gilgit/i, lat: 35.9208, lng: 74.3089 },
  { match: /dubai/i, lat: 25.2048, lng: 55.2708 },
  { match: /riyadh/i, lat: 24.7136, lng: 46.6753 },
  { match: /london/i, lat: 51.5072, lng: -0.1276 },
  { match: /new york/i, lat: 40.7128, lng: -74.006 },
  { match: /san francisco/i, lat: 37.7749, lng: -122.4194 },
];

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Resolves a project's WGS84 latitude/longitude:
 * 1) Persisted `project.siteCoordinates` (GPS Geolocation or manual pin)
 * 2) Explicit decimal lat,lng embedded in `project.location`
 * 3) Built-in civil engineering regional gazetteer
 * 4) Deterministic local fallback offset so every project plots cleanly without overlap
 */
export function resolveProjectSiteCoordinate(project: ProjectRecord): SiteGeoPoint {
  const saved: ProjectSiteCoordinates | undefined = project.siteCoordinates;
  if (saved && isValidLatLng(saved.lat, saved.lng)) {
    return {
      lat: saved.lat,
      lng: saved.lng,
      accuracyM: saved.accuracyM,
      pinnedAt: saved.pinnedAt,
      source: saved.source ?? 'geolocation',
    };
  }

  const embeddedMatch = /(-?\d{1,2}\.\d+)\s*[,/\s]\s*(-?\d{1,3}\.\d+)/.exec(project.location || '');
  if (embeddedMatch) {
    const lat = Number(embeddedMatch[1]);
    const lng = Number(embeddedMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, source: 'manual' };
    }
  }

  const searchText = `${project.location} ${project.name}`;
  for (const entry of SITE_GAZETTEER) {
    if (entry.match.test(searchText)) {
      return {
        lat: entry.lat,
        lng: entry.lng,
        source: 'gazetteer',
      };
    }
  }

  // Deterministic regional placement around Northern KP (34.0°N, 72.1°E)
  const h = stableHash(`${project.id}:${project.code}`);
  const latOffset = (((h % 1000) / 1000) - 0.5) * 1.4;
  const lngOffset = ((((h >>> 10) % 1000) / 1000) - 0.5) * 1.6;
  return {
    lat: Math.round((34.1 + latOffset) * 10000) / 10000,
    lng: Math.round((72.1 + lngOffset) * 10000) / 10000,
    source: 'gazetteer',
  };
}

/**
 * Great-circle Haversine distance in kilometers between two WGS84 points.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function formatLatLng(lat: number, lng: number): string {
  const latHem = lat >= 0 ? 'N' : 'S';
  const lngHem = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${latHem}, ${Math.abs(lng).toFixed(4)}° ${lngHem}`;
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '—';
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  if (km < 100) {
    return `${km.toFixed(1)} km`;
  }
  return `${Math.round(km).toLocaleString('en-US')} km`;
}

function chooseNiceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const exp = Math.floor(Math.log10(rawStep));
  const base = 10 ** exp;
  const normalized = rawStep / base;
  if (normalized <= 1.5) return 1 * base;
  if (normalized <= 3.5) return 2 * base;
  if (normalized <= 7.5) return 5 * base;
  return 10 * base;
}

function formatGridAxisLabel(value: number, axis: 'lat' | 'lng', step: number): string {
  const decimals = step < 0.01 ? 4 : step < 0.1 ? 3 : step < 1 ? 2 : 1;
  const suffix = axis === 'lat' ? (value >= 0 ? 'N' : 'S') : value >= 0 ? 'E' : 'W';
  return `${Math.abs(value).toFixed(decimals)}°${suffix}`;
}

/**
 * Computes cosine-corrected equirectangular 2D canvas projection for all project sites,
 * optional browser Geolocation user fix, engineering graticule lines, and scale bar.
 */
export function buildSiteMapLayout(params: {
  projects: ProjectRecord[];
  userLocation: { lat: number; lng: number; accuracyM?: number } | null;
  width: number;
  height: number;
  zoom?: number;
  panOffsetPx?: { x: number; y: number };
  paddingPx?: number;
}): SiteMapLayout {
  const width = Math.max(240, Math.round(params.width));
  const height = Math.max(200, Math.round(params.height));
  const zoom = Math.max(0.5, Math.min(8, params.zoom ?? 1));
  const panX = params.panOffsetPx?.x ?? 0;
  const panY = params.panOffsetPx?.y ?? 0;
  const paddingPx = Math.min(params.paddingPx ?? 56, Math.min(width, height) * 0.22);

  const resolved = params.projects.map((project) => ({
    project,
    geo: resolveProjectSiteCoordinate(project),
  }));

  const validUser =
    params.userLocation && isValidLatLng(params.userLocation.lat, params.userLocation.lng)
      ? {
          lat: params.userLocation.lat,
          lng: params.userLocation.lng,
          accuracyM: Math.max(5, Number(params.userLocation.accuracyM) || 35),
        }
      : null;

  const allPoints: Array<{ lat: number; lng: number }> = resolved.map((r) => ({
    lat: r.geo.lat,
    lng: r.geo.lng,
  }));
  if (validUser) {
    allPoints.push({ lat: validUser.lat, lng: validUser.lng });
  }

  let minLat = 33.5;
  let maxLat = 35.9;
  let minLng = 71.2;
  let maxLng = 73.3;

  if (allPoints.length > 0) {
    minLat = Math.min(...allPoints.map((p) => p.lat));
    maxLat = Math.max(...allPoints.map((p) => p.lat));
    minLng = Math.min(...allPoints.map((p) => p.lng));
    maxLng = Math.max(...allPoints.map((p) => p.lng));
  }

  // Enforce a sensible minimum span (~25 km) so a single site doesn't collapse to zero span
  const minSpanDeg = 0.22;
  if (maxLat - minLat < minSpanDeg) {
    const mid = (minLat + maxLat) / 2;
    minLat = mid - minSpanDeg / 2;
    maxLat = mid + minSpanDeg / 2;
  }
  if (maxLng - minLng < minSpanDeg) {
    const mid = (minLng + maxLng) / 2;
    minLng = mid - minSpanDeg / 2;
    maxLng = mid + minSpanDeg / 2;
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLng = (minLng + maxLng) / 2;
  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));

  const spanLat = maxLat - minLat;
  const spanLngScaled = (maxLng - minLng) * cosLat;

  const usableW = Math.max(80, width - paddingPx * 2);
  const usableH = Math.max(80, height - paddingPx * 2);

  const basePxPerDegLat = Math.min(usableH / spanLat, usableW / spanLngScaled);
  const pixelsPerDegreeLat = basePxPerDegLat * zoom;
  const pixelsPerDegreeLng = pixelsPerDegreeLat * cosLat;

  const originX = width / 2 + panX;
  const originY = height / 2 + panY;

  const projectPoint = (lat: number, lng: number) => ({
    x: originX + (lng - centerLng) * pixelsPerDegreeLng,
    y: originY - (lat - centerLat) * pixelsPerDegreeLat,
  });

  const pins: ProjectedSitePin[] = resolved.map(({ project, geo }) => {
    const { x, y } = projectPoint(geo.lat, geo.lng);
    return {
      projectId: project.id,
      code: project.code,
      name: project.name,
      location: project.location,
      status: project.status,
      progress: project.progress,
      contractAmount: project.contractAmount,
      budget: project.budget,
      currency: project.currency,
      startDate: project.startDate,
      completionDate: project.completionDate,
      designCode: project.designCode,
      clientName: project.clientName,
      lat: geo.lat,
      lng: geo.lng,
      source: geo.source,
      accuracyM: geo.accuracyM,
      pinnedAt: geo.pinnedAt,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      distanceFromUserKm: validUser
        ? haversineDistanceKm(validUser.lat, validUser.lng, geo.lat, geo.lng)
        : null,
    };
  });

  const userFix: ProjectedUserFix | null = validUser
    ? (() => {
        const pt = projectPoint(validUser.lat, validUser.lng);
        const radiusDeg = validUser.accuracyM / METERS_PER_DEGREE_LAT;
        const radiusPx = Math.max(10, Math.min(48, radiusDeg * pixelsPerDegreeLat));
        return {
          lat: validUser.lat,
          lng: validUser.lng,
          accuracyM: validUser.accuracyM,
          x: Math.round(pt.x * 10) / 10,
          y: Math.round(pt.y * 10) / 10,
          accuracyRadiusPx: Math.round(radiusPx * 10) / 10,
        };
      })()
    : null;

  // Build clean lat/lng graticule gridlines across visible canvas
  const visibleMinLng = centerLng - originX / pixelsPerDegreeLng;
  const visibleMaxLng = centerLng + (width - originX) / pixelsPerDegreeLng;
  const visibleMaxLat = centerLat + originY / pixelsPerDegreeLat;
  const visibleMinLat = centerLat - (height - originY) / pixelsPerDegreeLat;

  const lngStep = chooseNiceStep((visibleMaxLng - visibleMinLng) / 5);
  const latStep = chooseNiceStep((visibleMaxLat - visibleMinLat) / 4);

  const gridLines: SiteMapGridLine[] = [];
  const startLng = Math.ceil(visibleMinLng / lngStep) * lngStep;
  for (let lng = startLng; lng <= visibleMaxLng; lng += lngStep) {
    const posPx = projectPoint(centerLat, lng).x;
    if (posPx >= 24 && posPx <= width - 24) {
      gridLines.push({
        axis: 'lng',
        value: lng,
        label: formatGridAxisLabel(lng, 'lng', lngStep),
        posPx: Math.round(posPx),
      });
    }
  }
  const startLat = Math.ceil(visibleMinLat / latStep) * latStep;
  for (let lat = startLat; lat <= visibleMaxLat; lat += latStep) {
    const posPx = projectPoint(lat, centerLng).y;
    if (posPx >= 24 && posPx <= height - 24) {
      gridLines.push({
        axis: 'lat',
        value: lat,
        label: formatGridAxisLabel(lat, 'lat', latStep),
        posPx: Math.round(posPx),
      });
    }
  }

  // Engineering scale bar targeting ~96px width
  const metersPerPx = METERS_PER_DEGREE_LAT / pixelsPerDegreeLat;
  const targetMeters = metersPerPx * 96;
  const niceMeters = chooseNiceStep(targetMeters);
  const scaleBarPx = Math.max(36, Math.min(140, Math.round(niceMeters / metersPerPx)));
  const scaleBarLabel =
    niceMeters >= 1000
      ? `${niceMeters / 1000 >= 10 ? Math.round(niceMeters / 1000) : (niceMeters / 1000).toFixed(1)} km`
      : `${Math.round(niceMeters)} m`;

  return {
    width,
    height,
    bounds: {
      minLat,
      maxLat,
      minLng,
      maxLng,
      centerLat,
      centerLng,
      cosLat,
      pixelsPerDegreeLat,
      pixelsPerDegreeLng,
      originX,
      originY,
    },
    pins,
    userFix,
    gridLines,
    scaleBarPx,
    scaleBarLabel,
  };
}

/**
 * Inverse projection: maps a canvas (x, y) click back to WGS84 (lat, lng).
 */
export function canvasPointToLatLng(
  bounds: SiteMapBounds,
  x: number,
  y: number
): { lat: number; lng: number } {
  const lat = bounds.centerLat - (y - bounds.originY) / bounds.pixelsPerDegreeLat;
  const lng = bounds.centerLng + (x - bounds.originX) / bounds.pixelsPerDegreeLng;
  return {
    lat: Math.max(-90, Math.min(90, Math.round(lat * 1_000_000) / 1_000_000)),
    lng: Math.max(-180, Math.min(180, Math.round(lng * 1_000_000) / 1_000_000)),
  };
}

/**
 * Hit-tests canvas pointer coordinates against projected site pins.
 * Returns the closest pin within `hitRadiusPx`, or null if none is hit.
 */
export function findHitSitePin(
  pins: ProjectedSitePin[],
  x: number,
  y: number,
  hitRadiusPx = 24
): ProjectedSitePin | null {
  let closest: ProjectedSitePin | null = null;
  let closestDist = hitRadiusPx;
  for (const pin of pins) {
    const dist = Math.hypot(pin.x - x, pin.y - y);
    if (dist <= closestDist) {
      closest = pin;
      closestDist = dist;
    }
  }
  return closest;
}

/**
 * Computes initial forward true-north azimuth bearing in degrees [0, 360)
 * from point 1 to point 2 on the WGS84 sphere.
 */
export function geodesicBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = toDeg(Math.atan2(y, x));
  const normalized = ((theta % 360) + 360) % 360;
  return Math.round(normalized * 10) / 10;
}

/**
 * Formats a true-north azimuth [0, 360) as a civil engineering survey quadrant bearing
 * (e.g. 42.5° -> "N 42.5° E", 215.0° -> "S 35.0° W").
 */
export function formatQuadrantBearing(azimuthDeg: number): string {
  const az = ((azimuthDeg % 360) + 360) % 360;
  if (az <= 90) return `N ${az.toFixed(1)}° E`;
  if (az <= 180) return `S ${(180 - az).toFixed(1)}° E`;
  if (az <= 270) return `S ${(az - 180).toFixed(1)}° W`;
  return `N ${(360 - az).toFixed(1)}° W`;
}

/**
 * Exports all projected project site pins as a standards-compliant RFC-7946 GeoJSON
 * FeatureCollection ready for QGIS, ArcGIS, AutoCAD Map 3D, or Google Earth.
 */
export function buildSiteMapGeoJson(pins: ProjectedSitePin[]): string {
  const featureCollection = {
    type: 'FeatureCollection',
    name: 'CivilEngineerPro_ProjectSites',
    features: pins.map((pin) => ({
      type: 'Feature',
      id: pin.projectId,
      geometry: {
        type: 'Point',
        coordinates: [pin.lng, pin.lat],
      },
      properties: {
        code: pin.code,
        name: pin.name,
        client: pin.clientName,
        location: pin.location,
        status: pin.status,
        progressPct: pin.progress,
        contractAmount: pin.contractAmount,
        budget: pin.budget,
        currency: pin.currency,
        designCode: pin.designCode,
        startDate: pin.startDate,
        completionDate: pin.completionDate,
        coordinateSource: pin.source,
        accuracyM: pin.accuracyM ?? null,
      },
    })),
  };
  return JSON.stringify(featureCollection, null, 2);
}

