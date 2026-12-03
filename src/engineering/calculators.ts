export type ConcreteGrade = 'M10' | 'M15' | 'M20' | 'M25' | 'M30' | 'M35';
export type CalculationUnitSystem = 'SI' | 'Imperial';

export interface ConcreteMixSpec {
  grade: ConcreteGrade;
  strengthMpa: number;
  strengthPsi: number;
  ratioCement: number;
  ratioSand: number;
  ratioAggregate: number;
  label: string;
  imperialLabel: string;
  typicalUse: string;
}

export const CONCRETE_MIX_SPECS: Record<ConcreteGrade, ConcreteMixSpec> = {
  M10: {
    grade: 'M10',
    strengthMpa: 10,
    strengthPsi: 1450,
    ratioCement: 1,
    ratioSand: 3,
    ratioAggregate: 6,
    label: 'M10 (1 : 3 : 6)',
    imperialLabel: 'M10 / 1,450 psi (1 : 3 : 6)',
    typicalUse: 'Lean / Blinding Concrete & Bedding',
  },
  M15: {
    grade: 'M15',
    strengthMpa: 15,
    strengthPsi: 2175,
    ratioCement: 1,
    ratioSand: 2,
    ratioAggregate: 4,
    label: 'M15 (1 : 2 : 4)',
    imperialLabel: 'M15 / 2,175 psi (1 : 2 : 4)',
    typicalUse: 'Mass Concrete & Non-Structural Footings',
  },
  M20: {
    grade: 'M20',
    strengthMpa: 20,
    strengthPsi: 2900,
    ratioCement: 1,
    ratioSand: 1.5,
    ratioAggregate: 3,
    label: 'M20 (1 : 1.5 : 3)',
    imperialLabel: 'M20 / 2,900 psi (1 : 1.5 : 3)',
    typicalUse: 'Standard RCC Slabs, Beams & Lintels',
  },
  M25: {
    grade: 'M25',
    strengthMpa: 25,
    strengthPsi: 3625,
    ratioCement: 1,
    ratioSand: 1,
    ratioAggregate: 2,
    label: 'M25 (1 : 1 : 2)',
    imperialLabel: 'M25 / 3,625 psi (1 : 1 : 2)',
    typicalUse: 'Structural Columns, Shear Walls & Foundations',
  },
  M30: {
    grade: 'M30',
    strengthMpa: 30,
    strengthPsi: 4350,
    ratioCement: 1,
    ratioSand: 0.75,
    ratioAggregate: 1.5,
    label: 'M30 (1 : 0.75 : 1.5)',
    imperialLabel: 'M30 / 4,350 psi (1 : 0.75 : 1.5)',
    typicalUse: 'Bridge Pier Caps & Heavy Infrastructure RCC (Verify w/ Lab Mix)',
  },
  M35: {
    grade: 'M35',
    strengthMpa: 35,
    strengthPsi: 5075,
    ratioCement: 1,
    ratioSand: 0.65,
    ratioAggregate: 1.3,
    label: 'M35 (1 : 0.65 : 1.3)',
    imperialLabel: 'M35 / 5,075 psi (1 : 0.65 : 1.3)',
    typicalUse: 'High-Strength Structural & Prestressed Elements (Verify w/ Lab Mix)',
  },
};

export interface ConcreteMixInput {
  unitSystem?: CalculationUnitSystem;
  mode: 'dimensions' | 'volume';
  /** Length in meters (SI) or feet (Imperial) — or pass lengthM / lengthFt explicitly. */
  length?: number;
  width?: number;
  depth?: number;
  /** Direct wet volume in m³ (SI) or cu ft (Imperial). */
  directVolume?: number;
  lengthM?: number;
  widthM?: number;
  depthM?: number;
  directVolumeM3?: number;
  grade: ConcreteGrade;
  waterCementRatio: number;
  wastagePct: number;
}

export interface ConcreteMixResult {
  unitSystem: CalculationUnitSystem;
  wetVolumeM3: number;
  dryVolumeM3: number;
  cementVolumeM3: number;
  cementKg: number;
  cementBagsExact: number;
  cementBagsRounded: number;
  sandVolumeM3: number;
  sandKg: number;
  aggregateVolumeM3: number;
  aggregateKg: number;
  waterLiters: number;
  // Imperial takeoff outputs (ft, cu ft, cu yd, lb, 94 lb US bag, US short ton, US gal)
  wetVolumeCuFt: number;
  wetVolumeCuYd: number;
  dryVolumeCuFt: number;
  dryVolumeCuYd: number;
  cementVolumeCuFt: number;
  cementLb: number;
  cementBags94LbExact: number;
  cementBags94LbRounded: number;
  sandVolumeCuFt: number;
  sandVolumeCuYd: number;
  sandLb: number;
  sandShortTons: number;
  aggregateVolumeCuFt: number;
  aggregateVolumeCuYd: number;
  aggregateLb: number;
  aggregateShortTons: number;
  waterGallons: number;
  dryFactor: number;
  ratioLabel: string;
}

export interface ConcreteMixEvaluation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  assumptions: string[];
  formulaSteps: string[];
  result: ConcreteMixResult | null;
}

const DRY_VOLUME_FACTOR = 1.54;
const CEMENT_DENSITY_KG_M3 = 1440;
const SAND_DENSITY_KG_M3 = 1600;
const AGGREGATE_DENSITY_KG_M3 = 1500;
const CEMENT_BAG_KG = 50;

export const FT_TO_M = 0.3048;
export const CUFT_TO_M3 = 0.028316846592;
export const M3_TO_CUFT = 1 / CUFT_TO_M3;
export const CUFT_PER_CUYD = 27;
export const KG_TO_LB = 1 / 0.45359237;
export const LB_PER_SHORT_TON = 2000;
export const CEMENT_BAG_LB = 94;
export const LITER_TO_US_GAL = 1 / 3.785411784;
export const WATER_LB_PER_US_GAL = 3.785411784 * KG_TO_LB; // 8.345404...
const KG_M3_TO_LB_CUFT = KG_TO_LB * CUFT_TO_M3;
const CEMENT_DENSITY_LB_CUFT = CEMENT_DENSITY_KG_M3 * KG_M3_TO_LB_CUFT; // ~89.90 lb/cu ft
const SAND_DENSITY_LB_CUFT = SAND_DENSITY_KG_M3 * KG_M3_TO_LB_CUFT; // ~99.88 lb/cu ft
const AGGREGATE_DENSITY_LB_CUFT = AGGREGATE_DENSITY_KG_M3 * KG_M3_TO_LB_CUFT; // ~93.64 lb/cu ft

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function calculateConcreteMix(input: ConcreteMixInput): ConcreteMixEvaluation {
  const unitSystem: CalculationUnitSystem = input.unitSystem ?? 'SI';
  const isImperial = unitSystem === 'Imperial';
  const errors: string[] = [];
  const warnings: string[] = [];
  const spec = CONCRETE_MIX_SPECS[input.grade];

  if (!spec) {
    errors.push(`Unsupported concrete grade '${String(input.grade)}'.`);
  }

  let wetVolumeM3 = 0;
  let wetVolumeCuFt = 0;

  if (input.mode === 'volume') {
    const rawVol = Number(input.directVolume ?? input.directVolumeM3);
    const maxVol = isImperial ? 3500000 : 100000;
    const volUnitLabel = isImperial ? 'cu ft' : 'm³';
    if (!Number.isFinite(rawVol) || rawVol <= 0) {
      errors.push(`Direct concrete volume must be greater than 0 ${volUnitLabel}.`);
    } else if (rawVol > maxVol) {
      errors.push(
        `Direct concrete volume exceeds single-pour calculation cap (${maxVol.toLocaleString()} ${volUnitLabel}).`
      );
    } else if (isImperial) {
      wetVolumeCuFt = rawVol;
      wetVolumeM3 = rawVol * CUFT_TO_M3;
    } else {
      wetVolumeM3 = rawVol;
      wetVolumeCuFt = rawVol * M3_TO_CUFT;
    }
  } else {
    const l = Number(input.length ?? input.lengthM);
    const w = Number(input.width ?? input.widthM);
    const d = Number(input.depth ?? input.depthM);
    const lenUnitLabel = isImperial ? 'ft' : 'm';
    if (!Number.isFinite(l) || l <= 0) errors.push(`Length must be greater than 0 ${lenUnitLabel}.`);
    if (!Number.isFinite(w) || w <= 0) errors.push(`Width must be greater than 0 ${lenUnitLabel}.`);
    if (!Number.isFinite(d) || d <= 0) {
      errors.push(`Depth/thickness must be greater than 0 ${lenUnitLabel}.`);
    }
    if (l > 0 && w > 0 && d > 0) {
      if (isImperial) {
        wetVolumeCuFt = l * w * d;
        wetVolumeM3 = wetVolumeCuFt * CUFT_TO_M3;
      } else {
        wetVolumeM3 = l * w * d;
        wetVolumeCuFt = wetVolumeM3 * M3_TO_CUFT;
      }
    }
  }

  const wc = Number(input.waterCementRatio);
  if (!Number.isFinite(wc) || wc < 0.3 || wc > 0.75) {
    errors.push('Water-to-cement ratio (w/c) must be between 0.30 and 0.75.');
  }

  const wastage = Number(input.wastagePct);
  if (!Number.isFinite(wastage) || wastage < 0 || wastage > 25) {
    errors.push('Wastage allowance must be between 0% and 25%.');
  }

  if (errors.length > 0 || !spec) {
    return {
      ok: false,
      errors,
      warnings,
      assumptions: [],
      formulaSteps: [],
      result: null,
    };
  }

  if (wc > 0.55) {
    warnings.push(
      `w/c ratio ${wc.toFixed(2)} exceeds 0.55 durability threshold; verify exposure class and slump target.`
    );
  }
  if (spec.strengthMpa >= 30) {
    warnings.push(
      `${isImperial ? `${spec.grade} (${spec.strengthPsi.toLocaleString()} psi)` : spec.grade} nominal volumetric estimate is for preliminary takeoff only; verify batch weights with a PE-approved trial mix design.`
    );
  }
  if (wastage === 0) {
    warnings.push('0% wastage selected; standard site placement typically includes 3%–5% allowance.');
  }

  const ratioSum = spec.ratioCement + spec.ratioSand + spec.ratioAggregate;

  // SI exact computation
  const dryVolumeM3 = wetVolumeM3 * DRY_VOLUME_FACTOR * (1 + wastage / 100);
  const cementVolumeM3 = (spec.ratioCement / ratioSum) * dryVolumeM3;
  const cementKg = cementVolumeM3 * CEMENT_DENSITY_KG_M3;
  const cementBagsExact = cementKg / CEMENT_BAG_KG;
  const cementBagsRounded = Math.ceil(cementBagsExact);
  const sandVolumeM3 = (spec.ratioSand / ratioSum) * dryVolumeM3;
  const sandKg = sandVolumeM3 * SAND_DENSITY_KG_M3;
  const aggregateVolumeM3 = (spec.ratioAggregate / ratioSum) * dryVolumeM3;
  const aggregateKg = aggregateVolumeM3 * AGGREGATE_DENSITY_KG_M3;
  const waterLiters = cementKg * wc;

  // Imperial exact computation
  const wetVolumeCuYd = wetVolumeCuFt / CUFT_PER_CUYD;
  const dryVolumeCuFt = wetVolumeCuFt * DRY_VOLUME_FACTOR * (1 + wastage / 100);
  const dryVolumeCuYd = dryVolumeCuFt / CUFT_PER_CUYD;
  const cementVolumeCuFt = (spec.ratioCement / ratioSum) * dryVolumeCuFt;
  const cementLb = cementVolumeCuFt * CEMENT_DENSITY_LB_CUFT;
  const cementBags94LbExact = cementLb / CEMENT_BAG_LB;
  const cementBags94LbRounded = Math.ceil(cementBags94LbExact);
  const sandVolumeCuFt = (spec.ratioSand / ratioSum) * dryVolumeCuFt;
  const sandVolumeCuYd = sandVolumeCuFt / CUFT_PER_CUYD;
  const sandLb = sandVolumeCuFt * SAND_DENSITY_LB_CUFT;
  const sandShortTons = sandLb / LB_PER_SHORT_TON;
  const aggregateVolumeCuFt = (spec.ratioAggregate / ratioSum) * dryVolumeCuFt;
  const aggregateVolumeCuYd = aggregateVolumeCuFt / CUFT_PER_CUYD;
  const aggregateLb = aggregateVolumeCuFt * AGGREGATE_DENSITY_LB_CUFT;
  const aggregateShortTons = aggregateLb / LB_PER_SHORT_TON;
  const waterGallons = (cementLb * wc) / WATER_LB_PER_US_GAL;

  const activeRatioLabel = isImperial ? spec.imperialLabel : spec.label;

  const assumptions = isImperial
    ? [
        `Dry-to-wet void/shrinkage factor = ${DRY_VOLUME_FACTOR} (54% air & void allowance).`,
        `Bulk densities: Cement = ${roundTo(CEMENT_DENSITY_LB_CUFT, 1)} lb/cu ft (1 US bag = ${CEMENT_BAG_LB} lb), Sand = ${roundTo(SAND_DENSITY_LB_CUFT, 1)} lb/cu ft, Coarse Aggregate = ${roundTo(AGGREGATE_DENSITY_LB_CUFT, 1)} lb/cu ft.`,
        `Mix proportion ${spec.imperialLabel} with w/c = ${wc.toFixed(2)} and wastage = ${wastage.toFixed(1)}%.`,
      ]
    : [
        `Dry-to-wet void/shrinkage factor = ${DRY_VOLUME_FACTOR} (54% air & void allowance).`,
        `Bulk densities: Cement = ${CEMENT_DENSITY_KG_M3} kg/m³ (1 bag = ${CEMENT_BAG_KG} kg), Sand = ${SAND_DENSITY_KG_M3} kg/m³, Coarse Aggregate = ${AGGREGATE_DENSITY_KG_M3} kg/m³.`,
        `Mix proportion ${spec.label} with w/c = ${wc.toFixed(2)} and wastage = ${wastage.toFixed(1)}%.`,
      ];

  const formulaSteps = isImperial
    ? [
        `1. Wet Volume V_wet = ${roundTo(wetVolumeCuFt, 2)} cu ft (${roundTo(wetVolumeCuYd, 3)} cu yd)`,
        `2. Dry Volume V_dry = ${roundTo(wetVolumeCuFt, 2)} × ${DRY_VOLUME_FACTOR} × (1 + ${roundTo(wastage / 100, 4)}) = ${roundTo(dryVolumeCuFt, 2)} cu ft (${roundTo(dryVolumeCuYd, 3)} cu yd)`,
        `3. Ratio Sum ΣR = ${spec.ratioCement} + ${spec.ratioSand} + ${spec.ratioAggregate} = ${roundTo(ratioSum, 3)}`,
        `4. Cement = (${spec.ratioCement} / ${roundTo(ratioSum, 3)}) × ${roundTo(dryVolumeCuFt, 2)} = ${roundTo(cementVolumeCuFt, 2)} cu ft → ${roundTo(cementLb, 1)} lb (${roundTo(cementBags94LbExact, 2)} bags → ${cementBags94LbRounded} × 94 lb bags)`,
        `5. Fine Aggregate (Sand) = (${spec.ratioSand} / ${roundTo(ratioSum, 3)}) × ${roundTo(dryVolumeCuFt, 2)} = ${roundTo(sandVolumeCuFt, 2)} cu ft (${roundTo(sandLb, 0)} lb / ${roundTo(sandShortTons, 2)} tons)`,
        `6. Coarse Aggregate = (${spec.ratioAggregate} / ${roundTo(ratioSum, 3)}) × ${roundTo(dryVolumeCuFt, 2)} = ${roundTo(aggregateVolumeCuFt, 2)} cu ft (${roundTo(aggregateLb, 0)} lb / ${roundTo(aggregateShortTons, 2)} tons)`,
        `7. Mixing Water = ${roundTo(cementLb, 1)} lb × ${wc.toFixed(2)} ÷ ${roundTo(WATER_LB_PER_US_GAL, 3)} lb/gal = ${roundTo(waterGallons, 1)} US gal`,
      ]
    : [
        `1. Wet Volume V_wet = ${roundTo(wetVolumeM3, 3)} m³`,
        `2. Dry Volume V_dry = ${roundTo(wetVolumeM3, 3)} × ${DRY_VOLUME_FACTOR} × (1 + ${roundTo(wastage / 100, 4)}) = ${roundTo(dryVolumeM3, 3)} m³`,
        `3. Ratio Sum ΣR = ${spec.ratioCement} + ${spec.ratioSand} + ${spec.ratioAggregate} = ${roundTo(ratioSum, 3)}`,
        `4. Cement = (${spec.ratioCement} / ${roundTo(ratioSum, 3)}) × ${roundTo(dryVolumeM3, 3)} = ${roundTo(cementVolumeM3, 3)} m³ → ${roundTo(cementKg, 1)} kg (${roundTo(cementBagsExact, 2)} bags → ${cementBagsRounded} bags)`,
        `5. Fine Aggregate (Sand) = (${spec.ratioSand} / ${roundTo(ratioSum, 3)}) × ${roundTo(dryVolumeM3, 3)} = ${roundTo(sandVolumeM3, 3)} m³ (${roundTo(sandKg, 0)} kg)`,
        `6. Coarse Aggregate = (${spec.ratioAggregate} / ${roundTo(ratioSum, 3)}) × ${roundTo(dryVolumeM3, 3)} = ${roundTo(aggregateVolumeM3, 3)} m³ (${roundTo(aggregateKg, 0)} kg)`,
        `7. Mixing Water = ${roundTo(cementKg, 1)} kg × ${wc.toFixed(2)} = ${roundTo(waterLiters, 1)} L`,
      ];

  return {
    ok: true,
    errors: [],
    warnings,
    assumptions,
    formulaSteps,
    result: {
      unitSystem,
      wetVolumeM3: roundTo(wetVolumeM3, 3),
      dryVolumeM3: roundTo(dryVolumeM3, 3),
      cementVolumeM3: roundTo(cementVolumeM3, 3),
      cementKg: roundTo(cementKg, 1),
      cementBagsExact: roundTo(cementBagsExact, 2),
      cementBagsRounded,
      sandVolumeM3: roundTo(sandVolumeM3, 3),
      sandKg: roundTo(sandKg, 0),
      aggregateVolumeM3: roundTo(aggregateVolumeM3, 3),
      aggregateKg: roundTo(aggregateKg, 0),
      waterLiters: roundTo(waterLiters, 1),
      wetVolumeCuFt: roundTo(wetVolumeCuFt, 2),
      wetVolumeCuYd: roundTo(wetVolumeCuYd, 3),
      dryVolumeCuFt: roundTo(dryVolumeCuFt, 2),
      dryVolumeCuYd: roundTo(dryVolumeCuYd, 3),
      cementVolumeCuFt: roundTo(cementVolumeCuFt, 2),
      cementLb: roundTo(cementLb, 1),
      cementBags94LbExact: roundTo(cementBags94LbExact, 2),
      cementBags94LbRounded,
      sandVolumeCuFt: roundTo(sandVolumeCuFt, 2),
      sandVolumeCuYd: roundTo(sandVolumeCuYd, 3),
      sandLb: roundTo(sandLb, 0),
      sandShortTons: roundTo(sandShortTons, 2),
      aggregateVolumeCuFt: roundTo(aggregateVolumeCuFt, 2),
      aggregateVolumeCuYd: roundTo(aggregateVolumeCuYd, 3),
      aggregateLb: roundTo(aggregateLb, 0),
      aggregateShortTons: roundTo(aggregateShortTons, 2),
      waterGallons: roundTo(waterGallons, 1),
      dryFactor: DRY_VOLUME_FACTOR,
      ratioLabel: activeRatioLabel,
    },
  };
}

const MM_TO_IN = 1 / 25.4;
const MPA_TO_PSI = 145.03773773;
const KN_TO_KIP = 0.2248089431;
const KNM_TO_KIPFT = 0.7375621493;

/**
 * Formats a saved calculation input/result scalar map into the active app unit system
 * so inspected SI or Imperial sheets always display consistent units.
 */
export function formatCalculationScalarMap(
  map: Record<string, string | number | boolean>,
  unitSystem: CalculationUnitSystem
): string {
  const entries = Object.entries(map).map(([k, v]) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return `${k}=${String(v)}`;
    }
    if (unitSystem === 'Imperial') {
      if (k.endsWith('_MPa')) return `${k.slice(0, -4)}_psi=${roundTo(v * MPA_TO_PSI, 0)}`;
      if (k.endsWith('_mm')) return `${k.slice(0, -3)}_in=${roundTo(v * MM_TO_IN, 2)}`;
      if (k.endsWith('_kNm')) return `${k.slice(0, -4)}_kipFt=${roundTo(v * KNM_TO_KIPFT, 1)}`;
      if (k.endsWith('_kN')) return `${k.slice(0, -3)}_kip=${roundTo(v * KN_TO_KIP, 1)}`;
      if (k === 'lengthM') return `lengthFt=${roundTo(v / FT_TO_M, 2)}`;
      if (k === 'widthM') return `widthFt=${roundTo(v / FT_TO_M, 2)}`;
      if (k === 'depthM') return `depthFt=${roundTo(v / FT_TO_M, 2)}`;
      if (k.endsWith('M3')) return `${k.slice(0, -2)}CuFt=${roundTo(v * M3_TO_CUFT, 2)}`;
      if (k.endsWith('Kg')) return `${k.slice(0, -2)}Lb=${roundTo(v * KG_TO_LB, 1)}`;
      if (k === 'waterLiters') return `waterGallons=${roundTo(v * LITER_TO_US_GAL, 1)}`;
      if (k === 'cementBags') {
        const approxBags94 = Math.ceil((v * CEMENT_BAG_KG * KG_TO_LB) / CEMENT_BAG_LB);
        return `cementBags94Lb=${approxBags94}`;
      }
      return `${k}=${v}`;
    }

    // SI display: convert Imperial-stored keys back to SI when viewing in SI mode
    if (k.endsWith('_psi')) return `${k.slice(0, -4)}_MPa=${roundTo(v / MPA_TO_PSI, 1)}`;
    if (k.endsWith('_in')) return `${k.slice(0, -3)}_mm=${roundTo(v / MM_TO_IN, 1)}`;
    if (k.endsWith('_kipFt')) return `${k.slice(0, -6)}_kNm=${roundTo(v / KNM_TO_KIPFT, 1)}`;
    if (k.endsWith('_kip')) return `${k.slice(0, -4)}_kN=${roundTo(v / KN_TO_KIP, 1)}`;
    if (k === 'lengthFt') return `lengthM=${roundTo(v * FT_TO_M, 3)}`;
    if (k === 'widthFt') return `widthM=${roundTo(v * FT_TO_M, 3)}`;
    if (k === 'depthFt') return `depthM=${roundTo(v * FT_TO_M, 3)}`;
    if (k.endsWith('CuFt')) return `${k.slice(0, -4)}M3=${roundTo(v * CUFT_TO_M3, 3)}`;
    if (k.endsWith('CuYd')) return `${k.slice(0, -4)}M3=${roundTo(v * CUFT_PER_CUYD * CUFT_TO_M3, 3)}`;
    if (k.endsWith('Lb') && k !== 'cementBags94Lb') {
      return `${k.slice(0, -2)}Kg=${roundTo(v / KG_TO_LB, 1)}`;
    }
    if (k === 'waterGallons') return `waterLiters=${roundTo(v / LITER_TO_US_GAL, 1)}`;
    if (k === 'cementBags94Lb') {
      const approxBags50 = Math.ceil((v * CEMENT_BAG_LB) / (CEMENT_BAG_KG * KG_TO_LB));
      return `cementBags=${approxBags50}`;
    }
    return `${k}=${v}`;
  });
  return entries.join(' · ');
}

export interface UtmConversionResult {
  zone: number;
  hemisphere: 'N' | 'S';
  easting: number;
  northing: number;
  centralMeridianDeg: number;
  scaleFactor: number;
  convergenceDeg: number;
  datum: string;
}

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const UTM_K0 = 0.9996;

export function convertLatLonToUtm(latDeg: number, lonDeg: number): UtmConversionResult {
  if (!Number.isFinite(latDeg) || latDeg < -80 || latDeg > 84) {
    throw new Error('Latitude must be between -80° and +84° for standard UTM projection.');
  }
  if (!Number.isFinite(lonDeg) || lonDeg < -180 || lonDeg > 180) {
    throw new Error('Longitude must be between -180° and +180°.');
  }

  const normalizedLon = lonDeg === 180 ? -180 : lonDeg;
  let zone = Math.floor((normalizedLon + 180) / 6) + 1;

  // Standard UTM special zones (Norway & Svalbard)
  if (latDeg >= 56.0 && latDeg < 64.0 && normalizedLon >= 3.0 && normalizedLon < 12.0) {
    zone = 32;
  }
  if (latDeg >= 72.0 && latDeg < 84.0) {
    if (normalizedLon >= 0.0 && normalizedLon < 9.0) zone = 31;
    else if (normalizedLon >= 9.0 && normalizedLon < 21.0) zone = 33;
    else if (normalizedLon >= 21.0 && normalizedLon < 33.0) zone = 35;
    else if (normalizedLon >= 33.0 && normalizedLon < 42.0) zone = 37;
  }

  const centralMeridianDeg = (zone - 1) * 6 - 180 + 3;
  const phi = (latDeg * Math.PI) / 180;
  const lam = (normalizedLon * Math.PI) / 180;
  const lam0 = (centralMeridianDeg * Math.PI) / 180;

  const e2 = WGS84_F * (2 - WGS84_F);
  const ep2 = e2 / (1 - e2);

  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);

  const N = WGS84_A / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const T = tanPhi * tanPhi;
  const C = ep2 * cosPhi * cosPhi;
  const A = cosPhi * (lam - lam0);

  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M =
    WGS84_A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi));

  const A2 = A * A;
  const A3 = A2 * A;
  const A4 = A3 * A;
  const A5 = A4 * A;
  const A6 = A5 * A;

  const easting =
    UTM_K0 *
      N *
      (A +
        ((1 - T + C) * A3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A5) / 120) +
    500000.0;

  let northing =
    UTM_K0 *
    (M +
      N *
        tanPhi *
        (A2 / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A6) / 720));

  const hemisphere: 'N' | 'S' = latDeg >= 0 ? 'N' : 'S';
  if (hemisphere === 'S') {
    northing += 10000000.0;
  }

  const convergenceRad =
    (lam - lam0) * sinPhi +
    (Math.pow(lam - lam0, 3) * sinPhi * Math.pow(cosPhi, 2) * (1 + 3 * C + 2 * C * C)) / 3;
  const scaleFactor =
    UTM_K0 * (1 + ((1 + C) * A2) / 2 + ((5 - 4 * T + 42 * C + 13 * C * C - 28 * ep2) * A4) / 24);

  return {
    zone,
    hemisphere,
    easting: roundTo(easting, 3),
    northing: roundTo(northing, 3),
    centralMeridianDeg,
    scaleFactor: roundTo(scaleFactor, 6),
    convergenceDeg: roundTo((convergenceRad * 180) / Math.PI, 4),
    datum: `WGS84 / UTM ${zone}${hemisphere}`,
  };
}

export interface CoordinatePair {
  easting: number;
  northing: number;
  elevation: number;
}

export interface SurveyLineGeometry {
  deltaEastingM: number;
  deltaNorthingM: number;
  elevationDiffM: number;
  horizontalDistanceM: number;
  slopeDistanceM: number;
  azimuthDeg: number;
  gradePct: number;
}

export function computePlanarDistanceAndBearing(
  from: CoordinatePair,
  to: CoordinatePair
): SurveyLineGeometry {
  const deltaEastingM = to.easting - from.easting;
  const deltaNorthingM = to.northing - from.northing;
  const elevationDiffM = to.elevation - from.elevation;
  const horizontalDistanceM = Math.hypot(deltaEastingM, deltaNorthingM);
  const slopeDistanceM = Math.hypot(horizontalDistanceM, elevationDiffM);
  const rawAzimuth = (Math.atan2(deltaEastingM, deltaNorthingM) * 180) / Math.PI;
  const azimuthDeg = ((rawAzimuth % 360) + 360) % 360;
  const gradePct = horizontalDistanceM > 0 ? (elevationDiffM / horizontalDistanceM) * 100 : 0;

  return {
    deltaEastingM: roundTo(deltaEastingM, 3),
    deltaNorthingM: roundTo(deltaNorthingM, 3),
    elevationDiffM: roundTo(elevationDiffM, 3),
    horizontalDistanceM: roundTo(horizontalDistanceM, 3),
    slopeDistanceM: roundTo(slopeDistanceM, 3),
    azimuthDeg: roundTo(azimuthDeg, 4),
    gradePct: roundTo(gradePct, 3),
  };
}
