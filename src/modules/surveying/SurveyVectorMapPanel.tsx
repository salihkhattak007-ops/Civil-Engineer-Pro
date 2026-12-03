import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileCode2,
  FileUp,
  Layers,
  MapPin,
  Maximize2,
  Navigation,
  Pentagon,
  Ruler,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CommandButton, StatusPill } from '../../components/ui/TechnicalPrimitives';
import {
  GEOJSON_LAYER_PALETTE,
  buildProjectVectorGeoJson,
  combineVisibleOverlayLayers,
  computeMeasurementSummary,
  computeVectorMetrics,
  createSampleSiteBoundaryGeoJson,
  haversineDistanceM,
  measurementToGeoJsonFeatureCollection,
  parseSiteVectorGeoJson,
  parseUtmDatum,
  projectSurveyPoints,
  resolveFeatureRenderStyle,
  type GeoBounds,
  type GeoJsonFeature,
  type GeoJsonFeatureCollection,
  type GeoJsonOverlayLayer,
  type LatLonCoord,
  type MapMeasureMode,
  type ProjectedSurveyPoint,
  type VectorOverlayMetrics,
} from '../../engineering/geospatial';
import type { GisLayerRecord, GisLayerSourceType } from '../../types/domain';
import { computePlanarDistanceAndBearing } from '../../engineering/calculators';
import type { SurveyPointRecord } from '../../types/domain';
import { SurveyMeasurementBar } from './SurveyMeasurementControls';

type ViewModeOption = 'gis-map' | 'utm-grid';

interface SelectedFeatureSummary {
  name: string;
  geometryType: string;
  layerName?: string;
  properties: Record<string, string | number | boolean | null>;
}

const DEFAULT_FALLBACK_CENTER: LatLonCoord = { lat: 34.0005, lng: 71.5364 };

function formatCoordsSummary(coord: LatLonCoord | null): string {
  if (!coord) return '—';
  return `${coord.lat.toFixed(6)}°, ${coord.lng.toFixed(6)}°`;
}

function getFeatureDisplayName(feature: GeoJsonFeature): string {
  const candidates = [
    feature.properties?.name,
    feature.properties?.title,
    feature.properties?.label,
    feature.properties?.parcelCode,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return `${feature.geometry.type} (${feature.id ?? 'vector'})`;
}

function formatLayerCounts(layer: GeoJsonOverlayLayer): string {
  const parts: string[] = [];
  if (layer.metrics.polygonCount > 0) parts.push(`${layer.metrics.polygonCount} Poly`);
  if (layer.metrics.lineCount > 0) parts.push(`${layer.metrics.lineCount} Line`);
  if (layer.metrics.pointCount > 0) parts.push(`${layer.metrics.pointCount} Pt`);
  if (parts.length === 0) parts.push(`${layer.metrics.featureCount} Feat`);
  return parts.join(' · ');
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

function LocalVectorGeoCanvas({
  projectedPoints,
  geoJson,
  focusedBounds,
  selectedPointId,
  onSelectPoint,
  onSelectFeature,
  showStations,
  measureMode,
  measureVertices,
  onAddMeasureVertex,
}: {
  projectedPoints: ProjectedSurveyPoint[];
  geoJson: GeoJsonFeatureCollection;
  focusedBounds: GeoBounds | null;
  selectedPointId: string | null;
  onSelectPoint: (id: string) => void;
  onSelectFeature: (summary: SelectedFeatureSummary) => void;
  showStations: boolean;
  measureMode: MapMeasureMode;
  measureVertices: LatLonCoord[];
  onAddMeasureVertex: (coord: LatLonCoord) => void;
}) {
  const width = 680;
  const height = 340;
  const padX = 48;
  const padY = 34;
  const svgRef = useRef<SVGSVGElement | null>(null);

  const bounds = useMemo(() => {
    const baseBounds =
      focusedBounds ??
      computeVectorMetrics(
        geoJson,
        showStations ? projectedPoints.map((p) => ({ lat: p.lat, lng: p.lng })) : []
      ).bounds;

    if (!baseBounds) {
      return {
        south: DEFAULT_FALLBACK_CENTER.lat - 0.002,
        north: DEFAULT_FALLBACK_CENTER.lat + 0.002,
        west: DEFAULT_FALLBACK_CENTER.lng - 0.0025,
        east: DEFAULT_FALLBACK_CENTER.lng + 0.0025,
      };
    }
    const latSpan = Math.max(baseBounds.north - baseBounds.south, 0.0018);
    const lngSpan = Math.max(baseBounds.east - baseBounds.west, 0.0024);
    const midLat = (baseBounds.south + baseBounds.north) / 2;
    const midLng = (baseBounds.west + baseBounds.east) / 2;
    return {
      south: midLat - latSpan * 0.65,
      north: midLat + latSpan * 0.65,
      west: midLng - lngSpan * 0.65,
      east: midLng + lngSpan * 0.65,
    };
  }, [focusedBounds, geoJson, projectedPoints, showStations]);

  const toSvg = useCallback(
    (lng: number, lat: number) => {
      const spanLng = Math.max(bounds.east - bounds.west, 1e-6);
      const spanLat = Math.max(bounds.north - bounds.south, 1e-6);
      const x = padX + ((lng - bounds.west) / spanLng) * (width - padX * 2);
      const y = padY + (1 - (lat - bounds.south) / spanLat) * (height - padY * 2);
      return { x, y };
    },
    [bounds]
  );

  const handleSvgClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (measureMode === 'off') return;
      const svg = svgRef.current;
      if (!svg) return;

      let svgX: number;
      let svgY: number;
      const ctm = svg.getScreenCTM();
      if (ctm) {
        const pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const transformed = pt.matrixTransform(ctm.inverse());
        svgX = transformed.x;
        svgY = transformed.y;
      } else {
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        svgX = ((e.clientX - rect.left) / rect.width) * width;
        svgY = ((e.clientY - rect.top) / rect.height) * height;
      }

      const spanLng = Math.max(bounds.east - bounds.west, 1e-6);
      const spanLat = Math.max(bounds.north - bounds.south, 1e-6);
      const lng = bounds.west + ((svgX - padX) / (width - padX * 2)) * spanLng;
      const lat = bounds.south + (1 - (svgY - padY) / (height - padY * 2)) * spanLat;
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        onAddMeasureVertex({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
        });
      }
    },
    [bounds, measureMode, onAddMeasureVertex]
  );

  const ringToSvgPoints = (ring: Array<[number, number]>) =>
    ring
      .map(([lng, lat]) => {
        const pt = toSvg(lng, lat);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(' ');

  const ringsToSvgPath = (rings: Array<Array<[number, number]>>) =>
    rings
      .filter((ring) => ring.length >= 3)
      .map((ring) => {
        const segs = ring.map(([lng, lat], idx) => {
          const pt = toSvg(lng, lat);
          return `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
        });
        return `${segs.join(' ')} Z`;
      })
      .join(' ');

  const measureSvgPoints = measureVertices.map((v) => toSvg(v.lng, v.lat));
  const measureColor = measureMode === 'area' ? '#10B981' : '#F59E0B';

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      onClick={handleSvgClick}
      className={`w-full h-[360px] block bg-[var(--cep-canvas)] ${
        measureMode !== 'off' ? 'cursor-crosshair' : ''
      }`}
      role="img"
      aria-label="Geodetic Vector Site Boundary and Survey Station Map"
    >
      {/* Lat/Lon Graticule */}
      {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
        const x = padX + t * (width - padX * 2);
        const y = padY + t * (height - padY * 2);
        const lngVal = bounds.west + t * (bounds.east - bounds.west);
        const latVal = bounds.north - t * (bounds.north - bounds.south);
        return (
          <g key={`grat-${idx}`}>
            <line
              x1={x}
              y1={padY - 12}
              x2={x}
              y2={height - padY + 8}
              stroke="rgba(35, 50, 81, 0.55)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <line
              x1={padX - 10}
              y1={y}
              x2={width - padX + 10}
              y2={y}
              stroke="rgba(35, 50, 81, 0.55)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <text
              x={x}
              y={height - 8}
              textAnchor="middle"
              fill="#64748B"
              fontSize="9.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {lngVal.toFixed(4)}°E
            </text>
            <text
              x={6}
              y={y + 3}
              fill="#64748B"
              fontSize="9.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {latVal.toFixed(4)}°N
            </text>
          </g>
        );
      })}

      {/* Vector Polygons, Polylines, Points, MultiPoints & Survey Stations */}
      <g className={measureMode !== 'off' ? 'pointer-events-none' : undefined}>
      {geoJson.features.map((feat, idx) => {
        const key = `${feat.id ?? idx}-${feat.geometry.type}`;
        const style = resolveFeatureRenderStyle(feat);
        const cleanProps: Record<string, string | number | boolean | null> = {};
        let layerName: string | undefined;
        for (const [k, v] of Object.entries(feat.properties)) {
          if (k === '_cepLayerName' && typeof v === 'string') {
            layerName = v;
            continue;
          }
          if (k.startsWith('_cep')) continue;
          cleanProps[k] = v;
        }

        const handleSelect = () =>
          onSelectFeature({
            name: getFeatureDisplayName(feat),
            geometryType: feat.geometry.type,
            layerName,
            properties: cleanProps,
          });

        if (feat.geometry.type === 'Polygon') {
          return (
            <path
              key={key}
              d={ringsToSvgPath(feat.geometry.coordinates)}
              fillRule="evenodd"
              fill={hexToRgba(style.fillColor, style.fillOpacity)}
              stroke={style.strokeColor}
              strokeWidth={Math.min(3.5, style.strokeWeight)}
              className="cursor-pointer transition-opacity hover:opacity-85"
              onClick={handleSelect}
            />
          );
        }
        if (feat.geometry.type === 'MultiPolygon') {
          return (
            <g key={key} onClick={handleSelect} className="cursor-pointer">
              {feat.geometry.coordinates.map((poly, pIdx) => (
                <path
                  key={`${key}-p-${pIdx}`}
                  d={ringsToSvgPath(poly)}
                  fillRule="evenodd"
                  fill={hexToRgba(style.fillColor, style.fillOpacity)}
                  stroke={style.strokeColor}
                  strokeWidth={Math.min(3.5, style.strokeWeight)}
                />
              ))}
            </g>
          );
        }
        if (feat.geometry.type === 'LineString') {
          return (
            <polyline
              key={key}
              points={ringToSvgPoints(feat.geometry.coordinates)}
              fill="none"
              stroke={style.strokeColor}
              strokeWidth={Math.min(3.5, style.strokeWeight)}
              strokeDasharray="6 3"
              className="cursor-pointer"
              onClick={handleSelect}
            />
          );
        }
        if (feat.geometry.type === 'MultiLineString') {
          return (
            <g key={key} onClick={handleSelect} className="cursor-pointer">
              {feat.geometry.coordinates.map((line, lIdx) => (
                <polyline
                  key={`${key}-l-${lIdx}`}
                  points={ringToSvgPoints(line)}
                  fill="none"
                  stroke={style.strokeColor}
                  strokeWidth={Math.min(3.5, style.strokeWeight)}
                  strokeDasharray="6 3"
                />
              ))}
            </g>
          );
        }
        if (feat.geometry.type === 'Point') {
          const pt = toSvg(feat.geometry.coordinates[0], feat.geometry.coordinates[1]);
          return (
            <circle
              key={key}
              cx={pt.x}
              cy={pt.y}
              r={4.5}
              fill={style.fillColor}
              stroke="#F8FAFC"
              strokeWidth="1.2"
              className="cursor-pointer"
              onClick={handleSelect}
            />
          );
        }
        if (feat.geometry.type === 'MultiPoint') {
          return (
            <g key={key} onClick={handleSelect} className="cursor-pointer">
              {feat.geometry.coordinates.map((coord, ptIdx) => {
                const pt = toSvg(coord[0], coord[1]);
                return (
                  <circle
                    key={`${key}-pt-${ptIdx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={4}
                    fill={style.fillColor}
                    stroke="#F8FAFC"
                    strokeWidth="1.2"
                  />
                );
              })}
            </g>
          );
        }
        return null;
      })}

      {/* Survey Control Station Markers */}
      {showStations
        ? projectedPoints.map((item) => {
            const pt = toSvg(item.lng, item.lat);
            const isSelected = selectedPointId === item.point.id;
            return (
              <g
                key={item.point.id}
                onClick={() => onSelectPoint(item.point.id)}
                className="cursor-pointer"
              >
                {isSelected ? (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={11}
                    fill="none"
                    stroke="#00B4D8"
                    strokeWidth="1.5"
                  />
                ) : null}
                <polygon
                  points={`${pt.x},${pt.y - 6} ${pt.x + 6},${pt.y + 5} ${pt.x - 6},${pt.y + 5}`}
                  fill={isSelected ? '#00B4D8' : '#2563EB'}
                  stroke="#F8FAFC"
                  strokeWidth="1.2"
                />
                <text
                  x={pt.x + 9}
                  y={pt.y - 4}
                  fill="#F8FAFC"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {item.point.pointNo}
                </text>
              </g>
            );
          })
        : null}
      </g>

      {/* Active Distance / Area Measurement Overlay */}
      {measureMode === 'area' && measureSvgPoints.length >= 3 ? (
        <polygon
          points={measureSvgPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
          fill="rgba(16, 185, 129, 0.24)"
          stroke="#10B981"
          strokeWidth="2.2"
          className="pointer-events-none"
        />
      ) : measureSvgPoints.length >= 2 ? (
        <polyline
          points={measureSvgPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
          fill="none"
          stroke={measureColor}
          strokeWidth="2.4"
          className="pointer-events-none"
        />
      ) : null}

      {measureSvgPoints.map((pt, idx) => {
        const nextPt =
          idx < measureSvgPoints.length - 1
            ? measureSvgPoints[idx + 1]
            : measureMode === 'area' && measureSvgPoints.length >= 3
            ? measureSvgPoints[0]
            : null;
        const nextVertex =
          idx < measureVertices.length - 1
            ? measureVertices[idx + 1]
            : measureMode === 'area' && measureVertices.length >= 3
            ? measureVertices[0]
            : null;
        const segPx = nextPt
          ? Math.hypot(nextPt.x - pt.x, nextPt.y - pt.y)
          : 0;
        const segDistM =
          nextVertex ? haversineDistanceM(measureVertices[idx], nextVertex) : 0;

        return (
          <g key={`m-vtx-${idx}`} className="pointer-events-none">
            {nextPt && segPx > 42 ? (
              <g>
                <rect
                  x={(pt.x + nextPt.x) / 2 - 22}
                  y={(pt.y + nextPt.y) / 2 - 8}
                  width={44}
                  height={14}
                  rx={3}
                  fill="rgba(11, 15, 25, 0.85)"
                  stroke={measureColor}
                  strokeWidth="0.8"
                />
                <text
                  x={(pt.x + nextPt.x) / 2}
                  y={(pt.y + nextPt.y) / 2 + 2}
                  textAnchor="middle"
                  fill="#F8FAFC"
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {segDistM >= 1000 ? `${(segDistM / 1000).toFixed(2)}km` : `${segDistM.toFixed(1)}m`}
                </text>
              </g>
            ) : null}
            <circle
              cx={pt.x}
              cy={pt.y}
              r={7.5}
              fill={measureColor}
              stroke="#FFFFFF"
              strokeWidth="1.5"
            />
            <text
              x={pt.x}
              y={pt.y + 3}
              textAnchor="middle"
              fill="#0B0F19"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              {idx + 1}
            </text>
          </g>
        );
      })}

      {/* North Arrow */}
      <g transform={`translate(${width - 36}, 28)`} className="pointer-events-none">
        <circle cx={0} cy={0} r={14} fill="rgba(15, 23, 42, 0.85)" stroke="#334155" strokeWidth="1" />
        <polygon points="0,-9 4,3 0,0 -4,3" fill="#00B4D8" />
        <text
          x={0}
          y={11}
          textAnchor="middle"
          fill="#94A3B8"
          fontSize="8"
          fontFamily="JetBrains Mono, monospace"
        >
          N
        </text>
      </g>
    </svg>
  );
}

type PanelOverlayLayer = GeoJsonOverlayLayer & {
  syncState?: GisLayerRecord['syncState'];
};

export function SurveyVectorMapPanel({
  projects,
  projectFilter,
  onChangeProjectFilter,
  filteredPoints,
  selectedPoint,
  onSelectPoint,
  isOnline,
  activeProjectName,
  persistedLayers,
  canSave = true,
  onCreateGisLayer,
  onToggleGisLayer,
  onDeleteGisLayer,
  onArchiveGeoJson,
}: {
  projects: Array<{ id: string; code: string; name: string }>;
  projectFilter: string;
  onChangeProjectFilter: (val: string) => void;
  filteredPoints: SurveyPointRecord[];
  selectedPoint: SurveyPointRecord | null;
  onSelectPoint: (id: string) => void;
  isOnline: boolean;
  activeProjectName: string;
  persistedLayers?: GisLayerRecord[];
  canSave?: boolean;
  onCreateGisLayer?: (input: {
    name: string;
    sourceType: GisLayerSourceType;
    color: string;
    collection: GeoJsonFeatureCollection;
    metrics: VectorOverlayMetrics;
    warnings: string[];
  }) => Promise<GisLayerRecord>;
  onToggleGisLayer?: (layerId: string, visible: boolean) => Promise<void>;
  onDeleteGisLayer?: (layerId: string) => Promise<void>;
  onArchiveGeoJson?: (file: File, featureCount: number) => Promise<void>;
}) {
  const [viewMode, setViewMode] = useState<ViewModeOption>('gis-map');
  const [showStations, setShowStations] = useState(true);
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [showTraverse, setShowTraverse] = useState(true);
  const [fitRequest, setFitRequest] = useState<{ trigger: number; bounds: GeoBounds | null }>({
    trigger: 1,
    bounds: null,
  });

  const [localLayers, setLocalLayers] = useState<PanelOverlayLayer[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorText, setEditorText] = useState('');
  const [archivingGeoJson, setArchivingGeoJson] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);
  const [selectedFeatureInfo, setSelectedFeatureInfo] = useState<SelectedFeatureSummary | null>(null);

  const [fromPointId, setFromPointId] = useState<string>('');
  const [toPointId, setToPointId] = useState<string>('');
  const [measureMode, setMeasureMode] = useState<MapMeasureMode>('off');
  const [lastDrawKind, setLastDrawKind] = useState<'distance' | 'area'>('distance');
  const [measureVertices, setMeasureVertices] = useState<LatLonCoord[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const layerSeqRef = useRef(0);
  const measureSeqRef = useRef(0);

  const isPersistedMode = Boolean(persistedLayers && onCreateGisLayer);

  const importedLayers = useMemo<PanelOverlayLayer[]>(() => {
    if (!persistedLayers) return localLayers;
    return persistedLayers.map((rec) => {
      const collection: GeoJsonFeatureCollection = {
        type: 'FeatureCollection',
        features: rec.features as GeoJsonFeature[],
      };
      return {
        id: rec.id,
        fileName: rec.name,
        visible: rec.visible,
        color: rec.color,
        sourceType: rec.sourceType === 'measurement' ? 'generated' : rec.sourceType,
        importedAt: rec.createdAt,
        collection,
        metrics: {
          featureCount: rec.featureCount,
          polygonCount: rec.polygonCount,
          lineCount: rec.lineCount,
          pointCount: rec.pointCount,
          totalPerimeterM: rec.totalPerimeterM,
          totalAreaM2: rec.totalAreaM2,
          totalAreaHa: Number((rec.totalAreaM2 / 10000).toFixed(4)),
          totalAreaAcres: Number((rec.totalAreaM2 / 4046.8564224).toFixed(4)),
          bounds: rec.bounds,
          center: rec.center,
        },
        warnings: rec.warnings,
        syncState: rec.syncState,
      };
    });
  }, [localLayers, persistedLayers]);

  const projectedPoints = useMemo(() => projectSurveyPoints(filteredPoints), [filteredPoints]);

  const activeDatumFallback = useMemo(() => {
    for (const pt of filteredPoints) {
      const parsed = parseUtmDatum(pt.datum);
      if (parsed) return parsed;
    }
    return { zone: 42, hemisphere: 'N' as const };
  }, [filteredPoints]);

  const autoDerivedVector = useMemo(
    () =>
      buildProjectVectorGeoJson(filteredPoints, {
        includePoints: false,
        includeTraverseLine: showTraverse,
        includeBoundaryPolygon: showBoundaries,
        boundaryName: `${activeProjectName} — Control Envelope`,
      }),
    [activeProjectName, filteredPoints, showBoundaries, showTraverse]
  );

  const combinedImported = useMemo(
    () => combineVisibleOverlayLayers(importedLayers),
    [importedLayers]
  );

  // Use visible imported GeoJSON layers when present; otherwise fallback to project-derived vectors
  const activeGeoJson = useMemo<GeoJsonFeatureCollection>(() => {
    const sourceFeatures =
      importedLayers.length > 0 ? combinedImported.features : autoDerivedVector.features;
    const filtered = sourceFeatures.filter((f) => {
      const t = f.geometry.type;
      if (t === 'Polygon' || t === 'MultiPolygon') return showBoundaries;
      if (t === 'LineString' || t === 'MultiLineString') return showTraverse;
      return true;
    });
    return {
      type: 'FeatureCollection',
      features: filtered,
    };
  }, [autoDerivedVector.features, combinedImported.features, importedLayers.length, showBoundaries, showTraverse]);

  const metrics = useMemo(
    () =>
      computeVectorMetrics(
        activeGeoJson,
        showStations ? projectedPoints.map((p) => ({ lat: p.lat, lng: p.lng })) : []
      ),
    [activeGeoJson, projectedPoints, showStations]
  );

  // Classic 2D UTM SVG plot points (retained for UTM grid view)
  const utmPlotPoints = useMemo(() => {
    if (filteredPoints.length === 0) return [];
    const eastings = filteredPoints.map((p) => p.easting);
    const northings = filteredPoints.map((p) => p.northing);
    const minE = Math.min(...eastings);
    const maxE = Math.max(...eastings);
    const minN = Math.min(...northings);
    const maxN = Math.max(...northings);
    const spanE = Math.max(maxE - minE, 100);
    const spanN = Math.max(maxN - minN, 100);
    const padX = 56;
    const padY = 36;
    const width = 600 - padX * 2;
    const height = 260 - padY * 2;

    return filteredPoints.map((p) => {
      const nx = filteredPoints.length === 1 ? 0.5 : (p.easting - minE) / spanE;
      const ny = filteredPoints.length === 1 ? 0.5 : (p.northing - minN) / spanN;
      return {
        point: p,
        cx: padX + nx * width,
        cy: padY + (1 - ny) * height,
      };
    });
  }, [filteredPoints]);

  const inverseLine = useMemo(() => {
    if (filteredPoints.length < 2) return null;
    const p1 = filteredPoints.find((p) => p.id === fromPointId) ?? filteredPoints[0];
    const p2 = filteredPoints.find((p) => p.id === toPointId) ?? filteredPoints[1];
    if (!p1 || !p2) return null;
    return {
      from: p1,
      to: p2,
      geometry: computePlanarDistanceAndBearing(p1, p2),
    };
  }, [filteredPoints, fromPointId, toPointId]);

  const appendParsedLayer = useCallback(
    async (
      fileName: string,
      collection: GeoJsonFeatureCollection,
      layerMetrics: ReturnType<typeof computeVectorMetrics>,
      warnings: string[],
      sourceType: GeoJsonOverlayLayer['sourceType'],
      gisSourceType?: GisLayerSourceType
    ) => {
      layerSeqRef.current += 1;
      const paletteIndex = (importedLayers.length + layerSeqRef.current - 1) % GEOJSON_LAYER_PALETTE.length;
      const color = GEOJSON_LAYER_PALETTE[paletteIndex];

      if (onCreateGisLayer) {
        if (!canSave) {
          throw new Error('Active role cannot persist GIS overlay layers.');
        }
        const saved = await onCreateGisLayer({
          name: fileName,
          sourceType: gisSourceType ?? sourceType,
          color,
          collection,
          metrics: layerMetrics,
          warnings,
        });
        setShowBoundaries(true);
        setShowTraverse(true);
        setViewMode('gis-map');
        setFitRequest((prev) => ({
          trigger: prev.trigger + 1,
          bounds: layerMetrics.bounds,
        }));
        return {
          id: saved.id,
          fileName: saved.name,
          visible: saved.visible,
          color: saved.color,
          sourceType,
          importedAt: saved.createdAt,
          collection,
          metrics: layerMetrics,
          warnings,
          syncState: saved.syncState,
        };
      }

      const newLayer: PanelOverlayLayer = {
        id: `geojson-layer-${layerSeqRef.current}`,
        fileName,
        visible: true,
        color,
        sourceType,
        importedAt: new Date().toISOString(),
        collection,
        metrics: layerMetrics,
        warnings,
      };
      setLocalLayers((prev) => [...prev, newLayer]);
      setShowBoundaries(true);
      setShowTraverse(true);
      setViewMode('gis-map');
      setFitRequest((prev) => ({
        trigger: prev.trigger + 1,
        bounds: layerMetrics.bounds,
      }));
      return newLayer;
    },
    [canSave, importedLayers.length, onCreateGisLayer]
  );

  const importGeoJsonFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      const addedNames: string[] = [];
      const allWarnings: string[] = [];
      const errors: string[] = [];
      let totalFeaturesAdded = 0;

      for (const file of list) {
        try {
          if (file.size > 15 * 1024 * 1024) {
            errors.push(`${file.name}: file exceeds 15 MB browser overlay limit.`);
            continue;
          }
          const text = await file.text();
          if (list.length === 1) {
            setEditorText(text);
          }
          const parsed = parseSiteVectorGeoJson(text, {
            fallbackUtmZone: activeDatumFallback.zone,
            fallbackUtmHemisphere: activeDatumFallback.hemisphere,
          });
          if (!parsed.ok) {
            errors.push(`${file.name}: ${parsed.error}`);
            continue;
          }
          await appendParsedLayer(
            file.name,
            parsed.collection,
            parsed.metrics,
            parsed.warnings,
            'file',
            'file'
          );
          addedNames.push(file.name);
          totalFeaturesAdded += parsed.collection.features.length;
          if (parsed.warnings.length > 0) {
            allWarnings.push(...parsed.warnings.map((w) => `${file.name}: ${w}`));
          }
        } catch (err) {
          errors.push(
            `${file.name}: ${err instanceof Error ? err.message : 'Unable to read GeoJSON file.'}`
          );
        }
      }

      const syncSuffix = isPersistedMode ? ' (Saved locally in IndexedDB)' : '';

      if (errors.length > 0 && addedNames.length === 0) {
        setImportFeedback({ tone: 'err', text: errors.join(' ') });
      } else if (errors.length > 0 || allWarnings.length > 0) {
        const prefix =
          addedNames.length > 0
            ? `Imported ${addedNames.join(', ')} (${totalFeaturesAdded} feature(s))${syncSuffix}. `
            : '';
        setImportFeedback({
          tone: errors.length > 0 ? 'warn' : 'ok',
          text: `${prefix}${[...allWarnings, ...errors].join(' ')}`,
        });
      } else if (addedNames.length > 0) {
        setImportFeedback({
          tone: 'ok',
          text: `Imported ${addedNames.join(', ')} (${totalFeaturesAdded} vector feature(s)) onto map${syncSuffix}.`,
        });
      }
    },
    [activeDatumFallback.hemisphere, activeDatumFallback.zone, appendParsedLayer, isPersistedMode]
  );

  const handleLoadSiteBoundary = async () => {
    try {
      if (projectedPoints.length >= 3) {
        const derived = buildProjectVectorGeoJson(filteredPoints, {
          includePoints: false,
          includeTraverseLine: true,
          includeBoundaryPolygon: true,
          boundaryName: `${activeProjectName} — Control Boundary`,
        });
        const layerName = `${activeProjectName} Control Boundary`;
        await appendParsedLayer(
          layerName,
          derived,
          computeVectorMetrics(derived),
          [],
          'generated',
          'generated'
        );
        setEditorText(JSON.stringify(derived, null, 2));
        setImportFeedback({
          tone: 'ok',
          text: `Generated closed boundary overlay from ${projectedPoints.length} survey control stations${
            isPersistedMode ? ' & saved locally in IndexedDB.' : '.'
          }`,
        });
      } else {
        const anchor = projectedPoints[0] ?? DEFAULT_FALLBACK_CENTER;
        const sample = createSampleSiteBoundaryGeoJson(anchor, activeProjectName);
        await appendParsedLayer(
          `${activeProjectName} ROW Sample`,
          sample,
          computeVectorMetrics(sample),
          [],
          'generated',
          'generated'
        );
        setEditorText(JSON.stringify(sample, null, 2));
        setImportFeedback({
          tone: 'ok',
          text: `Loaded sample site Right-of-Way boundary & centerline around ${anchor.lat.toFixed(5)}°, ${anchor.lng.toFixed(5)}°${
            isPersistedMode ? ' (Saved locally in IndexedDB).' : '.'
          }`,
        });
      }
    } catch (err) {
      setImportFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save site boundary overlay.',
      });
    }
  };

  const handleApplyEditorVector = async () => {
    const parsed = parseSiteVectorGeoJson(editorText, {
      fallbackUtmZone: activeDatumFallback.zone,
      fallbackUtmHemisphere: activeDatumFallback.hemisphere,
    });
    if (!parsed.ok) {
      setImportFeedback({ tone: 'err', text: parsed.error });
      return;
    }
    const label = `GeoJSON Overlay #${importedLayers.length + 1}`;
    try {
      await appendParsedLayer(label, parsed.collection, parsed.metrics, parsed.warnings, 'pasted', 'pasted');
      setImportFeedback({
        tone: 'ok',
        text:
          `Added ${label} (${parsed.collection.features.length} feature(s))` +
          (parsed.warnings.length > 0 ? ` — ${parsed.warnings.join(' ')}` : '.'),
      });
    } catch (err) {
      setImportFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save GeoJSON overlay.',
      });
    }
  };

  const handleUploadGeoJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    e.target.value = '';
    await importGeoJsonFiles(picked);
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await importGeoJsonFiles(e.dataTransfer.files);
    }
  };

  const handleToggleLayerVisibility = async (layerId: string) => {
    const target = importedLayers.find((l) => l.id === layerId);
    if (!target) return;
    if (onToggleGisLayer) {
      try {
        await onToggleGisLayer(layerId, !target.visible);
      } catch (err) {
        setImportFeedback({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Failed to update layer visibility.',
        });
      }
      return;
    }
    setLocalLayers((prev) =>
      prev.map((layer) => (layer.id === layerId ? { ...layer, visible: !layer.visible } : layer))
    );
  };

  const handleFitLayer = async (layer: GeoJsonOverlayLayer) => {
    if (!layer.visible) {
      if (onToggleGisLayer) {
        await onToggleGisLayer(layer.id, true).catch(() => undefined);
      } else {
        setLocalLayers((prev) =>
          prev.map((item) => (item.id === layer.id ? { ...item, visible: true } : item))
        );
      }
    }
    setViewMode('gis-map');
    setFitRequest((prev) => ({
      trigger: prev.trigger + 1,
      bounds: layer.metrics.bounds,
    }));
  };

  const handleRemoveLayer = async (layerId: string) => {
    if (onDeleteGisLayer) {
      try {
        await onDeleteGisLayer(layerId);
        setSelectedFeatureInfo(null);
      } catch (err) {
        setImportFeedback({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Failed to delete GIS layer.',
        });
      }
      return;
    }
    setLocalLayers((prev) => prev.filter((layer) => layer.id !== layerId));
    setSelectedFeatureInfo(null);
  };

  const buildCombinedGeoJsonPayload = (): GeoJsonFeatureCollection => {
    const stationPoints = buildProjectVectorGeoJson(filteredPoints, {
      includePoints: showStations,
      includeTraverseLine: false,
      includeBoundaryPolygon: false,
    });
    const cleanFeatures = activeGeoJson.features.map((feat) => {
      const cleanProps: Record<string, string | number | boolean | null> = {};
      for (const [k, v] of Object.entries(feat.properties)) {
        if (!k.startsWith('_cep')) cleanProps[k] = v;
      }
      return { ...feat, properties: cleanProps };
    });
    return {
      type: 'FeatureCollection',
      features: [...cleanFeatures, ...stationPoints.features],
    };
  };

  const handleExportGeoJson = () => {
    const combined = buildCombinedGeoJsonPayload();
    const blob = new Blob([JSON.stringify(combined, null, 2)], {
      type: 'application/geo+json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CEP-Site-Vectors-${new Date().toISOString().slice(0, 10)}.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleArchiveGeoJsonClick = async () => {
    if (!onArchiveGeoJson) return;
    setArchivingGeoJson(true);
    setImportFeedback(null);
    try {
      const combined = buildCombinedGeoJsonPayload();
      const filename = `CEP-Site-Vectors-${new Date().toISOString().slice(0, 10)}.geojson`;
      const file = new File([JSON.stringify(combined, null, 2)], filename, {
        type: 'application/geo+json',
      });
      await onArchiveGeoJson(file, combined.features.length);
      setImportFeedback({
        tone: 'ok',
        text: `Archived ${filename} (${combined.features.length} feature(s)) to Document Register.`,
      });
    } catch (err) {
      setImportFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to archive GeoJSON to Document Register.',
      });
    } finally {
      setArchivingGeoJson(false);
    }
  };

  const handleClearOverlays = async () => {
    if (onDeleteGisLayer && persistedLayers) {
      try {
        for (const layer of persistedLayers) {
          await onDeleteGisLayer(layer.id);
        }
        setSelectedFeatureInfo(null);
        setFitRequest((prev) => ({ trigger: prev.trigger + 1, bounds: null }));
        setImportFeedback({ tone: 'ok', text: 'Cleared all persisted GeoJSON overlays.' });
      } catch (err) {
        setImportFeedback({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Failed to clear persisted overlays.',
        });
      }
      return;
    }
    setLocalLayers([]);
    setSelectedFeatureInfo(null);
    setFitRequest((prev) => ({ trigger: prev.trigger + 1, bounds: null }));
    setImportFeedback({ tone: 'ok', text: 'Cleared all imported GeoJSON overlays.' });
  };

  const selectedExtraProperties = useMemo(() => {
    if (!selectedFeatureInfo) return [];
    const hiddenKeys = new Set(['name', 'title', 'label', 'areaM2', 'perimeterM', 'lengthM']);
    return Object.entries(selectedFeatureInfo.properties).filter(
      ([k, v]) => !hiddenKeys.has(k) && v !== null && v !== ''
    );
  }, [selectedFeatureInfo]);

  const measurementSummary = useMemo(() => {
    if (measureMode === 'off' && measureVertices.length === 0) return null;
    const activeKind = measureMode === 'off' ? lastDrawKind : measureMode;
    return computeMeasurementSummary(measureVertices, activeKind);
  }, [lastDrawKind, measureMode, measureVertices]);

  const handleToggleMeasureMode = useCallback(
    (targetMode: 'distance' | 'area') => {
      setViewMode('gis-map');
      setMeasureMode((prev) => {
        if (prev === targetMode) {
          return 'off';
        }
        setLastDrawKind(targetMode);
        return targetMode;
      });
    },
    []
  );

  const handleAddMeasureVertex = useCallback((coord: LatLonCoord) => {
    setMeasureVertices((prev) => [...prev, coord]);
  }, []);

  const handleUndoMeasureVertex = useCallback(() => {
    setMeasureVertices((prev) => prev.slice(0, -1));
  }, []);

  const handleClearMeasurement = useCallback(() => {
    setMeasureVertices([]);
  }, []);

  const handleSaveMeasurementLayer = useCallback(async () => {
    const activeKind = measureMode === 'off' ? lastDrawKind : measureMode;
    try {
      measureSeqRef.current += 1;
      const existingCount = importedLayers.filter((l) =>
        l.fileName.startsWith('Measured ')
      ).length;
      const num = Math.max(measureSeqRef.current, existingCount + 1);
      const label =
        activeKind === 'area' ? `Measured Area #${num}` : `Measured Path #${num}`;
      const collection = measurementToGeoJsonFeatureCollection(
        measureVertices,
        activeKind,
        label
      );
      const layerMetrics = computeVectorMetrics(collection);
      await appendParsedLayer(
        `${label}.geojson`,
        collection,
        layerMetrics,
        [],
        'generated',
        'measurement'
      );
      setImportFeedback({
        tone: 'ok',
        text:
          activeKind === 'area'
            ? `Saved ${label} (${layerMetrics.totalAreaM2.toLocaleString()} m², perimeter ${layerMetrics.totalPerimeterM.toLocaleString()} m) to map overlays.`
            : `Saved ${label} (length ${layerMetrics.totalPerimeterM.toLocaleString()} m) to map overlays.`,
      });
      setMeasureVertices([]);
      setMeasureMode('off');
    } catch (err) {
      setImportFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save measurement.',
      });
    }
  }, [appendParsedLayer, importedLayers, lastDrawKind, measureMode, measureVertices]);

  return (
    <div className="lg:col-span-7 border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 flex flex-col gap-2.5 min-w-0 overflow-hidden">
      {/* Unconditional Hidden File Input for 1-Click GeoJSON File Import */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        aria-label="Import GeoJSON vector overlay files"
        accept=".geojson,.json,application/geo+json,application/json"
        onChange={(e) => void handleUploadGeoJsonFile(e)}
        className="hidden"
      />

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0" />
            Spatial Vector Map &amp; GeoJSON Overlays ({filteredPoints.length} stations)
          </span>
          <StatusPill tone="vector">Local Geodetic Vector Canvas</StatusPill>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <div className="inline-flex rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('gis-map')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] cursor-pointer ${
                viewMode === 'gis-map'
                  ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              GIS Vector Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode('utm-grid')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] cursor-pointer ${
                viewMode === 'utm-grid'
                  ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                  : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
              }`}
            >
              2D UTM Grid
            </button>
          </div>

          <select
            aria-label="Filter survey points by project"
            value={projectFilter}
            onChange={(e) => onChangeProjectFilter(e.target.value)}
            className="w-full sm:w-auto max-w-full sm:max-w-[210px] min-w-0 h-7 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] truncate"
          >
            <option value="ALL">All Projects ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Vector Layer Controls & GeoJSON Import Actions */}
      {viewMode === 'gis-map' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/50 px-2.5 py-1.5 rounded-[4px]">
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--cep-text)]">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showStations}
                onChange={(e) => setShowStations(e.target.checked)}
                className="accent-[var(--cep-vector)]"
              />
              <span>Stations</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showBoundaries}
                onChange={(e) => setShowBoundaries(e.target.checked)}
                className="accent-[var(--cep-vector)]"
              />
              <span>Polygons</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showTraverse}
                onChange={(e) => setShowTraverse(e.target.checked)}
                className="accent-[var(--cep-vector)]"
              />
              <span>Lines</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <CommandButton
              variant={measureMode === 'distance' ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={measureMode === 'distance'}
              onClick={() => handleToggleMeasureMode('distance')}
              title="Draw a polyline on the map to measure distance"
            >
              <Ruler className="h-3 w-3" />
              Measure Distance
            </CommandButton>
            <CommandButton
              variant={measureMode === 'area' ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={measureMode === 'area'}
              onClick={() => handleToggleMeasureMode('area')}
              title="Draw a polygon on the map to calculate area and perimeter"
            >
              <Pentagon className="h-3 w-3" />
              Measure Area
            </CommandButton>
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3 w-3" />
              Import .geojson
            </CommandButton>
            <CommandButton variant="secondary" size="sm" onClick={() => void handleLoadSiteBoundary()}>
              <Navigation className="h-3 w-3 text-[var(--cep-vector)]" />
              Load Site Boundary
            </CommandButton>
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={() => setEditorOpen((prev) => !prev)}
            >
              <FileCode2 className="h-3 w-3 text-[var(--cep-vector)]" />
              {editorOpen ? 'Hide Editor' : 'Paste GeoJSON'}
            </CommandButton>
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={() => setFitRequest((prev) => ({ trigger: prev.trigger + 1, bounds: null }))}
              title="Fit map to overlaid vectors and survey stations"
            >
              <Maximize2 className="h-3 w-3" />
              Fit All
            </CommandButton>
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={handleExportGeoJson}
              disabled={activeGeoJson.features.length === 0 && projectedPoints.length === 0}
            >
              <Download className="h-3 w-3" />
              Export .geojson
            </CommandButton>
            {onArchiveGeoJson ? (
              <CommandButton
                variant="secondary"
                size="sm"
                data-testid="archive-geojson-cloud-btn"
                onClick={() => void handleArchiveGeoJsonClick()}
                disabled={
                  archivingGeoJson ||
                  !canSave ||
                  (activeGeoJson.features.length === 0 && projectedPoints.length === 0)
                }
              >
                <Upload className="h-3 w-3 text-[var(--cep-vector)]" />
                {archivingGeoJson ? 'Archiving...' : 'Archive .geojson'}
              </CommandButton>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Inline GeoJSON & Coordinate Boundary Editor */}
      {viewMode === 'gis-map' && editorOpen ? (
        <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="label-caps text-[var(--cep-text)]">
              Paste GeoJSON (FeatureCollection / Feature / Geometry) or &quot;lat, lng&quot; vertices
            </span>
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3 w-3" />
              Browse .geojson File
            </CommandButton>
          </div>

          <textarea
            aria-label="GeoJSON or boundary coordinate vertices"
            rows={5}
            value={editorText}
            onChange={(e) => setEditorText(e.target.value)}
            placeholder={`Paste GeoJSON FeatureCollection or simple lat, lng vertices (one per line):\n34.0015, 71.5345\n34.0015, 71.5382\n33.9994, 71.5382\n33.9994, 71.5345`}
            className="w-full p-2 font-mono-tech text-[11px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
          />

          <div className="flex flex-wrap items-center justify-end gap-2">
            <CommandButton
              variant="secondary"
              size="sm"
              onClick={() => {
                const anchor = projectedPoints[0] ?? DEFAULT_FALLBACK_CENTER;
                setEditorText(
                  JSON.stringify(createSampleSiteBoundaryGeoJson(anchor, activeProjectName), null, 2)
                );
                setImportFeedback(null);
              }}
            >
              Insert Sample GeoJSON
            </CommandButton>
            <CommandButton variant="primary" size="sm" onClick={() => void handleApplyEditorVector()}>
              Add GeoJSON Overlay
            </CommandButton>
          </div>
        </div>
      ) : null}

      {/* Primary Spatial Canvas with Drag-and-Drop .geojson Overlay Dropzone */}
      {viewMode === 'gis-map' ? (
        <div
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragOver) setIsDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setIsDragOver(false);
          }}
          onDrop={(e) => void handleDropFiles(e)}
          className={`relative border rounded-[4px] overflow-hidden h-[360px] bg-[var(--cep-canvas)] transition-colors ${
            isDragOver
              ? 'border-[var(--cep-vector)] ring-2 ring-[var(--cep-vector)]/40'
              : 'border-[var(--cep-border)]'
          }`}
        >
          <div className="relative w-full h-full">
            <LocalVectorGeoCanvas
              projectedPoints={projectedPoints}
              geoJson={activeGeoJson}
              focusedBounds={fitRequest.bounds}
              selectedPointId={selectedPoint?.id ?? null}
              onSelectPoint={onSelectPoint}
              onSelectFeature={setSelectedFeatureInfo}
              showStations={showStations}
              measureMode={measureMode}
              measureVertices={measureVertices}
              onAddMeasureVertex={handleAddMeasureVertex}
            />
            <div className="absolute top-2 left-2 px-2 py-1 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)]/90 text-[10px] font-mono-tech text-[var(--cep-text-muted)]">
              {!isOnline
                ? 'Offline Vector Mode — Local WGS84 GeoJSON & station overlay active'
                : 'Local WGS84 Vector Overlay — Drop .geojson files here or click Import .geojson'}
            </div>
          </div>

          {isDragOver ? (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-[var(--cep-canvas)]/85 border-2 border-dashed border-[var(--cep-vector)] pointer-events-none">
              <Upload className="h-7 w-7 text-[var(--cep-vector)]" />
              <div className="text-[13px] font-semibold text-[var(--cep-text)]">
                Drop .geojson or .json file(s) to overlay on map
              </div>
              <div className="text-[11px] font-mono-tech text-[var(--cep-text-muted)]">
                Supports FeatureCollection, Feature, Polygon, MultiPolygon, LineString, Point &amp; MultiPoint
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] overflow-hidden">
          <svg
            viewBox="0 0 600 260"
            className="w-full h-[360px] block"
            role="img"
            aria-label="Survey Control Point Spatial Plot"
          >
            {[60, 120, 180, 240, 300, 360, 420, 480, 540].map((x) => (
              <line
                key={`vx-${x}`}
                x1={x}
                y1={0}
                x2={x}
                y2={260}
                stroke="rgba(35, 50, 81, 0.5)"
                strokeWidth="1"
              />
            ))}
            {[40, 80, 120, 160, 200, 240].map((y) => (
              <line
                key={`hy-${y}`}
                x1={0}
                y1={y}
                x2={600}
                y2={y}
                stroke="rgba(35, 50, 81, 0.5)"
                strokeWidth="1"
              />
            ))}
            {utmPlotPoints.length > 1 ? (
              <polyline
                fill="none"
                stroke="#00B4D8"
                strokeWidth="1.25"
                strokeDasharray="4 3"
                points={utmPlotPoints.map((item) => `${item.cx},${item.cy}`).join(' ')}
              />
            ) : null}
            {utmPlotPoints.map(({ point, cx, cy }) => {
              const isSelected = selectedPoint?.id === point.id;
              return (
                <g
                  key={point.id}
                  onClick={() => onSelectPoint(point.id)}
                  className="cursor-pointer"
                >
                  {isSelected ? (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={10}
                      fill="none"
                      stroke="#00B4D8"
                      strokeWidth="1.5"
                    />
                  ) : null}
                  <polygon
                    points={`${cx},${cy - 5} ${cx + 5},${cy + 4} ${cx - 5},${cy + 4}`}
                    fill={isSelected ? '#00B4D8' : '#2563EB'}
                    stroke="#E2E8F0"
                    strokeWidth="1"
                  />
                  <text
                    x={cx + 8}
                    y={cy - 4}
                    fill="#E2E8F0"
                    fontSize="11"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {point.pointNo}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Active Distance / Area Measurement Studio Bar (below map so canvas never shifts during drawing) */}
      {viewMode === 'gis-map' ? (
        <SurveyMeasurementBar
          measureMode={measureMode}
          summary={measurementSummary}
          onUndo={handleUndoMeasureVertex}
          onClear={handleClearMeasurement}
          onSaveAsLayer={() => void handleSaveMeasurementLayer()}
          onExit={() => setMeasureMode('off')}
        />
      ) : null}

      {/* Always-visible Parse / Import Status Feedback */}
      {importFeedback ? (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 border px-2.5 py-1.5 rounded-[4px] text-[11px] ${
            importFeedback.tone === 'err'
              ? 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
              : importFeedback.tone === 'warn'
              ? 'border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]'
              : 'border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
          }`}
        >
          <span>{importFeedback.text}</span>
          <button
            type="button"
            aria-label="Dismiss GeoJSON import status"
            onClick={() => setImportFeedback(null)}
            className="p-0.5 cursor-pointer shrink-0"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : null}

      {/* Imported GeoJSON Overlay Layers Manager */}
      {viewMode === 'gis-map' && importedLayers.length > 0 ? (
        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/70 rounded-[4px] p-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <FileUp className="h-3 w-3 text-[var(--cep-vector)]" />
              Imported GeoJSON Overlays ({importedLayers.length})
            </span>
            <CommandButton variant="ghost" size="sm" onClick={() => void handleClearOverlays()}>
              <Trash2 className="h-3 w-3" />
              Clear All
            </CommandButton>
          </div>
          <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
            {importedLayers.map((layer) => (
              <div
                key={layer.id}
                className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border-subtle)] bg-[var(--cep-surface)] px-2 py-1 rounded-[3px] text-[11px]"
              >
                <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label={`Toggle layer ${layer.fileName}`}
                    checked={layer.visible}
                    onChange={() => void handleToggleLayerVisibility(layer.id)}
                    className="accent-[var(--cep-vector)] shrink-0"
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0 border border-white/30"
                    style={{ backgroundColor: layer.color }}
                  />
                  <span className="font-medium text-[var(--cep-text)] truncate">
                    {layer.fileName}
                  </span>
                  <span className="font-mono-tech text-[10px] text-[var(--cep-text-muted)] shrink-0">
                    {formatLayerCounts(layer)}
                  </span>
                </label>

                <div className="flex items-center gap-1.5 shrink-0 font-mono-tech text-[10px]">
                  {layer.syncState ? (
                    <StatusPill tone={layer.syncState === 'synced' ? 'ok' : 'warn'}>
                      {layer.syncState === 'synced' ? 'Synced' : 'Pending'}
                    </StatusPill>
                  ) : null}
                  {layer.metrics.totalAreaM2 > 0 ? (
                    <span className="text-[var(--cep-vector)] hidden sm:inline">
                      {layer.metrics.totalAreaM2.toLocaleString()} m²
                    </span>
                  ) : layer.metrics.totalPerimeterM > 0 ? (
                    <span className="text-[var(--cep-vector)] hidden sm:inline">
                      {layer.metrics.totalPerimeterM.toLocaleString()} m
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleFitLayer(layer)}
                    aria-label={`Zoom to ${layer.fileName}`}
                    className="px-1.5 py-0.5 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] hover:border-[var(--cep-vector)] cursor-pointer"
                  >
                    Zoom
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveLayer(layer.id)}
                    aria-label={`Remove layer ${layer.fileName}`}
                    className="p-1 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] hover:border-[var(--cep-err)] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Vector Metrics Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-tech text-[11px]">
        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/60 px-2.5 py-1.5 rounded-[4px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">Vectors</div>
          <div className="text-[var(--cep-text)] tabular-nums">
            {metrics.polygonCount} Poly · {metrics.lineCount} Line · {metrics.pointCount} Pt
          </div>
        </div>
        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/60 px-2.5 py-1.5 rounded-[4px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">Length / Perim.</div>
          <div className="text-[var(--cep-vector)] tabular-nums">
            {metrics.totalPerimeterM > 0 ? `${metrics.totalPerimeterM.toLocaleString()} m` : '—'}
          </div>
        </div>
        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/60 px-2.5 py-1.5 rounded-[4px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">Site Area</div>
          <div className="text-[var(--cep-vector)] tabular-nums">
            {metrics.totalAreaM2 > 0
              ? `${metrics.totalAreaM2.toLocaleString()} m² (${metrics.totalAreaHa.toFixed(2)} ha)`
              : '—'}
          </div>
        </div>
        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/60 px-2.5 py-1.5 rounded-[4px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">Centroid (WGS84)</div>
          <div className="text-[var(--cep-text)] tabular-nums leading-[14px]">
            {metrics.center ? (
              <>
                <div>{metrics.center.lat.toFixed(6)}° N</div>
                <div className="text-[var(--cep-text-muted)]">{metrics.center.lng.toFixed(6)}° E</div>
              </>
            ) : (
              formatCoordsSummary(metrics.center)
            )}
          </div>
        </div>
      </div>

      {/* Selected Vector Feature Inspector */}
      {selectedFeatureInfo ? (
        <div className="flex flex-col gap-1.5 border border-[var(--cep-vector)]/50 bg-[var(--cep-vector-bg)]/30 px-2.5 py-2 rounded-[4px] text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <MapPin className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0" />
              <span className="font-medium text-[var(--cep-text)] truncate">
                {selectedFeatureInfo.name}
              </span>
              <span className="font-mono-tech text-[var(--cep-text-muted)]">
                [{selectedFeatureInfo.geometryType}]
              </span>
              {selectedFeatureInfo.layerName ? (
                <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] font-mono-tech text-[10px] text-[var(--cep-text)]">
                  {selectedFeatureInfo.layerName}
                </span>
              ) : null}
              {typeof selectedFeatureInfo.properties.areaM2 === 'number' ? (
                <span className="font-mono-tech text-[var(--cep-vector)]">
                  Area: {selectedFeatureInfo.properties.areaM2.toLocaleString()} m²
                </span>
              ) : null}
              {typeof selectedFeatureInfo.properties.perimeterM === 'number' ? (
                <span className="font-mono-tech text-[var(--cep-text-muted)]">
                  Perim: {selectedFeatureInfo.properties.perimeterM.toLocaleString()} m
                </span>
              ) : null}
              {typeof selectedFeatureInfo.properties.lengthM === 'number' ? (
                <span className="font-mono-tech text-[var(--cep-vector)]">
                  Length: {selectedFeatureInfo.properties.lengthM.toLocaleString()} m
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setSelectedFeatureInfo(null)}
              className="text-[11px] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>

          {selectedExtraProperties.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[var(--cep-border-subtle)] font-mono-tech text-[10px]">
              {selectedExtraProperties.map(([k, v]) => (
                <span
                  key={k}
                  className="px-1.5 py-0.5 rounded-[3px] bg-[var(--cep-canvas)]/80 border border-[var(--cep-border-subtle)] text-[var(--cep-text-muted)]"
                >
                  <span className="text-[var(--cep-text)]">{k}:</span> {String(v)}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Inverse Baseline Strip */}
      {inverseLine ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)]/60 px-2.5 py-1.5 rounded-[4px] font-mono-tech text-[11px]">
          <span className="text-[var(--cep-text-muted)] flex items-center gap-1">
            <Ruler className="h-3 w-3 text-[var(--cep-vector)]" />
            Baseline {inverseLine.from.pointNo} → {inverseLine.to.pointNo}:
          </span>
          <span className="text-[var(--cep-vector)] tabular-nums">
            HD = {inverseLine.geometry.horizontalDistanceM.toLocaleString()} m · Az ={' '}
            {inverseLine.geometry.azimuthDeg}° · ΔRL = {inverseLine.geometry.elevationDiffM} m
          </span>
          <div className="flex items-center gap-1">
            <select
              aria-label="Baseline start point"
              value={inverseLine.from.id}
              onChange={(e) => setFromPointId(e.target.value)}
              className="h-6 px-1 text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
            >
              {filteredPoints.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.pointNo}
                </option>
              ))}
            </select>
            <span>→</span>
            <select
              aria-label="Baseline end point"
              value={inverseLine.to.id}
              onChange={(e) => setToPointId(e.target.value)}
              className="h-6 px-1 text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
            >
              {filteredPoints.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.pointNo}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <div className="text-[11px] text-[var(--cep-text-muted)]">
          Add at least 2 control points to compute planar baseline distance, azimuth bearing, and slope grade.
        </div>
      )}
    </div>
  );
}
