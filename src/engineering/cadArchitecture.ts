export interface RoomBlock {
  id: string;
  label: string;
  layer: string;
  xM: number;
  yM: number;
  widthM: number;
  heightM: number;
  doors: number;
  windows: number;
}

export interface FloorPlanSummary {
  totalRooms: number;
  netFloorAreaM2: number;
  footprintWidthM: number;
  footprintHeightM: number;
  perimeterM: number;
  wallVolumeM3: number;
  totalDoors: number;
  totalWindows: number;
  doorSchedule: Array<{ mark: string; room: string; sizeMm: string; qty: number }>;
  windowSchedule: Array<{ mark: string; room: string; sizeMm: string; qty: number }>;
}

export function summarizeFloorPlan(
  rooms: RoomBlock[],
  wallHeightM = 3.2,
  wallThicknessMm = 230
): FloorPlanSummary {
  if (rooms.length === 0) {
    return {
      totalRooms: 0,
      netFloorAreaM2: 0,
      footprintWidthM: 0,
      footprintHeightM: 0,
      perimeterM: 0,
      wallVolumeM3: 0,
      totalDoors: 0,
      totalWindows: 0,
      doorSchedule: [],
      windowSchedule: [],
    };
  }

  let netFloorAreaM2 = 0;
  let perimeterM = 0;
  let totalDoors = 0;
  let totalWindows = 0;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const doorSchedule: FloorPlanSummary['doorSchedule'] = [];
  const windowSchedule: FloorPlanSummary['windowSchedule'] = [];

  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    const w = Math.max(0.5, r.widthM);
    const h = Math.max(0.5, r.heightM);
    netFloorAreaM2 += w * h;
    perimeterM += 2 * (w + h);
    totalDoors += Math.max(0, Math.trunc(r.doors));
    totalWindows += Math.max(0, Math.trunc(r.windows));
    minX = Math.min(minX, r.xM);
    maxX = Math.max(maxX, r.xM + w);
    minY = Math.min(minY, r.yM);
    maxY = Math.max(maxY, r.yM + h);

    if (r.doors > 0) {
      doorSchedule.push({
        mark: `D${i + 1}`,
        room: r.label,
        sizeMm: r.label.toLowerCase().includes('bath') || r.label.toLowerCase().includes('wc')
          ? '800 × 2100'
          : '1000 × 2150',
        qty: Math.trunc(r.doors),
      });
    }
    if (r.windows > 0) {
      windowSchedule.push({
        mark: `W${i + 1}`,
        room: r.label,
        sizeMm: r.label.toLowerCase().includes('bath') ? '600 × 900' : '1500 × 1350',
        qty: Math.trunc(r.windows),
      });
    }
  }

  // Approximate masonry wall volume deducting 15% openings
  const wallVolGross = perimeterM * Math.max(2.2, wallHeightM) * (Math.max(100, wallThicknessMm) / 1000);
  const wallVolumeM3 = wallVolGross * 0.85;

  return {
    totalRooms: rooms.length,
    netFloorAreaM2: Math.round(netFloorAreaM2 * 100) / 100,
    footprintWidthM: Math.round((maxX - minX) * 100) / 100,
    footprintHeightM: Math.round((maxY - minY) * 100) / 100,
    perimeterM: Math.round(perimeterM * 100) / 100,
    wallVolumeM3: Math.round(wallVolumeM3 * 100) / 100,
    totalDoors,
    totalWindows,
    doorSchedule,
    windowSchedule,
  };
}

export function generateFloorPlanDxf(rooms: RoomBlock[]): string {
  const blocks = rooms
    .map((r) => {
      const x1 = r.xM;
      const y1 = r.yM;
      const x2 = r.xM + r.widthM;
      const y2 = r.yM + r.heightM;
      const segs = [
        [x1, y1, x2, y1],
        [x2, y1, x2, y2],
        [x2, y2, x1, y2],
        [x1, y2, x1, y1],
      ]
        .map(
          ([ax, ay, bx, by]) =>
            `0\nLINE\n8\n${r.layer || 'A-WALL'}\n10\n${ax.toFixed(3)}\n20\n${ay.toFixed(3)}\n11\n${bx.toFixed(3)}\n21\n${by.toFixed(3)}`
        )
        .join('\n');

      const label = `0\nTEXT\n8\nA-ANNO\n10\n${(x1 + 0.3).toFixed(3)}\n20\n${(y1 + r.heightM / 2).toFixed(3)}\n40\n0.35\n1\n${r.label} (${(r.widthM * r.heightM).toFixed(1)} m2)`;
      return `${segs}\n${label}`;
    })
    .join('\n');

  return `0\nSECTION\n2\nENTITIES\n${blocks}\n0\nENDSEC\n0\nEOF\n`;
}

export interface CadExchangeSummary {
  format: 'DXF' | 'LANDXML' | 'CSV' | 'UNKNOWN';
  layerCount: number;
  entityCount: number;
  layers: Array<{ name: string; count: number }>;
  entityTypes: Record<string, number>;
  sampleNotes: string;
}

export function parseCadExchangeText(rawText: string): CadExchangeSummary {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      format: 'UNKNOWN',
      layerCount: 0,
      entityCount: 0,
      layers: [],
      entityTypes: {},
      sampleNotes: 'Empty CAD exchange payload.',
    };
  }

  if (/<\s*LandXML/i.test(trimmed) || /<\s*Surface/i.test(trimmed)) {
    const pMatches = trimmed.match(/<P\b/gi) ?? [];
    const fMatches = trimmed.match(/<F\b/gi) ?? [];
    const surfMatches = trimmed.match(/<Surface\b/gi) ?? [];
    return {
      format: 'LANDXML',
      layerCount: Math.max(1, surfMatches.length),
      entityCount: pMatches.length + fMatches.length,
      layers: [{ name: 'TIN-SURFACE', count: pMatches.length + fMatches.length }],
      entityTypes: {
        POINT_P: pMatches.length,
        TIN_FACE_F: fMatches.length,
        SURFACE: surfMatches.length,
      },
      sampleNotes: `Parsed LandXML 1.2 (${surfMatches.length} surface(s), ${pMatches.length} vertices, ${fMatches.length} faces).`,
    };
  }

  // DXF ASCII parser
  if (/SECTION/i.test(trimmed) && (/ENTITIES/i.test(trimmed) || /\n0\n/.test(trimmed))) {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim());
    const entityTypes: Record<string, number> = {};
    const layerMap = new Map<string, number>();
    let totalEntities = 0;

    for (let i = 0; i < lines.length - 1; i++) {
      if (lines[i] === '0') {
        const type = lines[i + 1]?.toUpperCase() || '';
        if (
          ['LINE', 'LWPOLYLINE', 'POLYLINE', 'CIRCLE', 'ARC', 'TEXT', 'MTEXT', 'POINT', 'INSERT', '3DFACE'].includes(
            type
          )
        ) {
          totalEntities += 1;
          entityTypes[type] = (entityTypes[type] ?? 0) + 1;

          // Scan ahead up to 16 lines for group code 8 (Layer)
          let layerName = '0';
          for (let j = i + 2; j < Math.min(lines.length - 1, i + 24); j += 2) {
            if (lines[j] === '0') break;
            if (lines[j] === '8' && lines[j + 1]) {
              layerName = lines[j + 1];
              break;
            }
          }
          layerMap.set(layerName, (layerMap.get(layerName) ?? 0) + 1);
        }
      }
    }

    const layers = Array.from(layerMap.entries()).map(([name, count]) => ({ name, count }));
    return {
      format: 'DXF',
      layerCount: layers.length,
      entityCount: totalEntities,
      layers,
      entityTypes,
      sampleNotes: `Parsed ASCII DXF: ${totalEntities} geometric entity/entities across ${layers.length} layer(s).`,
    };
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return {
    format: 'CSV',
    layerCount: 1,
    entityCount: lines.length,
    layers: [{ name: 'CSV-SCHEDULE', count: lines.length }],
    entityTypes: { ROW: lines.length },
    sampleNotes: `Parsed delimited engineering table (${lines.length} rows).`,
  };
}

export const DEFAULT_FLOOR_PLAN_ROOMS: RoomBlock[] = [
  { id: 'rm-1', label: 'Reception & Waiting Lobby', layer: 'A-WALL-CORE', xM: 0, yM: 0, widthM: 6.0, heightM: 4.5, doors: 2, windows: 2 },
  { id: 'rm-2', label: 'Diagnostic Imaging Lab', layer: 'A-WALL-CORE', xM: 6.0, yM: 0, widthM: 5.5, heightM: 4.5, doors: 1, windows: 1 },
  { id: 'rm-3', label: 'Central Corridor', layer: 'A-WALL-PART', xM: 0, yM: 4.5, widthM: 11.5, heightM: 2.2, doors: 2, windows: 0 },
  { id: 'rm-4', label: 'Consultation Suite A', layer: 'A-WALL-PART', xM: 0, yM: 6.7, widthM: 4.0, heightM: 4.0, doors: 1, windows: 1 },
  { id: 'rm-5', label: 'Consultation Suite B', layer: 'A-WALL-PART', xM: 4.0, yM: 6.7, widthM: 4.0, heightM: 4.0, doors: 1, windows: 1 },
  { id: 'rm-6', label: 'MEP & Utility Core', layer: 'A-WALL-MEP', xM: 8.0, yM: 6.7, widthM: 3.5, heightM: 4.0, doors: 1, windows: 1 },
];
