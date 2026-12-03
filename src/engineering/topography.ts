export interface TopoPoint {
  id: string;
  x: number; // Easting (m)
  y: number; // Northing (m)
  z: number; // Elevation RL (m)
  code?: string;
}

export interface TopoGridCell {
  row: number;
  col: number;
  cx: number;
  cy: number;
  zAvg: number;
  cutDepthM: number;
  fillDepthM: number;
  volumeCutM3: number;
  volumeFillM3: number;
}

export interface TopoEvaluationResult {
  ok: boolean;
  errors: string[];
  points: TopoPoint[];
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    meanZ: number;
    areaM2: number;
  } | null;
  gridCols: number;
  gridRows: number;
  gridZ: number[][];
  cells: TopoGridCell[];
  cutVolumeM3: number;
  fillVolumeM3: number;
  netVolumeM3: number; // positive = net cut
  contourLevels: number[];
}

export function parseTopoCsvText(rawText: string): {
  points: TopoPoint[];
  rejectedLines: number;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const points: TopoPoint[] = [];
  let rejectedLines = 0;

  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(/[,\t;\s]+/).filter(Boolean);
    if (parts.length < 3) {
      rejectedLines += 1;
      continue;
    }

    // Support either (PointNo, E, N, Z, Code?) or (E, N, Z, Code?)
    const p0 = Number(parts[0]);
    const p1 = Number(parts[1]);
    const p2 = Number(parts[2]);

    if (Number.isFinite(p0) && Number.isFinite(p1) && Number.isFinite(p2)) {
      points.push({
        id: `P-${points.length + 1}`,
        x: p0,
        y: p1,
        z: p2,
        code: parts[3] ?? 'TOPO',
      });
      continue;
    }

    const p3 = Number(parts[3]);
    if (parts.length >= 4 && Number.isFinite(p1) && Number.isFinite(p2) && Number.isFinite(p3)) {
      points.push({
        id: parts[0],
        x: p1,
        y: p2,
        z: p3,
        code: parts[4] ?? 'TOPO',
      });
      continue;
    }

    // Skip likely header row without counting as malformed data if it's line 0
    if (i === 0 && /east|north|elev|x|y|z/i.test(lines[i])) {
      continue;
    }
    rejectedLines += 1;
  }

  return { points, rejectedLines };
}

export function evaluateTopoSurfaceAndEarthworks(params: {
  points: TopoPoint[];
  designElevationM: number;
  gridCols?: number;
  gridRows?: number;
}): TopoEvaluationResult {
  const errors: string[] = [];
  const pts = params.points.filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
  );
  if (pts.length < 3) {
    errors.push('At least 3 valid XYZ topographic points are required to build a DTM surface.');
  }
  if (!Number.isFinite(params.designElevationM)) {
    errors.push('Target design formation elevation (RL) must be a finite number.');
  }
  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      points: pts,
      bounds: null,
      gridCols: 0,
      gridRows: 0,
      gridZ: [],
      cells: [],
      cutVolumeM3: 0,
      fillVolumeM3: 0,
      netVolumeM3: 0,
      contourLevels: [],
    };
  }

  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const zs = pts.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const meanZ = zs.reduce((s, v) => s + v, 0) / zs.length;

  const gridCols = Math.min(20, Math.max(4, Math.trunc(params.gridCols ?? 8)));
  const gridRows = Math.min(20, Math.max(4, Math.trunc(params.gridRows ?? 8)));

  // Inverse Distance Weighting (IDW, power=2) interpolation at (gridRows + 1) x (gridCols + 1) nodes
  const idw = (qx: number, qy: number): number => {
    let num = 0;
    let den = 0;
    for (const p of pts) {
      const dx = qx - p.x;
      const dy = qy - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1e-6) return p.z;
      const w = 1 / d2;
      num += w * p.z;
      den += w;
    }
    return den > 0 ? num / den : meanZ;
  };

  const gridZ: number[][] = [];
  for (let r = 0; r <= gridRows; r++) {
    const rowVals: number[] = [];
    const y = minY + (r / gridRows) * spanY;
    for (let c = 0; c <= gridCols; c++) {
      const x = minX + (c / gridCols) * spanX;
      rowVals.push(Math.round(idw(x, y) * 1000) / 1000);
    }
    gridZ.push(rowVals);
  }

  const cellWidth = spanX / gridCols;
  const cellHeight = spanY / gridRows;
  const cellArea = cellWidth * cellHeight;

  const cells: TopoGridCell[] = [];
  let cutVolumeM3 = 0;
  let fillVolumeM3 = 0;

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const zAvg = (gridZ[r][c] + gridZ[r][c + 1] + gridZ[r + 1][c] + gridZ[r + 1][c + 1]) / 4;
      const diff = zAvg - params.designElevationM;
      const cutDepthM = diff > 0 ? diff : 0;
      const fillDepthM = diff < 0 ? Math.abs(diff) : 0;
      const volumeCutM3 = cutDepthM * cellArea;
      const volumeFillM3 = fillDepthM * cellArea;
      cutVolumeM3 += volumeCutM3;
      fillVolumeM3 += volumeFillM3;
      cells.push({
        row: r,
        col: c,
        cx: minX + (c + 0.5) * cellWidth,
        cy: minY + (r + 0.5) * cellHeight,
        zAvg: Math.round(zAvg * 1000) / 1000,
        cutDepthM: Math.round(cutDepthM * 1000) / 1000,
        fillDepthM: Math.round(fillDepthM * 1000) / 1000,
        volumeCutM3: Math.round(volumeCutM3 * 100) / 100,
        volumeFillM3: Math.round(volumeFillM3 * 100) / 100,
      });
    }
  }

  const zRange = Math.max(maxZ - minZ, 0.2);
  const contourLevels = [1, 2, 3, 4].map(
    (k) => Math.round((minZ + (k / 5) * zRange) * 100) / 100
  );

  return {
    ok: true,
    errors: [],
    points: pts,
    bounds: {
      minX: Math.round(minX * 1000) / 1000,
      maxX: Math.round(maxX * 1000) / 1000,
      minY: Math.round(minY * 1000) / 1000,
      maxY: Math.round(maxY * 1000) / 1000,
      minZ: Math.round(minZ * 1000) / 1000,
      maxZ: Math.round(maxZ * 1000) / 1000,
      meanZ: Math.round(meanZ * 1000) / 1000,
      areaM2: Math.round(spanX * spanY * 100) / 100,
    },
    gridCols,
    gridRows,
    gridZ,
    cells,
    cutVolumeM3: Math.round(cutVolumeM3 * 100) / 100,
    fillVolumeM3: Math.round(fillVolumeM3 * 100) / 100,
    netVolumeM3: Math.round((cutVolumeM3 - fillVolumeM3) * 100) / 100,
    contourLevels,
  };
}

export function generateLandXmlSurface(surfaceName: string, points: TopoPoint[]): string {
  const safeName = surfaceName.replace(/[<>&"']/g, '');
  const pointXml = points
    .map(
      (p, idx) =>
        `        <P id="${idx + 1}">${p.y.toFixed(3)} ${p.x.toFixed(3)} ${p.z.toFixed(3)}</P>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<LandXML version="1.2" xmlns="http://www.landxml.org/schema/LandXML-1.2">
  <Units><Metric linearUnit="meter" areaUnit="squareMeter" volumeUnit="cubicMeter" /></Units>
  <Surfaces>
    <Surface name="${safeName}">
      <Definition surfType="TIN">
        <Pnts>
${pointXml}
        </Pnts>
      </Definition>
    </Surface>
  </Surfaces>
</LandXML>`;
}

export function generateTopoPointsDxf(points: TopoPoint[]): string {
  const entities = points
    .map(
      (p) => `0
POINT
8
TOPO_PTS
10
${p.x.toFixed(3)}
20
${p.y.toFixed(3)}
30
${p.z.toFixed(3)}
0
TEXT
8
TOPO_LABELS
10
${(p.x + 0.5).toFixed(3)}
20
${(p.y + 0.5).toFixed(3)}
30
${p.z.toFixed(3)}
40
0.6
1
${p.id} (${p.z.toFixed(2)})`
    )
    .join('\n');

  return `0\nSECTION\n2\nENTITIES\n${entities}\n0\nENDSEC\n0\nEOF\n`;
}

export const SAMPLE_TOPO_CSV = `BM-01,734200.0,3765100.0,342.40,BM
TOPO-02,734225.0,3765100.0,341.85,GR
TOPO-03,734250.0,3765100.0,340.90,GR
TOPO-04,734200.0,3765125.0,341.95,GR
TOPO-05,734225.0,3765125.0,341.10,GR
TOPO-06,734250.0,3765125.0,339.80,LOW
TOPO-07,734200.0,3765150.0,341.30,GR
TOPO-08,734225.0,3765150.0,340.40,GR
TOPO-09,734250.0,3765150.0,339.25,LOW
TOPO-10,734212.5,3765112.5,342.65,HIGH
TOPO-11,734237.5,3765137.5,339.95,GR`;
