import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertEngineeringUnit,
  convertToAllUnitsInCategory,
  ENGINEERING_CONVERTER_PRESETS,
  formatEngineeringValue,
  parseEngineeringInput,
} from '../src/services/engineeringUnitConverter';

function assertClose(actual: number, expected: number, tolerance = 1e-4, message?: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    message ?? `Expected ${actual} to be within ${tolerance} of ${expected}`
  );
}

test('converts meters and feet with exact international foot definition (0.3048 m)', () => {
  const mToFt = convertEngineeringUnit(3.048, 'm', 'ft', 'length');
  assertClose(mToFt.outputValue, 10, 1e-9);
  assert.equal(mToFt.formattedOutput, '10');

  const ftToM = convertEngineeringUnit(100, 'ft', 'm', 'length');
  assertClose(ftToM.outputValue, 30.48, 1e-9);

  const inToMm = convertEngineeringUnit(12, 'in', 'mm', 'length');
  assertClose(inToMm.outputValue, 304.8, 1e-9);
});

test('converts metric and imperial pressures accurately (MPa, kPa, bar, psi, ksi, psf, kgf/cm²)', () => {
  // 28 MPa concrete cylinder strength ≈ 4061.0567 psi
  const mpaToPsi = convertEngineeringUnit(28, 'MPa', 'psi', 'pressure');
  assertClose(mpaToPsi.outputValue, 4061.056656, 1e-3);

  // 420 MPa Grade 60 rebar ≈ 60.9158 ksi
  const mpaToKsi = convertEngineeringUnit(420, 'MPa', 'ksi', 'pressure');
  assertClose(mpaToKsi.outputValue, 60.91585, 1e-3);

  // 100 kPa = 1 bar ≈ 2088.5434 psf
  const kpaToBar = convertEngineeringUnit(100, 'kPa', 'bar', 'pressure');
  assertClose(kpaToBar.outputValue, 1, 1e-9);

  const kpaToPsf = convertEngineeringUnit(100, 'kPa', 'psf', 'pressure');
  assertClose(kpaToPsf.outputValue, 2088.5434, 1e-2);

  // 1 kgf/cm² = 98.0665 kPa
  const kgfCm2ToKpa = convertEngineeringUnit(1, 'kgf_cm2', 'kPa', 'pressure');
  assertClose(kgfCm2ToKpa.outputValue, 98.0665, 1e-6);
});

test('converts structural forces, line loads, bending moments, and unit weights accurately', () => {
  // 500 kN ≈ 112.4045 kip
  const knToKip = convertEngineeringUnit(500, 'kN', 'kip', 'force');
  assertClose(knToKip.outputValue, 112.40447, 1e-3);

  // 1 metric ton-force = 9.80665 kN
  const tfToKn = convertEngineeringUnit(1, 'tf', 'kN', 'force');
  assertClose(tfToKn.outputValue, 9.80665, 1e-6);

  // 25 kN/m ≈ 1.71304 klf
  const knmToKlf = convertEngineeringUnit(25, 'kN_m', 'klf', 'line_load');
  assertClose(knmToKlf.outputValue, 1.713044, 1e-3);

  // 250 kN·m ≈ 184.3905 kip·ft
  const moment = convertEngineeringUnit(250, 'kNm', 'kip_ft', 'moment');
  assertClose(moment.outputValue, 184.39054, 1e-3);

  // Concrete unit weight: 24 kN/m³ ≈ 152.7811 pcf
  const concreteDensity = convertEngineeringUnit(24, 'kN_m3', 'pcf', 'unit_weight');
  assertClose(concreteDensity.outputValue, 152.78113, 1e-3);
});

test('round-trip conversions preserve precision and all presets resolve cleanly', () => {
  for (const preset of ENGINEERING_CONVERTER_PRESETS) {
    const parsed = parseEngineeringInput(preset.value);
    assert.equal(parsed.valid, true, `Preset ${preset.id} should parse cleanly`);
    const forward = convertEngineeringUnit(
      parsed.value!,
      preset.fromUnitId,
      preset.toUnitId,
      preset.categoryId
    );
    const reverse = convertEngineeringUnit(
      forward.outputValue,
      preset.toUnitId,
      preset.fromUnitId,
      preset.categoryId
    );
    assertClose(reverse.outputValue, parsed.value!, 1e-9, `Round-trip failed for preset ${preset.id}`);
  }

  const crossRef = convertToAllUnitsInCategory(10, 'm', 'length');
  assert.equal(crossRef.length, 7);
  assert.ok(crossRef.some((entry) => entry.unit.id === 'ft' && Math.abs(entry.value - 32.80839895) < 1e-4));
});

test('parseEngineeringInput validates empty, comma-formatted, negative, and malformed strings strictly', () => {
  assert.deepEqual(parseEngineeringInput(''), {
    valid: false,
    value: null,
    error: 'Enter a numeric value to convert.',
  });
  assert.deepEqual(parseEngineeringInput('abc'), {
    valid: false,
    value: null,
    error: 'Enter a valid real number (e.g. 28 or 12.5).',
  });
  assert.deepEqual(parseEngineeringInput('1,250.5'), {
    valid: true,
    value: 1250.5,
    error: null,
  });
  assert.deepEqual(parseEngineeringInput('-45.25'), {
    valid: true,
    value: -45.25,
    error: null,
  });
  assert.equal(formatEngineeringValue(0), '0');
  assert.equal(formatEngineeringValue(0.0000123), '1.23e-5');
});
