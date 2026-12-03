export type UnitCategoryId =
  | 'length'
  | 'pressure'
  | 'force'
  | 'line_load'
  | 'moment'
  | 'unit_weight';

export interface EngineeringUnitDef {
  id: string;
  symbol: string;
  label: string;
  system: 'SI' | 'Imperial' | 'Metric';
  /** Multiplicative factor to convert 1 unit into the category's SI base unit. */
  toBaseFactor: number;
}

export interface UnitCategoryDef {
  id: UnitCategoryId;
  label: string;
  shortLabel: string;
  baseUnitSymbol: string;
  defaultFromId: string;
  defaultToId: string;
  defaultSampleValue: string;
  units: EngineeringUnitDef[];
}

export interface EngineeringPreset {
  id: string;
  label: string;
  categoryId: UnitCategoryId;
  fromUnitId: string;
  toUnitId: string;
  value: string;
}

export interface ParsedEngineeringInput {
  valid: boolean;
  value: number | null;
  error: string | null;
}

export interface UnitConversionResult {
  categoryId: UnitCategoryId;
  fromUnit: EngineeringUnitDef;
  toUnit: EngineeringUnitDef;
  inputValue: number;
  outputValue: number;
  formattedOutput: string;
  factorFromTo: number;
  equation: string;
}

export interface CrossReferenceConversion {
  unit: EngineeringUnitDef;
  value: number;
  formatted: string;
}

// Exact NIST / ISO 80000 / ASTM SI10 conversion constants
const FOOT_TO_METER = 0.3048;
const INCH_TO_METER = 0.0254;
const YARD_TO_METER = 0.9144;
const MILE_TO_METER = 1609.344;

const GRAVITY = 9.80665; // Standard gravity (m/s²)
const LBF_TO_NEWTON = 4.4482216152605;
const KIP_TO_NEWTON = 4448.2216152605;

const PSI_TO_PA = LBF_TO_NEWTON / (INCH_TO_METER * INCH_TO_METER); // 6894.757293168361 Pa
const KSI_TO_PA = PSI_TO_PA * 1000;
const PSF_TO_PA = LBF_TO_NEWTON / (FOOT_TO_METER * FOOT_TO_METER); // 47.88025898033584 Pa
const KSF_TO_PA = PSF_TO_PA * 1000;
const KGF_CM2_TO_PA = GRAVITY * 10_000; // 98066.5 Pa

const PLF_TO_N_PER_M = LBF_TO_NEWTON / FOOT_TO_METER; // 14.593902937206365 N/m
const KLF_TO_N_PER_M = PLF_TO_N_PER_M * 1000;

const LBF_FT_TO_NM = LBF_TO_NEWTON * FOOT_TO_METER; // 1.3558179483314004 N·m
const KIP_FT_TO_NM = LBF_FT_TO_NM * 1000;
const KIP_IN_TO_NM = KIP_TO_NEWTON * INCH_TO_METER;

const PCF_TO_KN_PER_M3 = (LBF_TO_NEWTON / Math.pow(FOOT_TO_METER, 3)) / 1000; // 0.15708746384624622 kN/m³
const KCF_TO_KN_PER_M3 = PCF_TO_KN_PER_M3 * 1000;

export const ENGINEERING_UNIT_CATEGORIES: UnitCategoryDef[] = [
  {
    id: 'length',
    label: 'Length & Span',
    shortLabel: 'Length',
    baseUnitSymbol: 'm',
    defaultFromId: 'm',
    defaultToId: 'ft',
    defaultSampleValue: '10',
    units: [
      { id: 'm', symbol: 'm', label: 'Meters', system: 'SI', toBaseFactor: 1 },
      { id: 'mm', symbol: 'mm', label: 'Millimeters', system: 'SI', toBaseFactor: 0.001 },
      { id: 'cm', symbol: 'cm', label: 'Centimeters', system: 'SI', toBaseFactor: 0.01 },
      { id: 'km', symbol: 'km', label: 'Kilometers', system: 'SI', toBaseFactor: 1000 },
      { id: 'ft', symbol: 'ft', label: 'Feet', system: 'Imperial', toBaseFactor: FOOT_TO_METER },
      { id: 'in', symbol: 'in', label: 'Inches', system: 'Imperial', toBaseFactor: INCH_TO_METER },
      { id: 'yd', symbol: 'yd', label: 'Yards', system: 'Imperial', toBaseFactor: YARD_TO_METER },
      { id: 'mi', symbol: 'mi', label: 'Miles', system: 'Imperial', toBaseFactor: MILE_TO_METER },
    ],
  },
  {
    id: 'pressure',
    label: 'Pressure & Stress',
    shortLabel: 'Pressure',
    baseUnitSymbol: 'Pa',
    defaultFromId: 'MPa',
    defaultToId: 'psi',
    defaultSampleValue: '28',
    units: [
      { id: 'MPa', symbol: 'MPa', label: 'Megapascals (N/mm²)', system: 'SI', toBaseFactor: 1_000_000 },
      { id: 'kPa', symbol: 'kPa', label: 'Kilopascals (kN/m²)', system: 'SI', toBaseFactor: 1_000 },
      { id: 'Pa', symbol: 'Pa', label: 'Pascals (N/m²)', system: 'SI', toBaseFactor: 1 },
      { id: 'GPa', symbol: 'GPa', label: 'Gigapascals', system: 'SI', toBaseFactor: 1_000_000_000 },
      { id: 'bar', symbol: 'bar', label: 'Bar', system: 'Metric', toBaseFactor: 100_000 },
      { id: 'psi', symbol: 'psi', label: 'Pounds per sq. inch', system: 'Imperial', toBaseFactor: PSI_TO_PA },
      { id: 'ksi', symbol: 'ksi', label: 'Kips per sq. inch', system: 'Imperial', toBaseFactor: KSI_TO_PA },
      { id: 'psf', symbol: 'psf', label: 'Pounds per sq. foot', system: 'Imperial', toBaseFactor: PSF_TO_PA },
      { id: 'ksf', symbol: 'ksf', label: 'Kips per sq. foot', system: 'Imperial', toBaseFactor: KSF_TO_PA },
      { id: 'kgf_cm2', symbol: 'kgf/cm²', label: 'Kilogram-force / cm²', system: 'Metric', toBaseFactor: KGF_CM2_TO_PA },
    ],
  },
  {
    id: 'force',
    label: 'Force & Point Load',
    shortLabel: 'Force / Load',
    baseUnitSymbol: 'N',
    defaultFromId: 'kN',
    defaultToId: 'kip',
    defaultSampleValue: '500',
    units: [
      { id: 'kN', symbol: 'kN', label: 'Kilonewtons', system: 'SI', toBaseFactor: 1_000 },
      { id: 'N', symbol: 'N', label: 'Newtons', system: 'SI', toBaseFactor: 1 },
      { id: 'MN', symbol: 'MN', label: 'Meganewtons', system: 'SI', toBaseFactor: 1_000_000 },
      { id: 'kip', symbol: 'kip', label: 'Kips (1,000 lbf)', system: 'Imperial', toBaseFactor: KIP_TO_NEWTON },
      { id: 'lbf', symbol: 'lbf', label: 'Pounds-force', system: 'Imperial', toBaseFactor: LBF_TO_NEWTON },
      { id: 'kgf', symbol: 'kgf', label: 'Kilograms-force', system: 'Metric', toBaseFactor: GRAVITY },
      { id: 'tf', symbol: 'tf', label: 'Metric Ton-force', system: 'Metric', toBaseFactor: GRAVITY * 1000 },
      { id: 'tonf_us', symbol: 'tonf (US)', label: 'Short Ton-force (2 kip)', system: 'Imperial', toBaseFactor: KIP_TO_NEWTON * 2 },
    ],
  },
  {
    id: 'line_load',
    label: 'Distributed Line Load',
    shortLabel: 'Line Load',
    baseUnitSymbol: 'N/m',
    defaultFromId: 'kN_m',
    defaultToId: 'klf',
    defaultSampleValue: '25',
    units: [
      { id: 'kN_m', symbol: 'kN/m', label: 'Kilonewtons per meter', system: 'SI', toBaseFactor: 1_000 },
      { id: 'N_m', symbol: 'N/m', label: 'Newtons per meter', system: 'SI', toBaseFactor: 1 },
      { id: 'N_mm', symbol: 'N/mm', label: 'Newtons per millimeter', system: 'SI', toBaseFactor: 1_000 },
      { id: 'klf', symbol: 'klf', label: 'Kips per linear foot', system: 'Imperial', toBaseFactor: KLF_TO_N_PER_M },
      { id: 'plf', symbol: 'plf', label: 'Pounds per linear foot', system: 'Imperial', toBaseFactor: PLF_TO_N_PER_M },
      { id: 'kgf_m', symbol: 'kgf/m', label: 'Kilogram-force per meter', system: 'Metric', toBaseFactor: GRAVITY },
    ],
  },
  {
    id: 'moment',
    label: 'Bending Moment & Torque',
    shortLabel: 'Moment',
    baseUnitSymbol: 'N·m',
    defaultFromId: 'kNm',
    defaultToId: 'kip_ft',
    defaultSampleValue: '250',
    units: [
      { id: 'kNm', symbol: 'kN·m', label: 'Kilonewton-meters', system: 'SI', toBaseFactor: 1_000 },
      { id: 'Nm', symbol: 'N·m', label: 'Newton-meters', system: 'SI', toBaseFactor: 1 },
      { id: 'MNm', symbol: 'MN·m', label: 'Meganewton-meters', system: 'SI', toBaseFactor: 1_000_000 },
      { id: 'kip_ft', symbol: 'kip·ft', label: 'Kip-feet', system: 'Imperial', toBaseFactor: KIP_FT_TO_NM },
      { id: 'kip_in', symbol: 'kip·in', label: 'Kip-inches', system: 'Imperial', toBaseFactor: KIP_IN_TO_NM },
      { id: 'lbf_ft', symbol: 'lbf·ft', label: 'Pound-feet', system: 'Imperial', toBaseFactor: LBF_FT_TO_NM },
      { id: 'tf_m', symbol: 'tf·m', label: 'Metric Ton-force-meters', system: 'Metric', toBaseFactor: GRAVITY * 1000 },
    ],
  },
  {
    id: 'unit_weight',
    label: 'Unit Weight & Density',
    shortLabel: 'Unit Weight',
    baseUnitSymbol: 'kN/m³',
    defaultFromId: 'kN_m3',
    defaultToId: 'pcf',
    defaultSampleValue: '24',
    units: [
      { id: 'kN_m3', symbol: 'kN/m³', label: 'Kilonewtons per m³', system: 'SI', toBaseFactor: 1 },
      { id: 'pcf', symbol: 'pcf', label: 'Pounds per cubic foot', system: 'Imperial', toBaseFactor: PCF_TO_KN_PER_M3 },
      { id: 'kcf', symbol: 'kcf', label: 'Kips per cubic foot', system: 'Imperial', toBaseFactor: KCF_TO_KN_PER_M3 },
      { id: 'kg_m3', symbol: 'kg/m³', label: 'Kilograms per m³ (g)', system: 'SI', toBaseFactor: GRAVITY / 1000 },
      { id: 't_m3', symbol: 't/m³', label: 'Metric tons per m³ (g)', system: 'Metric', toBaseFactor: GRAVITY },
    ],
  },
];

export const ENGINEERING_CONVERTER_PRESETS: EngineeringPreset[] = [
  {
    id: 'span-m-ft',
    label: '12 m → ft',
    categoryId: 'length',
    fromUnitId: 'm',
    toUnitId: 'ft',
    value: '12',
  },
  {
    id: 'concrete-fc',
    label: "f'c 28 MPa → psi",
    categoryId: 'pressure',
    fromUnitId: 'MPa',
    toUnitId: 'psi',
    value: '28',
  },
  {
    id: 'rebar-fy',
    label: 'fy 420 MPa → ksi',
    categoryId: 'pressure',
    fromUnitId: 'MPa',
    toUnitId: 'ksi',
    value: '420',
  },
  {
    id: 'axial-load',
    label: '500 kN → kip',
    categoryId: 'force',
    fromUnitId: 'kN',
    toUnitId: 'kip',
    value: '500',
  },
  {
    id: 'udl-load',
    label: '25 kN/m → klf',
    categoryId: 'line_load',
    fromUnitId: 'kN_m',
    toUnitId: 'klf',
    value: '25',
  },
  {
    id: 'concrete-gamma',
    label: '24 kN/m³ → pcf',
    categoryId: 'unit_weight',
    fromUnitId: 'kN_m3',
    toUnitId: 'pcf',
    value: '24',
  },
];

export function getUnitCategory(categoryId: UnitCategoryId): UnitCategoryDef {
  const found = ENGINEERING_UNIT_CATEGORIES.find((cat) => cat.id === categoryId);
  if (!found) {
    throw new Error(`Unknown unit category: ${categoryId}`);
  }
  return found;
}

export function getUnitDef(categoryId: UnitCategoryId, unitId: string): EngineeringUnitDef {
  const category = getUnitCategory(categoryId);
  const unit = category.units.find((u) => u.id === unitId);
  if (!unit) {
    throw new Error(`Unknown unit "${unitId}" in category "${categoryId}"`);
  }
  return unit;
}

export function parseEngineeringInput(raw: string): ParsedEngineeringInput {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { valid: false, value: null, error: 'Enter a numeric value to convert.' };
  }

  // Allow comma thousand separators (e.g. "1,250.5")
  const normalized = trimmed.replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(normalized)) {
    return { valid: false, value: null, error: 'Enter a valid real number (e.g. 28 or 12.5).' };
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return { valid: false, value: null, error: 'Value exceeds finite numeric precision.' };
  }

  return { valid: true, value: parsed, error: null };
}

export function formatEngineeringValue(value: number, maxDecimals = 4): string {
  if (!Number.isFinite(value)) return '—';
  if (Object.is(value, -0) || Math.abs(value) < 1e-12) return '0';

  const abs = Math.abs(value);
  if (abs >= 1e9 || abs < 1e-4) {
    return value.toExponential(4).replace(/\.?0+e/, 'e');
  }

  const decimals = abs >= 1000 ? Math.min(maxDecimals, 2) : abs >= 100 ? Math.min(maxDecimals, 3) : maxDecimals;
  const fixed = Number(value.toFixed(decimals));
  return fixed.toLocaleString('en-US', {
    maximumFractionDigits: decimals,
    useGrouping: true,
  });
}

export function convertEngineeringUnit(
  inputValue: number,
  fromUnitId: string,
  toUnitId: string,
  categoryId: UnitCategoryId
): UnitConversionResult {
  if (!Number.isFinite(inputValue)) {
    throw new Error('Input value must be a finite number');
  }

  const fromUnit = getUnitDef(categoryId, fromUnitId);
  const toUnit = getUnitDef(categoryId, toUnitId);

  const factorFromTo = fromUnit.toBaseFactor / toUnit.toBaseFactor;
  const outputValue = inputValue * factorFromTo;

  const formattedFactor = formatEngineeringValue(factorFromTo, 5);
  const equation = `1 ${fromUnit.symbol} = ${formattedFactor} ${toUnit.symbol}`;

  return {
    categoryId,
    fromUnit,
    toUnit,
    inputValue,
    outputValue,
    formattedOutput: formatEngineeringValue(outputValue, 4),
    factorFromTo,
    equation,
  };
}

export function convertToAllUnitsInCategory(
  inputValue: number,
  fromUnitId: string,
  categoryId: UnitCategoryId
): CrossReferenceConversion[] {
  if (!Number.isFinite(inputValue)) return [];

  const category = getUnitCategory(categoryId);
  const fromUnit = getUnitDef(categoryId, fromUnitId);

  return category.units
    .filter((u) => u.id !== fromUnit.id)
    .map((unit) => {
      const value = (inputValue * fromUnit.toBaseFactor) / unit.toBaseFactor;
      return {
        unit,
        value,
        formatted: formatEngineeringValue(value, 4),
      };
    });
}
