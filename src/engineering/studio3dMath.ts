export type Studio3DPresetId = 'frame' | 'bridge' | 'topo' | 'truss';
export type Studio3DCameraPresetId = 'iso' | 'plan' | 'front' | 'side' | 'low';
export type Studio3DLightingId = 'studio' | 'daylight' | 'golden' | 'blueprint';

export type StructuralMaterialGrade =
  | 'C35/45 RCC'
  | 'C40/50 High-Strength Concrete'
  | 'ASTM A992 Structural Steel'
  | 'Asphalt Wearing Course'
  | 'Compacted Engineered Soil'
  | 'Elastomeric Neoprene / Hardware'
  | 'Tempered Architectural Glazing';

export interface Studio3DPartMeta {
  id: string;
  name: string;
  category: 'Foundation' | 'Substructure' | 'Superstructure' | 'Envelope & Safety' | 'Earthworks';
  materialGrade: StructuralMaterialGrade;
  densityKgM3: number;
  dimensionsM: [number, number, number];
  volumeM3: number;
  massTonnes: number;
  baseY: number;
  explodeWeight: number;
}

export interface Studio3DAssemblyStats {
  partCount: number;
  concreteVolumeM3: number;
  steelMassTonnes: number;
  totalEstimatedMassTonnes: number;
}

export interface Studio3DPoint {
  x: number;
  y: number;
  z: number;
}

export interface Studio3DMeasurement {
  pointA: Studio3DPoint;
  pointB: Studio3DPoint;
  slopeDistanceM: number;
  horizontalDistanceM: number;
  deltaYM: number;
  gradePercent: number;
  inclinationDeg: number;
}

export const MATERIAL_DENSITY_KG_M3: Record<StructuralMaterialGrade, number> = {
  'C35/45 RCC': 2400,
  'C40/50 High-Strength Concrete': 2450,
  'ASTM A992 Structural Steel': 7850,
  'Asphalt Wearing Course': 2300,
  'Compacted Engineered Soil': 1900,
  'Elastomeric Neoprene / Hardware': 1400,
  'Tempered Architectural Glazing': 2500,
};

export function computeBoxPartMetrics(
  dimensionsM: [number, number, number],
  materialGrade: StructuralMaterialGrade,
  fillFactor = 1
): { volumeM3: number; massTonnes: number; densityKgM3: number } {
  const [w, h, d] = dimensionsM;
  const rawVol = Math.max(0, w) * Math.max(0, h) * Math.max(0, d) * Math.max(0.05, Math.min(1, fillFactor));
  const volumeM3 = Math.round(rawVol * 100) / 100;
  const densityKgM3 = MATERIAL_DENSITY_KG_M3[materialGrade];
  const massTonnes = Math.round(((volumeM3 * densityKgM3) / 1000) * 100) / 100;
  return { volumeM3, massTonnes, densityKgM3 };
}

export function summarizeAssemblyStats(parts: Studio3DPartMeta[]): Studio3DAssemblyStats {
  let concreteVolumeM3 = 0;
  let steelMassTonnes = 0;
  let totalEstimatedMassTonnes = 0;

  for (const part of parts) {
    totalEstimatedMassTonnes += part.massTonnes;
    if (
      part.materialGrade === 'C35/45 RCC' ||
      part.materialGrade === 'C40/50 High-Strength Concrete'
    ) {
      concreteVolumeM3 += part.volumeM3;
    } else if (part.materialGrade === 'ASTM A992 Structural Steel') {
      steelMassTonnes += part.massTonnes;
    }
  }

  return {
    partCount: parts.length,
    concreteVolumeM3: Number(concreteVolumeM3.toFixed(1)),
    steelMassTonnes: Number(steelMassTonnes.toFixed(1)),
    totalEstimatedMassTonnes: Number(totalEstimatedMassTonnes.toFixed(1)),
  };
}

export function compute3DPointMeasurement(
  pointA: Studio3DPoint,
  pointB: Studio3DPoint
): Studio3DMeasurement {
  const dx = pointB.x - pointA.x;
  const dy = pointB.y - pointA.y;
  const dz = pointB.z - pointA.z;

  const horizontalDistanceM = Math.hypot(dx, dz);
  const slopeDistanceM = Math.hypot(horizontalDistanceM, dy);
  const gradePercent =
    horizontalDistanceM > 1e-4 ? (dy / horizontalDistanceM) * 100 : dy === 0 ? 0 : dy > 0 ? 999.9 : -999.9;
  const inclinationDeg =
    slopeDistanceM > 1e-5 ? (Math.atan2(dy, horizontalDistanceM) * 180) / Math.PI : 0;

  return {
    pointA: {
      x: Number(pointA.x.toFixed(3)),
      y: Number(pointA.y.toFixed(3)),
      z: Number(pointA.z.toFixed(3)),
    },
    pointB: {
      x: Number(pointB.x.toFixed(3)),
      y: Number(pointB.y.toFixed(3)),
      z: Number(pointB.z.toFixed(3)),
    },
    slopeDistanceM: Number(slopeDistanceM.toFixed(3)),
    horizontalDistanceM: Number(horizontalDistanceM.toFixed(3)),
    deltaYM: Number(dy.toFixed(3)),
    gradePercent: Number(Math.max(-999.9, Math.min(999.9, gradePercent)).toFixed(1)),
    inclinationDeg: Number(inclinationDeg.toFixed(1)),
  };
}
