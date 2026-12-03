/**
 * CIVIL ENGINEER PRO — Measurement Units & Conversion Engine
 *
 * Deterministic unit classification, conversion factors, dimensional validation,
 * and precision rounding. Strictly distinguishes Length, Area, Volume, Mass, and Count.
 * Incompatible cross-dimensional conversions throw explicit validation errors.
 */

export type UnitDimension = 'length' | 'area' | 'volume' | 'mass' | 'count' | 'lump_sum';

export interface UnitDefinition {
  symbol: string;
  name: string;
  dimension: UnitDimension;
  system: 'SI' | 'Imperial' | 'Universal';
  toBaseFactor: number; // Factor to convert to base SI unit (m, m², m³, kg, count)
  displayPrecision: number;
}

export const UNIT_REGISTRY: Record<string, UnitDefinition> = {
  // Length (Base: meter)
  m: { symbol: 'm', name: 'Meter', dimension: 'length', system: 'SI', toBaseFactor: 1.0, displayPrecision: 3 },
  mm: { symbol: 'mm', name: 'Millimeter', dimension: 'length', system: 'SI', toBaseFactor: 0.001, displayPrecision: 1 },
  cm: { symbol: 'cm', name: 'Centimeter', dimension: 'length', system: 'SI', toBaseFactor: 0.01, displayPrecision: 2 },
  km: { symbol: 'km', name: 'Kilometer', dimension: 'length', system: 'SI', toBaseFactor: 1000.0, displayPrecision: 3 },
  ft: { symbol: 'ft', name: 'Foot', dimension: 'length', system: 'Imperial', toBaseFactor: 0.3048, displayPrecision: 3 },
  in: { symbol: 'in', name: 'Inch', dimension: 'length', system: 'Imperial', toBaseFactor: 0.0254, displayPrecision: 2 },
  yd: { symbol: 'yd', name: 'Yard', dimension: 'length', system: 'Imperial', toBaseFactor: 0.9144, displayPrecision: 3 },

  // Area (Base: square meter)
  'm²': { symbol: 'm²', name: 'Square Meter', dimension: 'area', system: 'SI', toBaseFactor: 1.0, displayPrecision: 2 },
  m2: { symbol: 'm²', name: 'Square Meter', dimension: 'area', system: 'SI', toBaseFactor: 1.0, displayPrecision: 2 },
  'sq ft': { symbol: 'sq ft', name: 'Square Foot', dimension: 'area', system: 'Imperial', toBaseFactor: 0.09290304, displayPrecision: 2 },
  sft: { symbol: 'sq ft', name: 'Square Foot', dimension: 'area', system: 'Imperial', toBaseFactor: 0.09290304, displayPrecision: 2 },
  'sq yd': { symbol: 'sq yd', name: 'Square Yard', dimension: 'area', system: 'Imperial', toBaseFactor: 0.83612736, displayPrecision: 2 },
  syd: { symbol: 'sq yd', name: 'Square Yard', dimension: 'area', system: 'Imperial', toBaseFactor: 0.83612736, displayPrecision: 2 },
  acre: { symbol: 'acre', name: 'Acre', dimension: 'area', system: 'Imperial', toBaseFactor: 4046.8564224, displayPrecision: 3 },
  hectare: { symbol: 'hectare', name: 'Hectare', dimension: 'area', system: 'SI', toBaseFactor: 10000.0, displayPrecision: 3 },

  // Volume (Base: cubic meter)
  'm³': { symbol: 'm³', name: 'Cubic Meter', dimension: 'volume', system: 'SI', toBaseFactor: 1.0, displayPrecision: 3 },
  m3: { symbol: 'm³', name: 'Cubic Meter', dimension: 'volume', system: 'SI', toBaseFactor: 1.0, displayPrecision: 3 },
  'cu ft': { symbol: 'cu ft', name: 'Cubic Foot', dimension: 'volume', system: 'Imperial', toBaseFactor: 0.028316846592, displayPrecision: 2 },
  cft: { symbol: 'cu ft', name: 'Cubic Foot', dimension: 'volume', system: 'Imperial', toBaseFactor: 0.028316846592, displayPrecision: 2 },
  '100 cft': { symbol: '100 cft', name: 'Hundred Cubic Feet (%cft)', dimension: 'volume', system: 'Imperial', toBaseFactor: 2.8316846592, displayPrecision: 2 },
  '%cft': { symbol: '100 cft', name: 'Hundred Cubic Feet (%cft)', dimension: 'volume', system: 'Imperial', toBaseFactor: 2.8316846592, displayPrecision: 2 },
  '100 m³': { symbol: '100 m³', name: 'Hundred Cubic Meters (%m³)', dimension: 'volume', system: 'SI', toBaseFactor: 100.0, displayPrecision: 2 },
  '%m³': { symbol: '100 m³', name: 'Hundred Cubic Meters (%m³)', dimension: 'volume', system: 'SI', toBaseFactor: 100.0, displayPrecision: 2 },
  'cu yd': { symbol: 'cu yd', name: 'Cubic Yard', dimension: 'volume', system: 'Imperial', toBaseFactor: 0.764554857984, displayPrecision: 3 },
  cyd: { symbol: 'cu yd', name: 'Cubic Yard', dimension: 'volume', system: 'Imperial', toBaseFactor: 0.764554857984, displayPrecision: 3 },
  liters: { symbol: 'liters', name: 'Liter', dimension: 'volume', system: 'SI', toBaseFactor: 0.001, displayPrecision: 1 },
  gal: { symbol: 'gal', name: 'US Gallon', dimension: 'volume', system: 'Imperial', toBaseFactor: 0.003785411784, displayPrecision: 2 },

  // Mass (Base: kilogram)
  kg: { symbol: 'kg', name: 'Kilogram', dimension: 'mass', system: 'SI', toBaseFactor: 1.0, displayPrecision: 2 },
  MT: { symbol: 'MT', name: 'Metric Ton (Tonne)', dimension: 'mass', system: 'SI', toBaseFactor: 1000.0, displayPrecision: 3 },
  tonne: { symbol: 'MT', name: 'Metric Ton (Tonne)', dimension: 'mass', system: 'SI', toBaseFactor: 1000.0, displayPrecision: 3 },
  lbs: { symbol: 'lbs', name: 'Pound', dimension: 'mass', system: 'Imperial', toBaseFactor: 0.45359237, displayPrecision: 2 },
  cwt: { symbol: 'cwt', name: 'Hundredweight (US)', dimension: 'mass', system: 'Imperial', toBaseFactor: 45.359237, displayPrecision: 2 },
  ton: { symbol: 'ton', name: 'Short Ton (US 2000 lbs)', dimension: 'mass', system: 'Imperial', toBaseFactor: 907.18474, displayPrecision: 3 },

  // Count & Lump Sum (Base: unit count)
  'No.': { symbol: 'No.', name: 'Number', dimension: 'count', system: 'Universal', toBaseFactor: 1.0, displayPrecision: 0 },
  Nos: { symbol: 'No.', name: 'Number', dimension: 'count', system: 'Universal', toBaseFactor: 1.0, displayPrecision: 0 },
  Item: { symbol: 'Item', name: 'Item', dimension: 'count', system: 'Universal', toBaseFactor: 1.0, displayPrecision: 0 },
  Set: { symbol: 'Set', name: 'Set', dimension: 'count', system: 'Universal', toBaseFactor: 1.0, displayPrecision: 0 },
  LS: { symbol: 'LS', name: 'Lump Sum', dimension: 'lump_sum', system: 'Universal', toBaseFactor: 1.0, displayPrecision: 0 },
  Job: { symbol: 'Job', name: 'Job Lump Sum', dimension: 'lump_sum', system: 'Universal', toBaseFactor: 1.0, displayPrecision: 0 },
};

/**
 * Normalizes user-entered unit strings to canonical registry symbols.
 */
export function normalizeUnitSymbol(raw: string): string {
  const clean = raw.trim().toLowerCase();
  for (const [key, def] of Object.entries(UNIT_REGISTRY)) {
    if (key.toLowerCase() === clean || def.symbol.toLowerCase() === clean || def.name.toLowerCase() === clean) {
      return def.symbol;
    }
  }
  return raw.trim();
}

/**
 * Identifies the dimension of a given unit symbol.
 */
export function getUnitDimension(unit: string): UnitDimension | 'unknown' {
  const norm = normalizeUnitSymbol(unit);
  return UNIT_REGISTRY[norm]?.dimension ?? 'unknown';
}

/**
 * Converts a quantity from one unit to another within the same physical dimension.
 * Incompatible dimensions throw an explicit error.
 */
export function convertEngineeringQuantity(
  value: number,
  fromUnit: string,
  toUnit: string,
  precision?: number
): {
  convertedValue: number;
  fromUnit: string;
  toUnit: string;
  dimension: UnitDimension;
  conversionFactor: number;
} {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid numeric quantity: '${value}'`);
  }

  const normFrom = normalizeUnitSymbol(fromUnit);
  const normTo = normalizeUnitSymbol(toUnit);

  const defFrom = UNIT_REGISTRY[normFrom];
  const defTo = UNIT_REGISTRY[normTo];

  if (!defFrom) {
    throw new Error(`Unrecognized source unit: '${fromUnit}'`);
  }
  if (!defTo) {
    throw new Error(`Unrecognized target unit: '${toUnit}'`);
  }

  if (defFrom.dimension !== defTo.dimension) {
    throw new Error(
      `Incompatible unit conversion: Cannot convert ${defFrom.name} (${defFrom.dimension}) to ${defTo.name} (${defTo.dimension}). Physical dimensions must match.`
    );
  }

  // Base quantity = value * from.toBaseFactor
  // Converted quantity = base quantity / to.toBaseFactor
  const factor = defFrom.toBaseFactor / defTo.toBaseFactor;
  const rawConverted = value * factor;

  const targetPrecision = precision !== undefined ? precision : defTo.displayPrecision;
  const rounded = roundQuantity(rawConverted, targetPrecision);

  return {
    convertedValue: rounded,
    fromUnit: defFrom.symbol,
    toUnit: defTo.symbol,
    dimension: defFrom.dimension,
    conversionFactor: factor,
  };
}

/**
 * Standard rounding utility for BOQ and measurement calculations.
 * Uses decimal exponent shifting to avoid IEEE-754 half-up drift (e.g. roundQuantity(1.005, 2) === 1.01).
 */
export function roundQuantity(val: number, decimals: number = 3): number {
  if (!Number.isFinite(val)) return 0;
  if (val === 0) return 0;
  const d = Math.max(0, Math.trunc(decimals));
  const sign = val < 0 ? -1 : 1;
  const absVal = Math.abs(val);
  const shifted = Number(`${absVal}e${d}`);
  const rounded = Number.isFinite(shifted)
    ? Math.round(shifted) / Math.pow(10, d)
    : Math.round((absVal + Number.EPSILON * absVal) * Math.pow(10, d)) / Math.pow(10, d);
  return sign * rounded;
}
