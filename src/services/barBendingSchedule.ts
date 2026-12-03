export type RebarDiameterMm = 8 | 10 | 12 | 16 | 20 | 25 | 32;

export type BbsShapeCode = 'straight' | 'l_bar' | 'u_bar' | 'stirrup_135';

export interface BbsItemInput {
  id: string;
  barMark: string;
  member: string;
  shape: BbsShapeCode;
  diameterMm: RebarDiameterMm;
  dimAMm: number; // Main length / clear width for stirrup
  dimBMm: number; // Leg / hook / clear depth for stirrup
  count: number;
  coverMm?: number; // Used for closed stirrups when dimensions are outer concrete section
}

export interface BbsComputedItem extends BbsItemInput {
  unitWeightKgPerM: number;
  cutLengthMm: number;
  totalLengthM: number;
  totalWeightKg: number;
  stockBars12m: number;
  formulaSummary: string;
}

export interface BbsDiameterSubtotal {
  diameterMm: RebarDiameterMm;
  totalLengthM: number;
  totalWeightKg: number;
  stockBars12m: number;
}

export interface BbsScheduleSummary {
  items: BbsComputedItem[];
  byDiameter: BbsDiameterSubtotal[];
  grandTotalLengthM: number;
  grandTotalWeightKg: number;
  grandTotalTonnes: number;
  totalStockBars12m: number;
}

export const REBAR_DIAMETERS_MM: RebarDiameterMm[] = [8, 10, 12, 16, 20, 25, 32];

export const BBS_SHAPE_SPECS: Record<
  BbsShapeCode,
  {
    code: string;
    label: string;
    dimALabel: string;
    dimBLabel: string;
    usesDimB: boolean;
    usesCover: boolean;
  }
> = {
  straight: {
    code: 'S-00',
    label: 'Straight Main Bar',
    dimALabel: 'Bar Length A (mm)',
    dimBLabel: 'Lap / Dev. Add B (mm)',
    usesDimB: true,
    usesCover: false,
  },
  l_bar: {
    code: 'S-11',
    label: '90° L-Bar (Starter / Dowel)',
    dimALabel: 'Main Leg A (mm)',
    dimBLabel: '90° Bend Leg B (mm)',
    usesDimB: true,
    usesCover: false,
  },
  u_bar: {
    code: 'S-21',
    label: 'U-Bar / Cap Hairpin',
    dimALabel: 'Web Width A (mm)',
    dimBLabel: 'Each Side Leg B (mm)',
    usesDimB: true,
    usesCover: false,
  },
  stirrup_135: {
    code: 'S-51',
    label: '135° Closed Seismic Stirrup',
    dimALabel: 'Width A (mm)',
    dimBLabel: 'Depth B (mm)',
    usesDimB: true,
    usesCover: true,
  },
};

function roundTo(val: number, decimals = 2): number {
  if (!Number.isFinite(val)) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Exact rebar unit mass in kg/m using steel density 7,850 kg/m³:
 * w = (pi/4) * d² * 7850 / 1e6 ≈ d² / 162.197
 */
export function rebarUnitWeightKgPerM(diameterMm: RebarDiameterMm): number {
  const areaM2 = (Math.PI * (diameterMm / 1000) ** 2) / 4;
  return roundTo(areaM2 * 7850, 3);
}

/**
 * Computes cutting length (mm), total length (m), tonnage (kg), and 12m stock bars
 * for a single Bar Bending Schedule line item (BS 8666 / IS 2502 / ACI 315 bend deductions).
 */
export function computeBbsLineItem(input: BbsItemInput): BbsComputedItem {
  const d = input.diameterMm;
  const a = Math.max(0, Number(input.dimAMm) || 0);
  const b = Math.max(0, Number(input.dimBMm) || 0);
  const count = Math.max(1, Math.round(Number(input.count) || 1));
  const cover = Math.max(0, Number(input.coverMm) || 0);

  let cutLengthMm = 0;
  let formulaSummary = '';

  switch (input.shape) {
    case 'straight': {
      cutLengthMm = a + b;
      formulaSummary = b > 0 ? `A (${a}) + Lap/Dev B (${b})` : `A (${a})`;
      break;
    }
    case 'l_bar': {
      // One 90° bend deduction = 2d
      cutLengthMm = Math.max(d * 4, a + b - 2 * d);
      formulaSummary = `A (${a}) + B (${b}) − 2d (${2 * d})`;
      break;
    }
    case 'u_bar': {
      // Two 90° bend deductions = 4d
      cutLengthMm = Math.max(d * 6, a + 2 * b - 4 * d);
      formulaSummary = `A (${a}) + 2B (${2 * b}) − 4d (${4 * d})`;
      break;
    }
    case 'stirrup_135': {
      // Inner center-to-center loop dimensions from outer concrete dimensions A, B and clear cover
      const innerA = Math.max(d * 4, a - 2 * cover - d);
      const innerB = Math.max(d * 4, b - 2 * cover - d);
      // Two 135° seismic hooks (10d each = 20d), minus three 90° bends (3×2d = 6d) and two 135° bends (2×3d = 6d)
      const hooks = 2 * 10 * d;
      const deductions = 3 * 2 * d + 2 * 3 * d;
      cutLengthMm = Math.max(d * 12, 2 * (innerA + innerB) + hooks - deductions);
      formulaSummary = `2(${Math.round(innerA)}+${Math.round(innerB)}) + 2×10d − 12d`;
      break;
    }
  }

  cutLengthMm = Math.round(cutLengthMm);
  const unitWeight = rebarUnitWeightKgPerM(d);
  const totalLengthM = roundTo((cutLengthMm * count) / 1000, 2);
  const totalWeightKg = roundTo(totalLengthM * unitWeight, 2);
  const stockBars12m = Math.ceil(totalLengthM / 12);

  return {
    ...input,
    count,
    unitWeightKgPerM: unitWeight,
    cutLengthMm,
    totalLengthM,
    totalWeightKg,
    stockBars12m,
    formulaSummary,
  };
}

export function summarizeBbsSchedule(inputs: BbsItemInput[]): BbsScheduleSummary {
  const items = inputs.map(computeBbsLineItem);
  const map = new Map<RebarDiameterMm, BbsDiameterSubtotal>();

  for (const item of items) {
    const existing = map.get(item.diameterMm);
    if (existing) {
      existing.totalLengthM = roundTo(existing.totalLengthM + item.totalLengthM, 2);
      existing.totalWeightKg = roundTo(existing.totalWeightKg + item.totalWeightKg, 2);
      existing.stockBars12m = Math.ceil(existing.totalLengthM / 12);
    } else {
      map.set(item.diameterMm, {
        diameterMm: item.diameterMm,
        totalLengthM: item.totalLengthM,
        totalWeightKg: item.totalWeightKg,
        stockBars12m: Math.ceil(item.totalLengthM / 12),
      });
    }
  }

  const byDiameter = Array.from(map.values()).sort((a, b) => a.diameterMm - b.diameterMm);
  const grandTotalLengthM = roundTo(
    items.reduce((sum, item) => sum + item.totalLengthM, 0),
    2
  );
  const grandTotalWeightKg = roundTo(
    items.reduce((sum, item) => sum + item.totalWeightKg, 0),
    2
  );
  const grandTotalTonnes = roundTo(grandTotalWeightKg / 1000, 3);
  const totalStockBars12m = byDiameter.reduce((sum, row) => sum + row.stockBars12m, 0);

  return {
    items,
    byDiameter,
    grandTotalLengthM,
    grandTotalWeightKg,
    grandTotalTonnes,
    totalStockBars12m,
  };
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[=+@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildBbsScheduleCsv(summary: BbsScheduleSummary, projectCode: string): string {
  const headers = [
    'Project Code',
    'Bar Mark',
    'Member',
    'Shape Code',
    'Shape',
    'Dia (mm)',
    'Dim A (mm)',
    'Dim B (mm)',
    'Cover (mm)',
    'No. of Bars',
    'Cut Length (mm)',
    'Total Length (m)',
    'Unit Wt (kg/m)',
    'Total Weight (kg)',
    '12m Stock Bars',
  ];

  const rows: string[][] = [headers];
  for (const item of summary.items) {
    const spec = BBS_SHAPE_SPECS[item.shape];
    rows.push([
      projectCode,
      item.barMark,
      item.member,
      spec.code,
      spec.label,
      String(item.diameterMm),
      String(item.dimAMm),
      String(item.dimBMm),
      String(item.coverMm ?? 0),
      String(item.count),
      String(item.cutLengthMm),
      item.totalLengthM.toFixed(2),
      item.unitWeightKgPerM.toFixed(3),
      item.totalWeightKg.toFixed(2),
      String(item.stockBars12m),
    ]);
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function createDefaultBbsSeedItems(): BbsItemInput[] {
  return [
    {
      id: 'bbs-1',
      barMark: 'BM-01',
      member: 'Pier Cap Main Bottom',
      shape: 'u_bar',
      diameterMm: 25,
      dimAMm: 4200,
      dimBMm: 650,
      count: 14,
      coverMm: 50,
    },
    {
      id: 'bbs-2',
      barMark: 'BM-02',
      member: 'Column Starter Dowels',
      shape: 'l_bar',
      diameterMm: 20,
      dimAMm: 3600,
      dimBMm: 450,
      count: 16,
      coverMm: 40,
    },
    {
      id: 'bbs-3',
      barMark: 'BM-03',
      member: 'Pier Column Seismic Ties',
      shape: 'stirrup_135',
      diameterMm: 10,
      dimAMm: 600,
      dimBMm: 600,
      count: 32,
      coverMm: 40,
    },
  ];
}
