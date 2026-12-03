export type BeamSupportType = 'simply_supported' | 'cantilever' | 'fixed_fixed';

export interface BeamAnalysisInput {
  supportType: BeamSupportType;
  spanM: number; // Beam length L (m)
  udlKnPerM: number; // Uniformly distributed load w (kN/m)
  pointLoadKn: number; // Concentrated load P (kN)
  pointLoadPosM: number; // Position a from left support (m)
  widthMm: number; // Beam web width b (mm)
  depthMm: number; // Beam overall depth h (mm)
  fcMpa: number; // Concrete cylinder strength f'c (MPa)
  stations?: number; // Discretization count (default 120)
}

export interface BeamStationPoint {
  xM: number;
  shearKn: number;
  momentKnM: number;
  deflectionMm: number; // Downward positive (mm)
}

export interface BeamAnalysisResult {
  valid: boolean;
  error?: string;
  input: BeamAnalysisInput;
  reactionLeftKn: number;
  reactionRightKn: number;
  fixedMomentLeftKnM: number; // Hogging negative
  fixedMomentRightKnM: number; // Hogging negative
  maxShearKn: number;
  maxShearXM: number;
  maxPosMomentKnM: number;
  maxPosMomentXM: number;
  maxNegMomentKnM: number;
  maxNegMomentXM: number;
  maxDeflectionMm: number;
  maxDeflectionXM: number;
  allowableDeflectionMm: number; // L/360 (simply/fixed) or L/180 (cantilever)
  deflectionRatioLabel: string; // e.g. "L / 642"
  serviceabilityPass: boolean;
  ecMpa: number;
  inertiaMm4: number;
  eiKnM2: number;
  points: BeamStationPoint[];
}

function roundTo(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Exact analytical Euler-Bernoulli structural beam solver for:
 * - Simply Supported (Pin–Roller)
 * - Cantilever (Fixed Left – Free Right)
 * - Fixed-Fixed (Statically Indeterminate)
 * under combined UDL (w, kN/m) and Point Load (P, kN at x = a),
 * returning Shear V(x), Bending Moment M(x), Elastic Deflection δ(x),
 * and ACI 318-19 serviceability check.
 */
export function analyzeStructuralBeam(raw: BeamAnalysisInput): BeamAnalysisResult {
  const L = Number(raw.spanM);
  const w = Number(raw.udlKnPerM);
  const P = Number(raw.pointLoadKn);
  const b = Number(raw.widthMm);
  const h = Number(raw.depthMm);
  const fc = Number(raw.fcMpa);
  const steps = Math.max(24, Math.min(240, Math.round(raw.stations ?? 120)));

  if (!Number.isFinite(L) || L <= 0.2 || L > 40) {
    return invalidResult(raw, 'Span length L must be between 0.2 m and 40 m.');
  }
  if (!Number.isFinite(w) || w < 0 || !Number.isFinite(P) || P < 0) {
    return invalidResult(raw, 'Loads w and P must be non-negative numbers.');
  }
  if (!Number.isFinite(b) || b < 100 || !Number.isFinite(h) || h < 150) {
    return invalidResult(raw, 'Beam section must be at least 100 mm × 150 mm.');
  }
  if (!Number.isFinite(fc) || fc < 15 || fc > 80) {
    return invalidResult(raw, "Concrete f'c must be between 15 MPa and 80 MPa.");
  }

  const a = Math.max(0, Math.min(L, Number.isFinite(raw.pointLoadPosM) ? raw.pointLoadPosM : L / 2));
  const bLen = L - a;

  // ACI 318-19 §19.2.2.1: Ec = 4700 * sqrt(f'c) MPa
  const ecMpa = 4700 * Math.sqrt(fc);
  // Gross moment of inertia Ig = b * h^3 / 12 (mm^4)
  const inertiaMm4 = (b * h ** 3) / 12;
  // Convert EI to kN·m²: (MPa = N/mm²) * mm⁴ = N·mm² -> * 1e-9 = kN·m²
  const eiKnM2 = Math.max(1, ecMpa * inertiaMm4 * 1e-9);

  let rLeft: number;
  let rRight: number;
  let mLeft: number; // End moment at x=0 (hogging is negative)
  let mRight: number; // End moment at x=L (hogging is negative)

  if (raw.supportType === 'simply_supported') {
    rLeft = (w * L) / 2 + (P * bLen) / L;
    rRight = (w * L) / 2 + (P * a) / L;
    mLeft = 0;
    mRight = 0;
  } else if (raw.supportType === 'cantilever') {
    rLeft = w * L + P;
    rRight = 0;
    mLeft = -((w * L ** 2) / 2 + P * a);
    mRight = 0;
  } else {
    // Fixed-Fixed statically indeterminate beam (exact closed-form)
    const mLeftUdl = -(w * L ** 2) / 12;
    const mRightUdl = -(w * L ** 2) / 12;
    const mLeftP = -(P * a * bLen ** 2) / L ** 2;
    const mRightP = -(P * a ** 2 * bLen) / L ** 2;
    mLeft = mLeftUdl + mLeftP;
    mRight = mRightUdl + mRightP;
    rLeft = (w * L) / 2 + (P * bLen ** 2 * (3 * a + bLen)) / L ** 3;
    rRight = w * L + P - rLeft;
  }

  // Evaluate V(x), M(x), and exact elastic deflection δ(x) (downward positive, in mm)
  const points: BeamStationPoint[] = [];
  let maxShearAbs = -1;
  let maxShearKn = 0;
  let maxShearXM = 0;
  let maxPosMomentKnM = 0;
  let maxPosMomentXM = 0;
  let maxNegMomentKnM = 0;
  let maxNegMomentXM = 0;
  let maxDeflectionMm = 0;
  let maxDeflectionXM = 0;

  for (let i = 0; i <= steps; i += 1) {
    const x = (L * i) / steps;
    const pastP = x >= a - 1e-9 && P > 0 && !(a === 0 && i === 0);

    // Exact shear & moment from free-body equilibrium on [0, x]
    // For x right at a, use left-side limit if before midpoint or exact step jump
    const shear = rLeft - w * x - (x > a + 1e-9 ? P : 0);
    const moment = mLeft + rLeft * x - (w * x ** 2) / 2 - (pastP ? P * (x - a) : 0);

    // Exact analytical elastic deflection (m, downward positive) via superposition
    let deflM: number;
    if (raw.supportType === 'simply_supported') {
      const deflUdl = (w * x * (L ** 3 - 2 * L * x ** 2 + x ** 3)) / (24 * eiKnM2);
      let deflP = 0;
      if (P > 0 && a > 0 && bLen > 0) {
        if (x <= a) {
          deflP = (P * bLen * x * (L ** 2 - bLen ** 2 - x ** 2)) / (6 * L * eiKnM2);
        } else {
          const xRight = L - x;
          deflP = (P * a * xRight * (L ** 2 - a ** 2 - xRight ** 2)) / (6 * L * eiKnM2);
        }
      }
      deflM = deflUdl + deflP;
    } else if (raw.supportType === 'cantilever') {
      const deflUdl = (w * x ** 2 * (6 * L ** 2 - 4 * L * x + x ** 2)) / (24 * eiKnM2);
      let deflP = 0;
      if (P > 0 && a > 0) {
        if (x <= a) {
          deflP = (P * x ** 2 * (3 * a - x)) / (6 * eiKnM2);
        } else {
          deflP = (P * a ** 2 * (3 * x - a)) / (6 * eiKnM2);
        }
      }
      deflM = deflUdl + deflP;
    } else {
      // Fixed-Fixed beam exact elastic deflection
      const deflUdl = (w * x ** 2 * (L - x) ** 2) / (24 * eiKnM2);
      let deflP = 0;
      if (P > 0 && a > 0 && bLen > 0) {
        if (x <= a) {
          deflP =
            (P * bLen ** 2 * x ** 2 * (3 * a * L - (3 * a + bLen) * x)) /
            (6 * L ** 3 * eiKnM2);
        } else {
          const xRight = L - x;
          deflP =
            (P * a ** 2 * xRight ** 2 * (3 * bLen * L - (3 * bLen + a) * xRight)) /
            (6 * L ** 3 * eiKnM2);
        }
      }
      deflM = deflUdl + deflP;
    }

    const deflMm = Math.max(0, deflM * 1000);

    if (Math.abs(shear) > maxShearAbs) {
      maxShearAbs = Math.abs(shear);
      maxShearKn = shear;
      maxShearXM = x;
    }
    if (moment > maxPosMomentKnM) {
      maxPosMomentKnM = moment;
      maxPosMomentXM = x;
    }
    if (moment < maxNegMomentKnM) {
      maxNegMomentKnM = moment;
      maxNegMomentXM = x;
    }
    if (deflMm > maxDeflectionMm) {
      maxDeflectionMm = deflMm;
      maxDeflectionXM = x;
    }

    points.push({
      xM: roundTo(x, 3),
      shearKn: roundTo(shear, 2),
      momentKnM: roundTo(moment, 2),
      deflectionMm: roundTo(deflMm, 3),
    });
  }

  // Also check end reactions for max shear magnitude
  if (Math.abs(rRight) > maxShearAbs && raw.supportType !== 'cantilever') {
    maxShearKn = -rRight;
    maxShearXM = L;
  }

  const limitDenominator = raw.supportType === 'cantilever' ? 180 : 360;
  const allowableDeflectionMm = roundTo((L * 1000) / limitDenominator, 2);
  const serviceabilityPass = maxDeflectionMm <= allowableDeflectionMm + 1e-6;
  const actualRatio =
    maxDeflectionMm > 0.001 ? Math.round((L * 1000) / maxDeflectionMm) : 9999;
  const deflectionRatioLabel =
    maxDeflectionMm > 0.001 ? `L / ${actualRatio.toLocaleString('en-US')}` : 'L / >9,999';

  return {
    valid: true,
    input: { ...raw, pointLoadPosM: a },
    reactionLeftKn: roundTo(rLeft, 2),
    reactionRightKn: roundTo(rRight, 2),
    fixedMomentLeftKnM: roundTo(mLeft, 2),
    fixedMomentRightKnM: roundTo(mRight, 2),
    maxShearKn: roundTo(maxShearKn, 2),
    maxShearXM: roundTo(maxShearXM, 2),
    maxPosMomentKnM: roundTo(maxPosMomentKnM, 2),
    maxPosMomentXM: roundTo(maxPosMomentXM, 2),
    maxNegMomentKnM: roundTo(maxNegMomentKnM, 2),
    maxNegMomentXM: roundTo(maxNegMomentXM, 2),
    maxDeflectionMm: roundTo(maxDeflectionMm, 2),
    maxDeflectionXM: roundTo(maxDeflectionXM, 2),
    allowableDeflectionMm,
    deflectionRatioLabel,
    serviceabilityPass,
    ecMpa: roundTo(ecMpa, 0),
    inertiaMm4: Math.round(inertiaMm4),
    eiKnM2: roundTo(eiKnM2, 1),
    points,
  };
}

function invalidResult(input: BeamAnalysisInput, error: string): BeamAnalysisResult {
  return {
    valid: false,
    error,
    input,
    reactionLeftKn: 0,
    reactionRightKn: 0,
    fixedMomentLeftKnM: 0,
    fixedMomentRightKnM: 0,
    maxShearKn: 0,
    maxShearXM: 0,
    maxPosMomentKnM: 0,
    maxPosMomentXM: 0,
    maxNegMomentKnM: 0,
    maxNegMomentXM: 0,
    maxDeflectionMm: 0,
    maxDeflectionXM: 0,
    allowableDeflectionMm: 0,
    deflectionRatioLabel: '—',
    serviceabilityPass: false,
    ecMpa: 0,
    inertiaMm4: 0,
    eiKnM2: 0,
    points: [],
  };
}

export function buildBeamStationsCsv(result: BeamAnalysisResult, projectCode: string): string {
  const headers = [
    'Project Code',
    'Support Type',
    'Station x (m)',
    'Shear Force V (kN)',
    'Bending Moment M (kN.m)',
    'Deflection delta (mm)',
  ];
  const rows = [headers.join(',')];
  for (const pt of result.points) {
    rows.push(
      [
        projectCode,
        result.input.supportType,
        pt.xM.toFixed(3),
        pt.shearKn.toFixed(2),
        pt.momentKnM.toFixed(2),
        pt.deflectionMm.toFixed(3),
      ].join(',')
    );
  }
  return rows.join('\n');
}
