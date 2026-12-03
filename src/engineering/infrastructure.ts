// Module 11: Roads & Highways
export interface HorizontalCurveInput {
  designSpeedKmh: number;
  radiusM: number;
  deflectionAngleDeg: number;
  maxSuperelevationPct: number;
  laneWidthM: number;
  cbrPct: number;
  trafficEsalMillions: number;
}

export interface HorizontalCurveResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  tangentLengthM: number;
  curveLengthM: number;
  externalDistanceM: number;
  middleOrdinateM: number;
  chordLengthM: number;
  requiredSuperelevationPct: number;
  minSafeRadiusM: number;
  recommendedBaseMm: number;
  recommendedSubbaseMm: number;
  recommendedAsphaltMm: number;
  totalPavementMm: number;
}

export function analyzeHighwayGeometryAndPavement(
  input: HorizontalCurveInput
): HorizontalCurveResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(input.designSpeedKmh) || input.designSpeedKmh < 20 || input.designSpeedKmh > 140) {
    errors.push('Design speed V must be between 20 km/h and 140 km/h.');
  }
  if (!Number.isFinite(input.radiusM) || input.radiusM < 15 || input.radiusM > 10000) {
    errors.push('Horizontal curve radius R must be between 15 m and 10,000 m.');
  }
  if (!Number.isFinite(input.deflectionAngleDeg) || input.deflectionAngleDeg <= 0 || input.deflectionAngleDeg >= 170) {
    errors.push('Deflection angle Δ must be between 1° and 170°.');
  }
  if (!Number.isFinite(input.cbrPct) || input.cbrPct < 1 || input.cbrPct > 60) {
    errors.push('Subgrade CBR must be between 1% and 60%.');
  }
  if (!Number.isFinite(input.trafficEsalMillions) || input.trafficEsalMillions <= 0) {
    errors.push('Design traffic (ESAL millions) must be positive.');
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      warnings,
      tangentLengthM: 0,
      curveLengthM: 0,
      externalDistanceM: 0,
      middleOrdinateM: 0,
      chordLengthM: 0,
      requiredSuperelevationPct: 0,
      minSafeRadiusM: 0,
      recommendedBaseMm: 0,
      recommendedSubbaseMm: 0,
      recommendedAsphaltMm: 0,
      totalPavementMm: 0,
    };
  }

  const deltaRad = (input.deflectionAngleDeg * Math.PI) / 180;
  const R = input.radiusM;
  const tangentLengthM = R * Math.tan(deltaRad / 2);
  const curveLengthM = R * deltaRad;
  const externalDistanceM = R * (1 / Math.cos(deltaRad / 2) - 1);
  const middleOrdinateM = R * (1 - Math.cos(deltaRad / 2));
  const chordLengthM = 2 * R * Math.sin(deltaRad / 2);

  // AASHTO Green Book: e + f = V^2 / (127 * R)
  const ePlusF = (input.designSpeedKmh * input.designSpeedKmh) / (127 * R);
  const fDesign = input.designSpeedKmh >= 100 ? 0.12 : input.designSpeedKmh >= 70 ? 0.14 : 0.16;
  const eMaxDec = Math.min(0.1, Math.max(0.04, input.maxSuperelevationPct / 100));
  const minSafeRadiusM = (input.designSpeedKmh * input.designSpeedKmh) / (127 * (eMaxDec + fDesign));

  // Distribute e proportional up to eMaxDec
  const eRawPct = Math.max(2, Math.min(input.maxSuperelevationPct, (ePlusF - fDesign * 0.5) * 100));
  if (R < minSafeRadiusM) {
    warnings.push(
      `Radius ${R} m is below AASHTO minimum ${minSafeRadiusM.toFixed(1)} m for ${input.designSpeedKmh} km/h.`
    );
  }

  // Empirical AASHTO/TRL flexible pavement layer sizing from CBR & ESAL
  const esalLog = Math.max(0.1, Math.log10(input.trafficEsalMillions + 1));
  const recommendedAsphaltMm = Math.round((50 + esalLog * 65) / 5) * 5;
  const recommendedBaseMm = Math.round((150 + esalLog * 55) / 10) * 10;
  const cbrFactor = Math.max(0.8, 12 / (input.cbrPct + 2));
  const recommendedSubbaseMm = Math.round((150 * cbrFactor + esalLog * 40) / 10) * 10;

  return {
    ok: true,
    errors: [],
    warnings,
    tangentLengthM: Math.round(tangentLengthM * 100) / 100,
    curveLengthM: Math.round(curveLengthM * 100) / 100,
    externalDistanceM: Math.round(externalDistanceM * 100) / 100,
    middleOrdinateM: Math.round(middleOrdinateM * 100) / 100,
    chordLengthM: Math.round(chordLengthM * 100) / 100,
    requiredSuperelevationPct: Math.round(eRawPct * 100) / 100,
    minSafeRadiusM: Math.round(minSafeRadiusM * 10) / 10,
    recommendedBaseMm,
    recommendedSubbaseMm,
    recommendedAsphaltMm,
    totalPavementMm: recommendedAsphaltMm + recommendedBaseMm + recommendedSubbaseMm,
  };
}

// Module 12: Geotechnical Engineering
export interface GeotechInput {
  footingShape: 'strip' | 'square' | 'circular';
  widthM: number;
  depthM: number;
  unitWeightKnM3: number;
  cohesionKpa: number;
  frictionAngleDeg: number;
  factorOfSafety: number;
  passing200Pct: number;
  liquidLimitPct: number;
  plasticLimitPct: number;
}

export interface GeotechResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  uscsSymbol: string;
  uscsDescription: string;
  plasticityIndex: number;
  nc: number;
  nq: number;
  nGamma: number;
  qUltKpa: number;
  qAllowKpa: number;
  columnMaxLoadKnPerMOrKn: number;
}

export function evaluateGeotechBearingAndSoil(input: GeotechInput): GeotechResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(input.widthM) || input.widthM <= 0.3 || input.widthM > 25) {
    errors.push('Footing width B must be between 0.3 m and 25 m.');
  }
  if (!Number.isFinite(input.depthM) || input.depthM < 0.3 || input.depthM > 15) {
    errors.push('Embedment depth Df must be between 0.3 m and 15 m.');
  }
  if (!Number.isFinite(input.unitWeightKnM3) || input.unitWeightKnM3 < 10 || input.unitWeightKnM3 > 25) {
    errors.push('Soil unit weight γ must be between 10 and 25 kN/m³.');
  }
  if (!Number.isFinite(input.cohesionKpa) || input.cohesionKpa < 0) {
    errors.push('Cohesion c must be non-negative.');
  }
  if (!Number.isFinite(input.frictionAngleDeg) || input.frictionAngleDeg < 0 || input.frictionAngleDeg > 48) {
    errors.push('Friction angle φ must be between 0° and 48°.');
  }
  if (!Number.isFinite(input.factorOfSafety) || input.factorOfSafety < 1.5 || input.factorOfSafety > 6) {
    errors.push('Factor of safety must be between 1.5 and 6.0.');
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      warnings,
      uscsSymbol: 'N/A',
      uscsDescription: 'Invalid Inputs',
      plasticityIndex: 0,
      nc: 0,
      nq: 0,
      nGamma: 0,
      qUltKpa: 0,
      qAllowKpa: 0,
      columnMaxLoadKnPerMOrKn: 0,
    };
  }

  // USCS Soil Classification (ASTM D2487 simplified)
  const pi = Math.max(0, input.liquidLimitPct - input.plasticLimitPct);
  const aLinePi = 0.73 * (input.liquidLimitPct - 20);
  let uscsSymbol: string;
  let uscsDescription: string;

  if (input.passing200Pct >= 50) {
    if (input.liquidLimitPct >= 50) {
      uscsSymbol = pi >= aLinePi ? 'CH' : 'MH';
      uscsDescription = pi >= aLinePi ? 'Fat Clay (High Plasticity)' : 'Elastic Silt';
    } else {
      uscsSymbol = pi >= Math.max(7, aLinePi) ? 'CL' : 'ML';
      uscsDescription = pi >= Math.max(7, aLinePi) ? 'Lean Clay (Low Plasticity)' : 'Low-Plasticity Silt';
    }
  } else if (input.passing200Pct < 12) {
    uscsSymbol = 'SW';
    uscsDescription = 'Well-Graded Sand / Gravel';
  } else {
    uscsSymbol = pi >= Math.max(7, aLinePi) ? 'SC' : 'SM';
    uscsDescription = pi >= Math.max(7, aLinePi) ? 'Clayey Sand' : 'Silty Sand';
  }

  // Meyerhof / Terzaghi bearing capacity factors
  const phiRad = (input.frictionAngleDeg * Math.PI) / 180;
  const nq =
    input.frictionAngleDeg === 0
      ? 1
      : Math.exp(Math.PI * Math.tan(phiRad)) * Math.pow(Math.tan(Math.PI / 4 + phiRad / 2), 2);
  const nc = input.frictionAngleDeg === 0 ? 5.14 : (nq - 1) / Math.tan(phiRad);
  const nGamma = input.frictionAngleDeg === 0 ? 0 : 2 * (nq + 1) * Math.tan(phiRad);

  const qOverburden = input.unitWeightKnM3 * input.depthM;
  const shapeC = input.footingShape === 'strip' ? 1.0 : 1.3;
  const shapeG = input.footingShape === 'strip' ? 0.5 : input.footingShape === 'square' ? 0.4 : 0.3;

  const qUltKpa =
    shapeC * input.cohesionKpa * nc +
    qOverburden * nq +
    shapeG * input.unitWeightKnM3 * input.widthM * nGamma;
  const qAllowKpa = qUltKpa / input.factorOfSafety;

  const areaOrWidth =
    input.footingShape === 'strip'
      ? input.widthM
      : input.footingShape === 'square'
      ? input.widthM * input.widthM
      : (Math.PI * input.widthM * input.widthM) / 4;

  if (qAllowKpa < 100) {
    warnings.push('Allowable bearing pressure < 100 kPa — evaluate mat raft or deep pile foundation.');
  }

  return {
    ok: true,
    errors: [],
    warnings,
    uscsSymbol,
    uscsDescription,
    plasticityIndex: Math.round(pi * 10) / 10,
    nc: Math.round(nc * 100) / 100,
    nq: Math.round(nq * 100) / 100,
    nGamma: Math.round(nGamma * 100) / 100,
    qUltKpa: Math.round(qUltKpa * 10) / 10,
    qAllowKpa: Math.round(qAllowKpa * 10) / 10,
    columnMaxLoadKnPerMOrKn: Math.round(qAllowKpa * areaOrWidth * 10) / 10,
  };
}

// Module 13: Water & Environmental Hydraulics
export interface HydraulicsInput {
  channelShape: 'trapezoidal' | 'circular';
  bottomWidthOrDiaM: number;
  flowDepthM: number;
  sideSlopeZ: number;
  slopePct: number;
  manningN: number;
  catchmentAreaHa: number;
  runoffCoeffC: number;
  rainfallMmHr: number;
  pumpTotalHeadM: number;
  pumpEfficiencyPct: number;
}

export interface HydraulicsResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  flowAreaM2: number;
  wettedPerimeterM: number;
  hydraulicRadiusM: number;
  velocityMs: number;
  channelCapacityM3s: number;
  stormRunoffM3s: number;
  capacityStatus: 'ADEQUATE' | 'SURCHARGE';
  pumpPowerKw: number;
}

export function evaluateHydraulicsAndStormwater(input: HydraulicsInput): HydraulicsResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(input.bottomWidthOrDiaM) || input.bottomWidthOrDiaM <= 0.1) {
    errors.push('Channel width / pipe diameter must be > 0.1 m.');
  }
  if (!Number.isFinite(input.flowDepthM) || input.flowDepthM <= 0.05) {
    errors.push('Flow depth must be > 0.05 m.');
  }
  if (!Number.isFinite(input.slopePct) || input.slopePct <= 0.01) {
    errors.push('Longitudinal bed slope must be > 0.01%.');
  }
  if (!Number.isFinite(input.manningN) || input.manningN < 0.008 || input.manningN > 0.15) {
    errors.push('Manning roughness n must be between 0.008 and 0.150.');
  }
  if (input.channelShape === 'circular' && input.flowDepthM > input.bottomWidthOrDiaM) {
    errors.push('Flow depth in circular pipe cannot exceed internal pipe diameter D.');
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      warnings,
      flowAreaM2: 0,
      wettedPerimeterM: 0,
      hydraulicRadiusM: 0,
      velocityMs: 0,
      channelCapacityM3s: 0,
      stormRunoffM3s: 0,
      capacityStatus: 'SURCHARGE',
      pumpPowerKw: 0,
    };
  }

  let flowAreaM2: number;
  let wettedPerimeterM: number;

  if (input.channelShape === 'trapezoidal') {
    const b = input.bottomWidthOrDiaM;
    const y = input.flowDepthM;
    const z = Math.max(0, input.sideSlopeZ);
    flowAreaM2 = (b + z * y) * y;
    wettedPerimeterM = b + 2 * y * Math.sqrt(1 + z * z);
  } else {
    const D = input.bottomWidthOrDiaM;
    const r = D / 2;
    const y = Math.min(D, input.flowDepthM);
    const theta = 2 * Math.acos(Math.max(-1, Math.min(1, (r - y) / r)));
    flowAreaM2 = (r * r * (theta - Math.sin(theta))) / 2;
    wettedPerimeterM = r * theta;
  }

  const R = wettedPerimeterM > 0 ? flowAreaM2 / wettedPerimeterM : 0;
  const S = input.slopePct / 100;
  const velocityMs = (1 / input.manningN) * Math.pow(R, 2 / 3) * Math.sqrt(S);
  const channelCapacityM3s = flowAreaM2 * velocityMs;

  // Rational Method: Q = (C * i * A_ha) / 360
  const stormRunoffM3s = (input.runoffCoeffC * input.rainfallMmHr * input.catchmentAreaHa) / 360;
  const capacityStatus: 'ADEQUATE' | 'SURCHARGE' =
    channelCapacityM3s >= stormRunoffM3s ? 'ADEQUATE' : 'SURCHARGE';

  if (velocityMs < 0.6) {
    warnings.push('Self-cleansing velocity < 0.60 m/s — sediment deposition risk.');
  }
  if (velocityMs > 3.5) {
    warnings.push('High flow velocity > 3.50 m/s — check scour protection / concrete lining.');
  }
  if (capacityStatus === 'SURCHARGE') {
    warnings.push('Stormwater runoff exceeds channel/pipe capacity — increase section or slope.');
  }

  // Pump shaft kW = (rho * g * Q * H) / (1000 * eta)
  const qPump = stormRunoffM3s > 0 ? stormRunoffM3s : channelCapacityM3s;
  const eta = Math.max(0.25, Math.min(0.95, input.pumpEfficiencyPct / 100));
  const pumpPowerKw = (1000 * 9.81 * qPump * Math.max(1, input.pumpTotalHeadM)) / (1000 * eta);

  return {
    ok: true,
    errors: [],
    warnings,
    flowAreaM2: Math.round(flowAreaM2 * 1000) / 1000,
    wettedPerimeterM: Math.round(wettedPerimeterM * 1000) / 1000,
    hydraulicRadiusM: Math.round(R * 1000) / 1000,
    velocityMs: Math.round(velocityMs * 100) / 100,
    channelCapacityM3s: Math.round(channelCapacityM3s * 1000) / 1000,
    stormRunoffM3s: Math.round(stormRunoffM3s * 1000) / 1000,
    capacityStatus,
    pumpPowerKw: Math.round(pumpPowerKw * 100) / 100,
  };
}
