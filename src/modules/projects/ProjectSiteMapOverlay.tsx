import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Download,
  ExternalLink,
  LocateFixed,
  MapPin,
  Maximize2,
  Navigation,
  Ruler,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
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
  type ProjectedSitePin,
} from '../../services/projectSiteMap';
import type { BOQItemRecord, ProjectRecord, TaskRecord } from '../../types/domain';

interface ProjectSiteMapOverlayProps {
  open: boolean;
  projects: ProjectRecord[];
  boqItems: BOQItemRecord[];
  tasks: TaskRecord[];
  activeProjectId: string | null;
  onClose: () => void;
  onSelectProject: (projectId: string) => void;
  onPinProjectCoordinates: (
    projectId: string,
    coords: {
      lat: number;
      lng: number;
      accuracyM?: number;
      source?: 'geolocation' | 'manual' | 'gazetteer';
    }
  ) => Promise<ProjectRecord>;
}

interface UserGeoFix {
  lat: number;
  lng: number;
  accuracyM: number;
  capturedAt: string;
}

function statusTokenColor(
  status: ProjectRecord['status'],
  palette: { vector: string; ok: string; warn: string; muted: string }
): string {
  switch (status) {
    case 'Active':
      return palette.vector;
    case 'Completed':
      return palette.ok;
    case 'On Hold':
    case 'Planning':
      return palette.warn;
    default:
      return palette.muted;
  }
}

export function ProjectSiteMapOverlay({
  open,
  projects,
  boqItems,
  tasks,
  activeProjectId,
  onClose,
  onSelectProject,
  onPinProjectCoordinates,
}: ProjectSiteMapOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    moved: boolean;
  } | null>(null);

  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 760,
    height: 440,
  });
  const [zoom, setZoom] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    activeProjectId ?? projects[0]?.id ?? null
  );
  const [userFix, setUserFix] = useState<UserGeoFix | null>(null);
  const [geoBusy, setGeoBusy] = useState<boolean>(false);
  const [pinningBusy, setPinningBusy] = useState<boolean>(false);
  const [interactionMode, setInteractionMode] = useState<'inspect' | 'measure' | 'drop_pin'>('inspect');
  const [measurePoints, setMeasurePoints] = useState<
    Array<{ lat: number; lng: number; label: string }>
  >([]);
  const [geoMessage, setGeoMessage] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  // Keep canvas dimensions responsive via ResizeObserver whenever overlay is open
  useEffect(() => {
    if (!open) return;
    const node = containerRef.current;
    if (!node) return;

    const measure = () => {
      const rect = node.getBoundingClientRect();
      const nextW = Math.max(280, Math.floor(rect.width));
      const nextH = Math.max(260, Math.floor(rect.height));
      setCanvasSize((prev) =>
        prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
      );
    };

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }

    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);

  // Close overlay cleanly on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const effectiveSelectedId = useMemo(() => {
    if (selectedProjectId && projects.some((p) => p.id === selectedProjectId)) {
      return selectedProjectId;
    }
    if (activeProjectId && projects.some((p) => p.id === activeProjectId)) {
      return activeProjectId;
    }
    return projects[0]?.id ?? null;
  }, [selectedProjectId, activeProjectId, projects]);

  const layout = useMemo(
    () =>
      buildSiteMapLayout({
        projects,
        userLocation: userFix,
        width: canvasSize.width,
        height: canvasSize.height,
        zoom,
        panOffsetPx: panOffset,
      }),
    [projects, userFix, canvasSize.width, canvasSize.height, zoom, panOffset]
  );

  const selectedPin: ProjectedSitePin | null = useMemo(
    () => layout.pins.find((p) => p.projectId === effectiveSelectedId) ?? layout.pins[0] ?? null,
    [layout.pins, effectiveSelectedId]
  );

  const selectedMetrics = useMemo(() => {
    if (!selectedPin) return { boqCount: 0, taskCount: 0, criticalTaskCount: 0 };
    const boqCount = boqItems.filter((b) => b.projectId === selectedPin.projectId).length;
    const linkedTasks = tasks.filter((t) => t.projectId === selectedPin.projectId);
    const criticalTaskCount = linkedTasks.filter(
      (t) => t.priority === 'Critical' || t.status === 'Delayed'
    ).length;
    return { boqCount, taskCount: linkedTasks.length, criticalTaskCount };
  }, [selectedPin, boqItems, tasks]);

  // Request live GPS coordinates from the browser's Geolocation API
  const requestBrowserGeolocation = useCallback((): Promise<UserGeoFix> => {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(new Error('Browser Geolocation API is unavailable in this environment.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 25,
            capturedAt: new Date().toISOString(),
          });
        },
        (err) => {
          if (err.code === 1) {
            reject(
              new Error(
                'Location permission was denied. Enable browser location access to capture GPS coordinates.'
              )
            );
          } else if (err.code === 2) {
            reject(new Error('GPS position is currently unavailable from the device sensor.'));
          } else if (err.code === 3) {
            reject(new Error('Geolocation request timed out. Try again with clear sky reception.'));
          } else {
            reject(new Error(err.message || 'Unable to acquire browser geolocation fix.'));
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  }, []);

  const handleLocateMe = useCallback(async () => {
    setGeoBusy(true);
    setGeoMessage(null);
    try {
      const fix = await requestBrowserGeolocation();
      setUserFix(fix);
      setZoom(1);
      setPanOffset({ x: 0, y: 0 });
      const accLabel = fix.accuracyM > 0 ? ` (±${Math.round(fix.accuracyM)}m)` : '';
      setGeoMessage({
        tone: 'ok',
        text: `GPS fix acquired: ${formatLatLng(fix.lat, fix.lng)}${accLabel}`,
      });
    } catch (err) {
      setGeoMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to determine current location.',
      });
    } finally {
      setGeoBusy(false);
    }
  }, [requestBrowserGeolocation]);

  const handlePinSelectedToGps = useCallback(async () => {
    if (!selectedPin) return;
    setPinningBusy(true);
    setGeoMessage(null);
    try {
      const fix = userFix ?? (await requestBrowserGeolocation());
      setUserFix(fix);
      await onPinProjectCoordinates(selectedPin.projectId, {
        lat: fix.lat,
        lng: fix.lng,
        accuracyM: fix.accuracyM,
        source: 'geolocation',
      });
      setZoom(1);
      setPanOffset({ x: 0, y: 0 });
      setGeoMessage({
        tone: 'ok',
        text: `Pinned ${selectedPin.code} to GPS ${formatLatLng(fix.lat, fix.lng)} and saved to IndexedDB.`,
      });
    } catch (err) {
      setGeoMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to pin site to GPS coordinates.',
      });
    } finally {
      setPinningBusy(false);
    }
  }, [onPinProjectCoordinates, requestBrowserGeolocation, selectedPin, userFix]);

  const handleExportGeoJson = useCallback(() => {
    if (layout.pins.length === 0) return;
    const geoJson = buildSiteMapGeoJson(layout.pins);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `CEP-SITE-MAP-${stamp}.geojson`;
    const blob = new Blob([geoJson], { type: 'application/geo+json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setGeoMessage({
      tone: 'ok',
      text: `Exported ${filename} (${layout.pins.length} WGS84 features for QGIS / AutoCAD Map 3D)`,
    });
  }, [layout.pins]);

  const measurementSummary = useMemo(() => {
    if (measurePoints.length < 2) return null;
    const [p1, p2] = measurePoints;
    const distanceKm = haversineDistanceKm(p1.lat, p1.lng, p2.lat, p2.lng);
    const azimuthDeg = geodesicBearingDeg(p1.lat, p1.lng, p2.lat, p2.lng);
    const quadrant = formatQuadrantBearing(azimuthDeg);
    return { p1, p2, distanceKm, azimuthDeg, quadrant };
  }, [measurePoints]);

  // Render crisp high-DPI 2D engineering site canvas
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(layout.width * dpr);
    canvas.height = Math.round(layout.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(document.documentElement);
    const readVar = (name: string, fallback: string) =>
      styles.getPropertyValue(name).trim() || fallback;

    const palette = {
      bg: readVar('--cep-bg', '#0b0e14'),
      surface: readVar('--cep-surface', '#111622'),
      border: readVar('--cep-border', '#243045'),
      borderSubtle: readVar('--cep-border-subtle', '#1b2436'),
      text: readVar('--cep-text', '#e6edf7'),
      textSecondary: readVar('--cep-text-secondary', '#b8c4d9'),
      muted: readVar('--cep-text-muted', '#7c8ba6'),
      vector: readVar('--cep-vector', '#38bdf8'),
      ok: readVar('--cep-ok', '#34d399'),
      warn: readVar('--cep-warn', '#f59e0b'),
      err: readVar('--cep-err', '#f87171'),
    };

    // 1. Engineering Drafting Backdrop
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, layout.width, layout.height);

    // Subtle CAD dot matrix
    ctx.fillStyle = palette.border;
    ctx.globalAlpha = 0.25;
    for (let x = 24; x < layout.width; x += 28) {
      for (let y = 24; y < layout.height; y += 28) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.globalAlpha = 1;

    // 2. WGS84 Graticule Lines & Labels
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    for (const line of layout.gridLines) {
      ctx.strokeStyle = palette.borderSubtle;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (line.axis === 'lng') {
        ctx.moveTo(line.posPx + 0.5, 0);
        ctx.lineTo(line.posPx + 0.5, layout.height);
        ctx.stroke();
        ctx.fillStyle = palette.muted;
        ctx.textAlign = 'center';
        ctx.fillText(line.label, line.posPx, 13);
      } else {
        ctx.moveTo(0, line.posPx + 0.5);
        ctx.lineTo(layout.width, line.posPx + 0.5);
        ctx.stroke();
        ctx.fillStyle = palette.muted;
        ctx.textAlign = 'left';
        ctx.fillText(line.label, 8, line.posPx - 4);
      }
    }

    // 3. Subtle site corridor link lines & topographic range rings
    for (const pin of layout.pins) {
      const pinColor = statusTokenColor(pin.status, palette);
      ctx.save();
      ctx.strokeStyle = pinColor;
      ctx.globalAlpha = pin.projectId === selectedPin?.projectId ? 0.24 : 0.09;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(pin.x, pin.y, pin.projectId === selectedPin?.projectId ? 28 : 18, 0, Math.PI * 2);
      ctx.stroke();
      if (pin.projectId === selectedPin?.projectId) {
        ctx.beginPath();
        ctx.arc(pin.x, pin.y, 44, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Geodesic range vector from live GPS fix to selected site
    if (layout.userFix && selectedPin) {
      ctx.save();
      ctx.strokeStyle = palette.ok;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(layout.userFix.x, layout.userFix.y);
      ctx.lineTo(selectedPin.x, selectedPin.y);
      ctx.stroke();
      ctx.setLineDash([]);

      const pixelSep = Math.hypot(selectedPin.x - layout.userFix.x, selectedPin.y - layout.userFix.y);
      if (selectedPin.distanceFromUserKm !== null && pixelSep >= 56) {
        const midX = (layout.userFix.x + selectedPin.x) / 2;
        const midY = (layout.userFix.y + selectedPin.y) / 2;
        const distText = formatDistanceKm(selectedPin.distanceFromUserKm);
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        const metrics = ctx.measureText(distText);
        const padX = 5;
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.ok;
        ctx.lineWidth = 1;
        ctx.fillRect(midX - metrics.width / 2 - padX, midY - 10, metrics.width + padX * 2, 16);
        ctx.strokeRect(midX - metrics.width / 2 - padX, midY - 10, metrics.width + padX * 2, 16);
        ctx.fillStyle = palette.ok;
        ctx.textAlign = 'center';
        ctx.fillText(distText, midX, midY + 1.5);
      }
      ctx.restore();
    }

    // 5. Live Browser Geolocation User Reticle
    if (layout.userFix) {
      const { x, y, accuracyRadiusPx } = layout.userFix;
      ctx.save();
      ctx.fillStyle = palette.ok;
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.arc(x, y, accuracyRadiusPx, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = palette.ok;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(x, y, accuracyRadiusPx, 0, Math.PI * 2);
      ctx.stroke();

      // Crosshair lines
      ctx.beginPath();
      ctx.moveTo(x - 10, y);
      ctx.lineTo(x + 10, y);
      ctx.moveTo(x, y - 10);
      ctx.lineTo(x, y + 10);
      ctx.stroke();

      // Center GPS dot
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.ok;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = palette.bg;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = palette.ok;
      ctx.textAlign = 'center';
      ctx.fillText('YOU (GPS)', x, y + 19);
      ctx.restore();
    }

    // 6. Project Site Pins
    for (const pin of layout.pins) {
      const isSelected = pin.projectId === selectedPin?.projectId;
      const pinColor = statusTokenColor(pin.status, palette);

      ctx.save();
      // Selection halo
      if (isSelected) {
        ctx.strokeStyle = pinColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pin.x, pin.y, 13, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Pin teardrop / survey beacon
      ctx.fillStyle = pinColor;
      ctx.beginPath();
      ctx.arc(pin.x, pin.y, isSelected ? 7.5 : 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = palette.bg;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner survey core dot
      ctx.fillStyle = palette.bg;
      ctx.beginPath();
      ctx.arc(pin.x, pin.y, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Crisp code tag box next to pin
      ctx.font = `${isSelected ? '700' : '500'} 10.5px "JetBrains Mono", ui-monospace, monospace`;
      const label = pin.code;
      const textWidth = ctx.measureText(label).width;
      const boxW = textWidth + 10;
      const boxH = 18;
      const placeLeft = pin.x + 14 + boxW > layout.width - 10;
      const boxX = placeLeft ? pin.x - 12 - boxW : pin.x + 12;
      const boxY = Math.max(20, Math.min(layout.height - 40, pin.y - boxH / 2));

      ctx.fillStyle = palette.surface;
      ctx.strokeStyle = isSelected ? pinColor : palette.border;
      ctx.lineWidth = isSelected ? 1.5 : 1;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isSelected ? palette.text : palette.textSecondary;
      ctx.textAlign = 'left';
      ctx.fillText(label, boxX + 5, boxY + 12.5);
      ctx.restore();
    }

    // 6b. Point-to-Point Engineering Survey Measure Baseline (Distance + True North Azimuth)
    if (measurePoints.length > 0) {
      const toCanvas = (pt: { lat: number; lng: number }) => ({
        x:
          layout.bounds.originX +
          (pt.lng - layout.bounds.centerLng) * layout.bounds.pixelsPerDegreeLng,
        y:
          layout.bounds.originY -
          (pt.lat - layout.bounds.centerLat) * layout.bounds.pixelsPerDegreeLat,
      });
      const cPts = measurePoints.map(toCanvas);
      ctx.save();
      if (cPts.length === 2 && measurementSummary) {
        ctx.strokeStyle = palette.warn;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(cPts[0].x, cPts[0].y);
        ctx.lineTo(cPts[1].x, cPts[1].y);
        ctx.stroke();
        ctx.setLineDash([]);

        const midX = (cPts[0].x + cPts[1].x) / 2;
        const midY = (cPts[0].y + cPts[1].y) / 2;
        const text = `${formatDistanceKm(measurementSummary.distanceKm)} · ${measurementSummary.quadrant}`;
        ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
        const w = ctx.measureText(text).width + 12;
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.warn;
        ctx.lineWidth = 1.25;
        ctx.fillRect(midX - w / 2, midY - 11, w, 18);
        ctx.strokeRect(midX - w / 2, midY - 11, w, 18);
        ctx.fillStyle = palette.warn;
        ctx.textAlign = 'center';
        ctx.fillText(text, midX, midY + 1.5);
      }
      for (const cp of cPts) {
        ctx.fillStyle = palette.warn;
        ctx.beginPath();
        ctx.arc(cp.x, cp.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = palette.bg;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. North Arrow (top-right)
    const naX = layout.width - 28;
    const naY = 38;
    ctx.save();
    ctx.strokeStyle = palette.muted;
    ctx.fillStyle = palette.vector;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(naX, naY - 12);
    ctx.lineTo(naX + 5, naY + 4);
    ctx.lineTo(naX, naY);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(naX, naY - 12);
    ctx.lineTo(naX - 5, naY + 4);
    ctx.lineTo(naX, naY);
    ctx.closePath();
    ctx.stroke();
    ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = palette.textSecondary;
    ctx.textAlign = 'center';
    ctx.fillText('N', naX, naY - 16);
    ctx.restore();

    // 8. Engineering Scale Bar (bottom-left)
    const sbX = 16;
    const sbY = layout.height - 16;
    ctx.save();
    ctx.strokeStyle = palette.textSecondary;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sbX, sbY - 4);
    ctx.lineTo(sbX, sbY);
    ctx.lineTo(sbX + layout.scaleBarPx, sbY);
    ctx.lineTo(sbX + layout.scaleBarPx, sbY - 4);
    ctx.stroke();
    ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = palette.textSecondary;
    ctx.textAlign = 'left';
    ctx.fillText(layout.scaleBarLabel, sbX + 2, sbY - 6);
    ctx.restore();
  }, [open, layout, selectedPin, measurePoints, measurementSummary]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originPanX: panOffset.x,
      originPanY: panOffset.y,
      moved: false,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
    }
    if (drag.moved) {
      setPanOffset({ x: drag.originPanX + dx, y: drag.originPanY + dy });
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (drag?.moved) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = findHitSitePin(layout.pins, x, y, 26);

    if (interactionMode === 'drop_pin' && selectedPin) {
      const geo = canvasPointToLatLng(layout.bounds, x, y);
      setPinningBusy(true);
      void onPinProjectCoordinates(selectedPin.projectId, {
        lat: geo.lat,
        lng: geo.lng,
        source: 'manual',
      })
        .then(() => {
          setInteractionMode('inspect');
          setGeoMessage({
            tone: 'ok',
            text: `Manually placed ${selectedPin.code} at ${formatLatLng(geo.lat, geo.lng)} and saved.`,
          });
        })
        .catch((err) => {
          setGeoMessage({
            tone: 'err',
            text: err instanceof Error ? err.message : 'Failed to drop pin.',
          });
        })
        .finally(() => setPinningBusy(false));
      return;
    }

    if (interactionMode === 'measure') {
      const target = hit
        ? { lat: hit.lat, lng: hit.lng, label: hit.code }
        : { ...canvasPointToLatLng(layout.bounds, x, y), label: 'Canvas Point' };
      setMeasurePoints((prev) => (prev.length >= 2 ? [target] : [...prev, target]));
      return;
    }

    if (hit) {
      setSelectedProjectId(hit.projectId);
    }
  };

  const handlePinButtonActivate = (pin: ProjectedSitePin) => {
    if (interactionMode === 'measure') {
      const target = { lat: pin.lat, lng: pin.lng, label: pin.code };
      setMeasurePoints((prev) => (prev.length >= 2 ? [target] : [...prev, target]));
      return;
    }
    setSelectedProjectId(pin.projectId);
  };

  if (!open) return null;

  return (
    <div
      data-testid="project-site-map-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="2D Project Site Map Overlay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-6xl max-h-[92vh] flex flex-col border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
        style={{ boxShadow: 'var(--cep-shadow-card)' }}
      >
        {/* Overlay Header Toolbar */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3.5 py-2">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="h-4 w-4 text-[var(--cep-vector)] shrink-0" />
              <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="font-display text-[13.5px] font-bold tracking-[-0.01em] text-[var(--cep-text)] whitespace-nowrap">
                  2D Engineering Site Map
                </h2>
                <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)] whitespace-nowrap">
                  {layout.pins.length} pinned {layout.pins.length === 1 ? 'site' : 'sites'} · WGS84 Canvas
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close 2D Site Map overlay"
              onClick={onClose}
              className="sm:hidden inline-flex items-center justify-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-1 text-[var(--cep-text-muted)] hover:border-[var(--cep-err)] hover:text-[var(--cep-err)] cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="site-map-locate-btn"
              disabled={geoBusy}
              onClick={() => void handleLocateMe()}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              {geoBusy ? 'Locating…' : 'Locate Me (GPS)'}
            </button>

            <button
              type="button"
              data-testid="site-map-pin-gps-btn"
              disabled={pinningBusy || !selectedPin}
              onClick={() => void handlePinSelectedToGps()}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-ok)] hover:text-[var(--cep-ok)] whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {pinningBusy
                ? 'Pinning…'
                : selectedPin
                ? `Pin ${selectedPin.code} Here`
                : 'Pin Site Here'}
            </button>

            <button
              type="button"
              data-testid="site-map-measure-btn"
              aria-pressed={interactionMode === 'measure'}
              onClick={() => {
                setMeasurePoints([]);
                setInteractionMode((m) => (m === 'measure' ? 'inspect' : 'measure'));
              }}
              className={`inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                interactionMode === 'measure'
                  ? 'border-[var(--cep-warn-border)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]'
                  : 'border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-warn)] hover:text-[var(--cep-warn)]'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" />
              Measure
            </button>

            <button
              type="button"
              data-testid="site-map-drop-pin-btn"
              aria-pressed={interactionMode === 'drop_pin'}
              disabled={!selectedPin || pinningBusy}
              onClick={() => setInteractionMode((m) => (m === 'drop_pin' ? 'inspect' : 'drop_pin'))}
              className={`inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors disabled:opacity-40 ${
                interactionMode === 'drop_pin'
                  ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                  : 'border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              Drop Pin
            </button>

            <button
              type="button"
              data-testid="site-map-export-geojson-btn"
              disabled={layout.pins.length === 0}
              onClick={handleExportGeoJson}
              title="Export all project sites as RFC-7946 GeoJSON for QGIS, ArcGIS, or AutoCAD Map 3D"
              className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 py-1 text-[11px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              GeoJSON
            </button>

            <div className="inline-flex items-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-0.5">
              <button
                type="button"
                aria-label="Zoom in site map"
                onClick={() => setZoom((z) => Math.min(6, Math.round((z * 1.35) * 100) / 100))}
                className="p-1 text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Zoom out site map"
                onClick={() => setZoom((z) => Math.max(0.6, Math.round((z / 1.35) * 100) / 100))}
                className="p-1 text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Reset site map view"
                onClick={() => {
                  setZoom(1);
                  setPanOffset({ x: 0, y: 0 });
                }}
                className="p-1 text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              data-testid="close-site-map-btn"
              aria-label="Close 2D Site Map overlay"
              onClick={onClose}
              className="hidden sm:inline-flex items-center justify-center rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-1 text-[var(--cep-text-muted)] hover:border-[var(--cep-err)] hover:text-[var(--cep-err)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Geolocation Status Bar */}
        {geoMessage ? (
          <div
            role={geoMessage.tone === 'err' ? 'alert' : 'status'}
            data-testid="site-map-geo-status"
            className={`px-3.5 py-1.5 border-b font-mono-tech text-[11px] ${
              geoMessage.tone === 'err'
                ? 'border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
                : 'border-[var(--cep-ok-border)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
            }`}
          >
            {geoMessage.text}
          </div>
        ) : null}

        {/* Interactive Mode / Survey Measurement Banner */}
        {interactionMode === 'measure' || interactionMode === 'drop_pin' ? (
          <div
            data-testid="site-map-measure-readout"
            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-1.5 border-b border-[var(--cep-warn-border)] bg-[var(--cep-warn-bg)] font-mono-tech text-[11px] text-[var(--cep-warn)]"
          >
            {interactionMode === 'drop_pin' ? (
              <span>
                Drop Pin Mode: Click anywhere on the 2D canvas to reposition{' '}
                <strong>{selectedPin?.code}</strong> manually.
              </span>
            ) : measurementSummary ? (
              <span>
                Survey Baseline ({measurementSummary.p1.label} → {measurementSummary.p2.label}):{' '}
                <strong>{formatDistanceKm(measurementSummary.distanceKm)}</strong> · Azimuth{' '}
                <strong>{measurementSummary.azimuthDeg.toFixed(1)}°</strong> (
                {measurementSummary.quadrant})
              </span>
            ) : (
              <span>
                Measure Mode:{' '}
                {measurePoints.length === 0
                  ? 'Tap or click the first site pin (or point) to begin baseline.'
                  : `Origin set at ${measurePoints[0].label} — tap a second site pin to compute geodesic distance & bearing.`}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setMeasurePoints([]);
                setInteractionMode('inspect');
              }}
              className="underline text-[10.5px] cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : null}

        {/* Main Split Workspace: Responsive 2D Canvas + Quick Site Summary Panel */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left 8 Cols: Responsive 2D Canvas Stage */}
          <div className="lg:col-span-8 flex flex-col min-h-[300px] sm:min-h-[380px] lg:min-h-[460px] border-b lg:border-b-0 lg:border-r border-[var(--cep-border)]">
            <div
              ref={containerRef}
              className="relative flex-1 w-full min-h-[290px] sm:min-h-[360px] overflow-hidden select-none"
            >
              <canvas
                ref={canvasRef}
                data-testid="site-map-canvas"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                className={`block w-full h-full touch-none ${
                  interactionMode === 'inspect'
                    ? 'cursor-grab active:cursor-grabbing'
                    : 'cursor-crosshair'
                }`}
              />

              {/* Accessible Interactive Pin Hit Targets Positioned Over Canvas Pins */}
              {layout.pins.map((pin) => {
                const isSelected = pin.projectId === selectedPin?.projectId;
                const isVisible =
                  pin.x >= -12 &&
                  pin.x <= layout.width + 12 &&
                  pin.y >= -12 &&
                  pin.y <= layout.height + 12;
                if (!isVisible) return null;
                return (
                  <button
                    key={pin.projectId}
                    type="button"
                    data-testid={`site-map-pin-${pin.code}`}
                    aria-label={`Select project site ${pin.code}: ${pin.name}`}
                    aria-pressed={isSelected}
                    onClick={() => handlePinButtonActivate(pin)}
                    style={{ left: `${pin.x}px`, top: `${pin.y}px` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cep-vector)] cursor-pointer"
                  />
                );
              })}

              {/* Legend Strip (bottom-right of canvas) */}
              <div className="pointer-events-none absolute right-2.5 bottom-2.5 flex flex-wrap items-center gap-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)]/90 px-2.5 py-1 text-[10px] font-mono-tech text-[var(--cep-text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[var(--cep-vector)]" />
                  Active
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[var(--cep-warn)]" />
                  Planning
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[var(--cep-ok)]" />
                  Completed / GPS
                </span>
              </div>
            </div>

            {/* Compact Site Pin Quick Selector Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto border-t border-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)] px-3 py-1.5">
              <span className="label-caps text-[var(--cep-text-muted)] shrink-0 mr-1">Sites:</span>
              {layout.pins.map((pin) => {
                const isSelected = pin.projectId === selectedPin?.projectId;
                return (
                  <button
                    key={`chip-${pin.projectId}`}
                    type="button"
                    data-testid={`site-map-chip-${pin.code}`}
                    onClick={() => setSelectedProjectId(pin.projectId)}
                    className={`inline-flex items-center gap-1 rounded-[3px] border px-2 py-0.5 font-mono-tech text-[10.5px] whitespace-nowrap cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                        : 'border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)]'
                    }`}
                  >
                    <MapPin className="h-3 w-3" />
                    {pin.code}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right 4 Cols: Tapped Pin Quick Summary Panel */}
          <div
            data-testid="site-map-summary-card"
            className="lg:col-span-4 flex flex-col justify-between bg-[var(--cep-surface)] p-3.5 space-y-3 lg:overflow-y-auto"
          >
            {selectedPin ? (
              <>
                <div className="space-y-3">
                  <div className="border-b border-[var(--cep-border-subtle)] pb-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        data-testid="site-map-summary-code"
                        className="font-mono-tech text-[12px] font-bold text-[var(--cep-vector)]"
                      >
                        {selectedPin.code}
                      </span>
                      <span
                        className="font-mono-tech text-[11px] font-semibold"
                        style={{
                          color:
                            selectedPin.status === 'Completed'
                              ? 'var(--cep-ok)'
                              : selectedPin.status === 'Active'
                              ? 'var(--cep-vector)'
                              : 'var(--cep-warn)',
                        }}
                      >
                        {selectedPin.status}
                      </span>
                    </div>
                    <h3
                      data-testid="site-map-summary-name"
                      className="mt-1 text-[13.5px] font-semibold leading-snug text-[var(--cep-text)]"
                    >
                      {selectedPin.name}
                    </h3>
                    <p className="mt-0.5 text-[11.5px] text-[var(--cep-text-muted)]">
                      {selectedPin.clientName}
                    </p>
                  </div>

                  {/* Site Coordinates & GPS Telemetry */}
                  <div className="rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="label-caps text-[var(--cep-text-muted)]">Site Coordinates</span>
                      <span
                        data-testid="site-map-coord-source"
                        className="font-mono-tech text-[10px] text-[var(--cep-vector)]"
                      >
                        {selectedPin.source === 'geolocation'
                          ? 'GPS Pinned'
                          : selectedPin.source === 'manual'
                          ? 'Manual Coords'
                          : 'Regional Gazetteer'}
                      </span>
                    </div>
                    <div
                      data-testid="site-map-summary-coords"
                      className="font-mono-tech text-[12px] font-semibold tabular-nums text-[var(--cep-text)]"
                    >
                      {formatLatLng(selectedPin.lat, selectedPin.lng)}
                    </div>
                    <div className="text-[11px] text-[var(--cep-text-secondary)]">
                      {selectedPin.location}
                    </div>
                    {selectedPin.distanceFromUserKm !== null ? (
                      <div
                        data-testid="site-map-distance-from-user"
                        className="flex items-center gap-1.5 pt-1 border-t border-[var(--cep-border-subtle)] font-mono-tech text-[11px] text-[var(--cep-ok)]"
                      >
                        <Navigation className="h-3 w-3" />
                        {formatDistanceKm(selectedPin.distanceFromUserKm)} from your GPS location
                      </div>
                    ) : null}
                  </div>

                  {/* Key Commercial & Engineering Progress Metrics */}
                  <div className="grid grid-cols-2 border border-[var(--cep-border)] rounded-[4px] bg-[var(--cep-surface-alt)] overflow-hidden">
                    <div className="p-2 border-r border-b border-[var(--cep-border-subtle)]">
                      <div className="label-caps text-[var(--cep-text-muted)]">Contract Value</div>
                      <div className="mt-0.5 font-mono-tech text-[13px] font-bold tabular-nums text-[var(--cep-text)]">
                        {formatCompactCurrency(selectedPin.contractAmount, selectedPin.currency)}
                      </div>
                    </div>
                    <div className="p-2 border-b border-[var(--cep-border-subtle)]">
                      <div className="label-caps text-[var(--cep-text-muted)]">Budget Cap</div>
                      <div className="mt-0.5 font-mono-tech text-[13px] font-bold tabular-nums text-[var(--cep-text)]">
                        {formatCompactCurrency(selectedPin.budget, selectedPin.currency)}
                      </div>
                    </div>
                    <div className="p-2 border-r border-[var(--cep-border-subtle)]">
                      <div className="label-caps text-[var(--cep-text-muted)]">BOQ / Tasks</div>
                      <div className="mt-0.5 font-mono-tech text-[12px] font-semibold tabular-nums text-[var(--cep-text)]">
                        {selectedMetrics.boqCount} BOQ · {selectedMetrics.taskCount} CPM
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="label-caps text-[var(--cep-text-muted)]">Design Code</div>
                      <div className="mt-0.5 font-mono-tech text-[11.5px] font-semibold text-[var(--cep-text)] truncate">
                        {selectedPin.designCode}
                      </div>
                    </div>
                  </div>

                  {/* Progress Meter */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--cep-text-muted)]">Physical Completion</span>
                      <span className="font-mono-tech font-semibold tabular-nums text-[var(--cep-text)]">
                        {selectedPin.progress.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-[2px] bg-[var(--cep-surface-elevated)] overflow-hidden">
                      <div
                        style={{ width: `${Math.min(100, Math.max(0, selectedPin.progress))}%` }}
                        className="h-full bg-[var(--cep-vector)] rounded-[2px]"
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono-tech text-[10.5px] tabular-nums text-[var(--cep-text-muted)]">
                      <span>{selectedPin.startDate}</span>
                      <span>→ {selectedPin.completionDate}</span>
                    </div>
                  </div>
                </div>

                {/* Quick Summary Action Buttons */}
                <div className="flex flex-col gap-1.5 pt-2 border-t border-[var(--cep-border-subtle)]">
                  <button
                    type="button"
                    data-testid="site-map-focus-project-btn"
                    onClick={() => {
                      onSelectProject(selectedPin.projectId);
                      onClose();
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open {selectedPin.code} Workspace
                  </button>
                  <button
                    type="button"
                    disabled={pinningBusy}
                    onClick={() => void handlePinSelectedToGps()}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-ok)] hover:text-[var(--cep-ok)] cursor-pointer disabled:opacity-40"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    Pin Site to Current GPS Location
                  </button>
                </div>
              </>
            ) : (
              <div className="py-10 text-center text-[12px] text-[var(--cep-text-muted)]">
                No project sites available to plot. Create a project to pin it on the 2D Site Map.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
