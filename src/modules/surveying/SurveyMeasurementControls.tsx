import React, { useState } from 'react';
import { BookmarkPlus, Check, Pentagon, Ruler, Trash2, Undo2 } from 'lucide-react';
import { CommandButton, StatusPill } from '../../components/ui/TechnicalPrimitives';
import type {
  MapMeasureMode,
  MeasurementSummary,
} from '../../engineering/geospatial';

export function SurveyMeasurementBar({
  measureMode,
  summary,
  onUndo,
  onClear,
  onSaveAsLayer,
  onExit,
}: {
  measureMode: MapMeasureMode;
  summary: MeasurementSummary | null;
  onUndo: () => void;
  onClear: () => void;
  onSaveAsLayer: () => void;
  onExit: () => void;
}) {
  const [unitSystem, setUnitSystem] = useState<'SI' | 'IMP'>('SI');

  if (measureMode === 'off' && (!summary || summary.vertexCount === 0)) {
    return null;
  }

  const effectiveMode = measureMode === 'off' ? summary?.mode ?? 'distance' : measureMode;
  const isArea = effectiveMode === 'area';
  const lastSeg =
    summary && summary.segments.length > 0
      ? summary.segments[summary.segments.length - 1]
      : null;

  return (
    <div
      data-testid="map-measurement-bar"
      className="border border-[var(--cep-vector)]/60 bg-[var(--cep-canvas)]/90 rounded-[4px] p-2.5 space-y-2 min-w-0 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <StatusPill tone={isArea ? 'ok' : 'warn'}>
            <span className="inline-flex items-center gap-1">
              {isArea ? <Pentagon className="h-3 w-3" /> : <Ruler className="h-3 w-3" />}
              {isArea ? 'Area Polygon Tool' : 'Distance Polyline Tool'}
            </span>
          </StatusPill>
          <span className="text-[11px] text-[var(--cep-text-muted)]">
            {measureMode !== 'off'
              ? isArea
                ? 'Click 3+ points on the local vector canvas to enclose an area. Use Undo or Clear to refine.'
                : 'Click 2+ points on the local vector canvas to trace segments. Use Undo or Clear to refine.'
              : 'Measurement paused — resume drawing, save to map, or clear.'}
          </span>
        </div>

        <div className="inline-flex rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setUnitSystem('SI')}
            className={`px-1.5 py-0.5 text-[10px] font-mono-tech rounded-[2px] cursor-pointer ${
              unitSystem === 'SI'
                ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                : 'text-[var(--cep-text-muted)]'
            }`}
          >
            SI (m / ha)
          </button>
          <button
            type="button"
            onClick={() => setUnitSystem('IMP')}
            className={`px-1.5 py-0.5 text-[10px] font-mono-tech rounded-[2px] cursor-pointer ${
              unitSystem === 'IMP'
                ? 'bg-[var(--cep-surface-elevated)] text-[var(--cep-vector)]'
                : 'text-[var(--cep-text-muted)]'
            }`}
          >
            Imperial (ft / ac)
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <CommandButton
            variant="secondary"
            size="sm"
            onClick={onUndo}
            disabled={!summary || summary.vertexCount === 0}
            aria-label="Undo last measurement vertex"
          >
            <Undo2 className="h-3 w-3" />
            Undo
          </CommandButton>

          <CommandButton
            variant="primary"
            size="sm"
            onClick={onSaveAsLayer}
            disabled={!summary || !summary.isValidShape}
          >
            <BookmarkPlus className="h-3 w-3" />
            Save to Map
          </CommandButton>

          <CommandButton
            variant="ghost"
            size="sm"
            onClick={onClear}
            disabled={!summary || summary.vertexCount === 0}
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </CommandButton>

          {measureMode !== 'off' ? (
            <CommandButton variant="secondary" size="sm" onClick={onExit}>
              <Check className="h-3 w-3" />
              Done
            </CommandButton>
          ) : null}
        </div>
      </div>

      {/* Live Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-tech text-[11px]">
        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-surface)] px-2 py-1.5 rounded-[3px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">Vertices</div>
          <div className="text-[var(--cep-text)] tabular-nums">
            {summary?.vertexCount ?? 0} pt{summary && summary.vertexCount !== 1 ? 's' : ''}
          </div>
        </div>

        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-surface)] px-2 py-1.5 rounded-[3px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">
            {isArea ? 'Perimeter' : 'Total Distance'}
          </div>
          <div className="text-[var(--cep-vector)] tabular-nums">
            {summary && summary.totalDistanceM > 0
              ? unitSystem === 'SI'
                ? summary.totalDistanceM >= 1000
                  ? `${summary.totalDistanceM.toLocaleString()} m (${summary.totalDistanceKm.toFixed(3)} km)`
                  : `${summary.totalDistanceM.toLocaleString()} m`
                : `${summary.totalDistanceFt.toLocaleString()} ft`
              : '—'}
          </div>
        </div>

        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-surface)] px-2 py-1.5 rounded-[3px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">
            {isArea ? 'Enclosed Area' : 'Last Segment'}
          </div>
          <div className="text-[var(--cep-vector)] tabular-nums">
            {isArea ? (
              summary && summary.areaM2 > 0 ? (
                unitSystem === 'SI' ? (
                  `${summary.areaM2.toLocaleString()} m² (${summary.areaHa.toFixed(3)} ha)`
                ) : (
                  `${summary.areaSqFt.toLocaleString()} ft² (${summary.areaAcres.toFixed(3)} ac)`
                )
              ) : (
                'Need 3+ pts'
              )
            ) : lastSeg ? (
              `${
                unitSystem === 'SI'
                  ? `${lastSeg.distanceM.toLocaleString()} m`
                  : `${(lastSeg.distanceM * 3.28084).toFixed(1)} ft`
              } · ${lastSeg.bearingDeg}°`
            ) : (
              '—'
            )}
          </div>
        </div>

        <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-surface)] px-2 py-1.5 rounded-[3px]">
          <div className="text-[10px] text-[var(--cep-text-muted)] uppercase">
            {isArea ? 'Acres / Hectares' : 'Centroid (WGS84)'}
          </div>
          <div className="text-[var(--cep-text)] tabular-nums truncate">
            {isArea
              ? summary && summary.areaM2 > 0
                ? `${summary.areaAcres.toFixed(3)} ac · ${summary.areaHa.toFixed(3)} ha`
                : '—'
              : summary?.centroid
              ? `${summary.centroid.lat.toFixed(5)}°, ${summary.centroid.lng.toFixed(5)}°`
              : '—'}
          </div>
        </div>
      </div>

      {/* Per-Segment Breakdown */}
      {summary && summary.segments.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--cep-border-subtle)] font-mono-tech text-[10px]">
          <span className="text-[var(--cep-text-muted)] uppercase mr-1">Segments:</span>
          {summary.segments.map((seg, idx) => (
            <span
              key={`seg-${idx}`}
              className="px-1.5 py-0.5 rounded-[3px] bg-[var(--cep-surface)] border border-[var(--cep-border-subtle)] text-[var(--cep-text)] tabular-nums"
            >
              P{seg.fromIndex + 1}→P{seg.toIndex + 1}:{' '}
              {unitSystem === 'SI'
                ? `${seg.distanceM.toLocaleString()} m`
                : `${(seg.distanceM * 3.28084).toFixed(1)} ft`}{' '}
              <span className="text-[var(--cep-text-muted)]">({seg.bearingDeg}°)</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
