export type EngineeringUnitCategory =
  | 'force'
  | 'length'
  | 'volume'
  | 'area'
  | 'stress'
  | 'mass';

export interface EngineeringUnitDefinition {
  id: string;
  symbol: string;
  label: string;
  category: EngineeringUnitCategory;
  /** Multiplier to convert 1 unit into the category's canonical SI base unit. */
  toBaseFactor: number;
}

export interface UnitCategoryDefinition {
  id: EngineeringUnitCategory;
  label: string;
  baseUnitId: string;
}

export interface UnitConversionPreset {
  id: string;
  label: string;
  category: EngineeringUnitCategory;
  fromUnit: string;
  toUnit: string;
  defaultValue: string;
}

export const ENGINEERING_UNIT_CATEGORIES: readonly UnitCategoryDefinition[] = [
  { id: 'force', label: 'Force', baseUnitId: 'N' },
  { id: 'length', label: 'Length', baseUnitId: 'm' },
  { id: 'volume', label: 'Volume', baseUnitId: 'm3' },
  { id: 'area', label: 'Area', baseUnitId: 'm2' },
  { id: 'stress', label: 'Stress / Pressure', baseUnitId: 'Pa' },
  { id: 'mass', label: 'Mass', baseUnitId: 'kg' },
] as const;

// Exact NIST / ISO 80000 conversion constants (g_n = 9.80665 m/s^2, 1 in = 0.0254 m, 1 lb = 0.45359237 kg)
const POUND_MASS_KG = 0.45359237;
const STANDARD_GRAVITY = 9.80665;
const POUND_FORCE_N = POUND_MASS_KG * STANDARD_GRAVITY; // 4.4482216152605 N
const FOOT_M = 0.3048;
const INCH_M = 0.0254;
const YARD_M = 0.9144;
const MILE_M = 1609.344;

export const ENGINEERING_UNITS: readonly EngineeringUnitDefinition[] = [
  // Force (base: N)
  { id: 'kN', symbol: 'kN', label: 'Kilonewton (kN)', category: 'force', toBaseFactor: 1000 },
  { id: 'lbs', symbol: 'lbs', label: 'Pound-force (lbf / lbs)', category: 'force', toBaseFactor: POUND_FORCE_N },
  { id: 'kip', symbol: 'kip', label: 'Kilopound-force (kip)', category: 'force', toBaseFactor: POUND_FORCE_N * 1000 },
  { id: 'N', symbol: 'N', label: 'Newton (N)', category: 'force', toBaseFactor: 1 },
  { id: 'kgf', symbol: 'kgf', label: 'Kilogram-force (kgf)', category: 'force', toBaseFactor: STANDARD_GRAVITY },

  // Length (base: m)
  { id: 'm', symbol: 'm', label: 'Meter (m)', category: 'length', toBaseFactor: 1 },
  { id: 'ft', symbol: 'ft', label: 'Foot (ft)', category: 'length', toBaseFactor: FOOT_M },
  { id: 'in', symbol: 'in', label: 'Inch (in)', category: 'length', toBaseFactor: INCH_M },
  { id: 'mm', symbol: 'mm', label: 'Millimeter (mm)', category: 'length', toBaseFactor: 0.001 },
  { id: 'cm', symbol: 'cm', label: 'Centimeter (cm)', category: 'length', toBaseFactor: 0.01 },
  { id: 'yd', symbol: 'yd', label: 'Yard (yd)', category: 'length', toBaseFactor: YARD_M },
  { id: 'km', symbol: 'km', label: 'Kilometer (km)', category: 'length', toBaseFactor: 1000 },
  { id: 'mi', symbol: 'mi', label: 'Mile (mi)', category: 'length', toBaseFactor: MILE_M },

  // Volume (base: m3)
  { id: 'm3', symbol: 'm³', label: 'Cubic Meter (m³)', category: 'volume', toBaseFactor: 1 },
  { id: 'yd3', symbol: 'yd³', label: 'Cubic Yard (yd³)', category: 'volume', toBaseFactor: YARD_M ** 3 },
  { id: 'ft3', symbol: 'ft³', label: 'Cubic Foot (ft³)', category: 'volume', toBaseFactor: FOOT_M ** 3 },
  { id: 'L', symbol: 'L', label: 'Liter (L)', category: 'volume', toBaseFactor: 0.001 },
  { id: 'gal', symbol: 'gal', label: 'US Gallon (gal)', category: 'volume', toBaseFactor: 0.003785411784 },

  // Area (base: m2)
  { id: 'm2', symbol: 'm²', label: 'Square Meter (m²)', category: 'area', toBaseFactor: 1 },
  { id: 'ft2', symbol: 'ft²', label: 'Square Foot (ft²)', category: 'area', toBaseFactor: FOOT_M ** 2 },
  { id: 'yd2', symbol: 'yd²', label: 'Square Yard (yd²)', category: 'area', toBaseFactor: YARD_M ** 2 },
  { id: 'ha', symbol: 'ha', label: 'Hectare (ha)', category: 'area', toBaseFactor: 10_000 },
  { id: 'acre', symbol: 'ac', label: 'Acre (ac)', category: 'area', toBaseFactor: 4046.8564224 },

  // Stress / Pressure (base: Pa)
  { id: 'MPa', symbol: 'MPa', label: 'Megapascal (MPa)', category: 'stress', toBaseFactor: 1_000_000 },
  { id: 'psi', symbol: 'psi', label: 'Pounds/sq.in (psi)', category: 'stress', toBaseFactor: POUND_FORCE_N / INCH_M ** 2 },
  { id: 'kPa', symbol: 'kPa', label: 'Kilopascal (kPa)', category: 'stress', toBaseFactor: 1000 },
  { id: 'psf', symbol: 'psf', label: 'Pounds/sq.ft (psf)', category: 'stress', toBaseFactor: POUND_FORCE_N / FOOT_M ** 2 },
  { id: 'kgf_cm2', symbol: 'kgf/cm²', label: 'kgf/cm²', category: 'stress', toBaseFactor: STANDARD_GRAVITY * 10_000 },

  // Mass (base: kg)
  { id: 'kg', symbol: 'kg', label: 'Kilogram (kg)', category: 'mass', toBaseFactor: 1 },
  { id: 'lb_m', symbol: 'lb', label: 'Pound-mass (lb)', category: 'mass', toBaseFactor: POUND_MASS_KG },
  { id: 'tonne', symbol: 't', label: 'Metric Tonne (t)', category: 'mass', toBaseFactor: 1000 },
  { id: 'ton_us', symbol: 'ton', label: 'Short Ton (US)', category: 'mass', toBaseFactor: 2000 * POUND_MASS_KG },
] as const;

export const UNIT_CONVERSION_PRESETS: readonly UnitConversionPreset[] = [
  {
    id: 'kn-lbs',
    label: 'kN → lbs',
    category: 'force',
    fromUnit: 'kN',
    toUnit: 'lbs',
    defaultValue: '10',
  },
  {
    id: 'm-ft',
    label: 'm → ft',
    category: 'length',
    fromUnit: 'm',
    toUnit: 'ft',
    defaultValue: '10',
  },
  {
    id: 'm3-yd3',
    label: 'm³ → yd³',
    category: 'volume',
    fromUnit: 'm3',
    toUnit: 'yd3',
    defaultValue: '10',
  },
  {
    id: 'mpa-psi',
    label: 'MPa → psi',
    category: 'stress',
    fromUnit: 'MPa',
    toUnit: 'psi',
    defaultValue: '28',
  },
] as const;

const UNIT_MAP = new Map<string, EngineeringUnitDefinition>(
  ENGINEERING_UNITS.map((unit) => [unit.id, unit])
);

export function getUnitsForCategory(category: EngineeringUnitCategory): EngineeringUnitDefinition[] {
  return ENGINEERING_UNITS.filter((unit) => unit.category === category);
}

export function getUnitDefinition(unitId: string): EngineeringUnitDefinition {
  const unit = UNIT_MAP.get(unitId);
  if (!unit) {
    throw new Error(`Unknown engineering unit: ${unitId}`);
  }
  return unit;
}

export interface UnitConversionInput {
  value: number;
  fromUnit: string;
  toUnit: string;
}

export interface UnitConversionResult {
  value: number;
  factor: number;
  fromUnit: EngineeringUnitDefinition;
  toUnit: EngineeringUnitDefinition;
  formattedValue: string;
  formattedFactor: string;
}

export function formatUnitValue(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  if (value === 0) {
    return '0';
  }
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000 || abs < 1e-6) {
    return value.toExponential(4);
  }
  const decimals = abs >= 1000 ? 2 : abs >= 10 ? 4 : abs >= 1 ? 4 : 6;
  const rounded = Number(value.toFixed(decimals));
  return rounded.toLocaleString('en-US', {
    maximumFractionDigits: decimals,
  });
}

export function convertEngineeringUnit(input: UnitConversionInput): UnitConversionResult {
  if (!Number.isFinite(input.value)) {
    throw new Error('Conversion value must be a finite number.');
  }

  const from = getUnitDefinition(input.fromUnit);
  const to = getUnitDefinition(input.toUnit);

  if (from.category !== to.category) {
    throw new Error(
      `Incompatible unit categories: cannot convert ${from.symbol} (${from.category}) to ${to.symbol} (${to.category}).`
    );
  }

  const factor = from.toBaseFactor / to.toBaseFactor;
  const converted = input.value * factor;

  return {
    value: converted,
    factor,
    fromUnit: from,
    toUnit: to,
    formattedValue: formatUnitValue(converted),
    formattedFactor: formatUnitValue(factor),
  };
}
