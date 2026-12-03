import type { DesignCode } from '../types/domain';

export interface BeamDesignInput {
  designCode: DesignCode;
  spanM: number;
  widthMm: number;
  depthMm: number;
  coverMm: number;
  fcMPa: number;
  fyMPa: number;
  deadLoadKnPerM: number;
  liveLoadKnPerM: number;
  mainBarDiaMm: number;
  stirrupDiaMm: number;
}

export interface DiagramSample {
  xM: number;
  shearKn: number;
  momentKnm: number;
}

export interface BbsRow {
  mark: string;
  member: string;
  barDiaMm: number;
  count: number;
  cutLengthM: number;
  totalLengthM: number;
  unitWeightKgPerM: number;
  totalWeightKg: number;
}

export interface BeamDesignBasis {
  code: DesignCode;
  edition: string;
  loadCombination: string;
  concreteStrengthSymbol: string;
  resistanceMomentLabel: string;
  concreteShearLabel: string;
  partialFactors: {
    gammaG: number;
    gammaQ: number;
    gammaC?: number;
    gammaS?: number;
    alphaCc?: number;
    phiFlex?: number;
    phiShear?: number;
  };
  neutralAxisRatio: number;
  neutralAxisLimit: number;
  leverArmMm: number;
  tensileStrainEt?: number;
  shearReinforcementRequired: boolean;
  shearCapacityKn: number;
  maxStrutShearKn: number;
  assumptions: string[];
  limitations: string[];
}

export interface BeamDesignResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  factoredLoadKnPerM: number;
  effectiveDepthMm: number;
  maxMomentKnm: number;
  maxShearKn: number;
  phiMnKnm: number;
  phiVcKn: number;
  requiredAstMm2: number;
  providedAstMm2: number;
  barCount: number;
  stirrupSpacingMm: number;
  flexureUtilization: number;
  shearUtilization: number;
  status: 'PASS' | 'FAIL';
  designBasis: BeamDesignBasis;
  diagramSamples: DiagramSample[];
  bbs: BbsRow[];
  totalSteelKg: number;
}

export function barAreaMm2(diaMm: number): number {
  return (Math.PI * diaMm * diaMm) / 4;
}

export function barUnitWeightKgPerM(diaMm: number): number {
  // Steel density 7850 kg/m³ -> d² / 162.2
  return Math.round(((diaMm * diaMm) / 162.2) * 1000) / 1000;
}

function emptyDesignBasis(code: DesignCode): BeamDesignBasis {
  return {
    code,
    edition: code === 'Eurocode 2' ? 'EN 1992-1-1:2004' : 'ACI 318-19',
    loadCombination: code === 'Eurocode 2' ? '1.35 Gk + 1.50 Qk' : '1.20 D + 1.60 L',
    concreteStrengthSymbol: code === 'Eurocode 2' ? 'fck' : "f'c",
    resistanceMomentLabel: code === 'Eurocode 2' ? 'MRd' : 'φMn',
    concreteShearLabel: code === 'Eurocode 2' ? 'VRd,c' : 'φVc',
    partialFactors:
      code === 'Eurocode 2'
        ? { gammaG: 1.35, gammaQ: 1.5, gammaC: 1.5, gammaS: 1.15, alphaCc: 0.85 }
        : { gammaG: 1.2, gammaQ: 1.6, phiFlex: 0.9, phiShear: 0.75 },
    neutralAxisRatio: 0,
    neutralAxisLimit: code === 'Eurocode 2' ? 0.45 : 0.375,
    leverArmMm: 0,
    shearReinforcementRequired: false,
    shearCapacityKn: 0,
    maxStrutShearKn: 0,
    assumptions: [],
    limitations: [],
  };
}

interface InternalCodeSolution {
  factoredLoadKnPerM: number;
  maxMomentKnm: number;
  maxShearKn: number;
  resistanceMomentKnm: number;
  concreteShearKn: number;
  requiredAstMm2: number;
  providedAstMm2: number;
  barCount: number;
  stirrupSpacingMm: number;
  flexureUtilization: number;
  shearUtilization: number;
  sectionAdequate: boolean;
  designBasis: BeamDesignBasis;
}

function solveEurocode2Beam(
  input: BeamDesignInput,
  d: number,
  warnings: string[]
): InternalCodeSolution {
  // EN 1992-1-1:2004 Table 2.1N Partial Factors & §3.1.6 Material Design Strengths
  const gammaG = 1.35;
  const gammaQ = 1.5;
  const gammaC = 1.5;
  const gammaS = 1.15;
  const alphaCc = 0.85; // Standard conservative long-term compressive coefficient (EC2 §3.1.6(1))

  const fck = input.fcMPa; // Characteristic cylinder strength fck (MPa)
  const fyk = input.fyMPa; // Characteristic yield strength fyk (MPa)
  const fcd = (alphaCc * fck) / gammaC;
  const fyd = fyk / gammaS;

  // EN 1992-1-1 §3.1.7(3): Equivalent rectangular stress block factors
  const lambda = fck <= 50 ? 0.8 : 0.8 - (fck - 50) / 400;
  const eta = fck <= 50 ? 1.0 : 1.0 - (fck - 50) / 200;

  // Singly reinforced ductility limit x/d without moment redistribution
  const xdLimit = fck <= 50 ? 0.45 : 0.35;
  const omegaLimit = lambda * xdLimit;
  const muLimit = omegaLimit * (1 - 0.5 * omegaLimit);

  const wu = gammaG * input.deadLoadKnPerM + gammaQ * input.liveLoadKnPerM;
  const L = input.spanM;
  const mEdKnm = (wu * L * L) / 8;
  const vEdKn = (wu * L) / 2;

  const b = input.widthMm;
  const mEdNmm = mEdKnm * 1e6;
  const mu = mEdNmm / (b * d * d * eta * fcd);

  let flexureSectionOk = true;
  let reqLeverArmMm: number;

  if (mu > muLimit || 1 - 2 * mu <= 0) {
    flexureSectionOk = false;
    warnings.push(
      `Applied moment exceeds EN 1992-1-1 singly-reinforced ductility limit (μ=${mu.toFixed(
        3
      )} > μ_lim=${muLimit.toFixed(
        3
      )}, x/d > ${xdLimit}); compression steel or larger section is required.`
    );
    reqLeverArmMm = d * (1 - 0.5 * omegaLimit);
  } else {
    const omegaReq = 1 - Math.sqrt(1 - 2 * mu);
    reqLeverArmMm = Math.min(0.95 * d, d * (1 - 0.5 * omegaReq));
  }

  // EN 1992-1-1 §9.2.1.1 Minimum & Maximum Tension Reinforcement
  const fctm =
    fck <= 50
      ? 0.3 * Math.pow(fck, 2 / 3)
      : 2.12 * Math.log(1 + (fck + 8) / 10);
  const asMinMm2 = Math.max(0.26 * (fctm / fyk) * b * d, 0.0013 * b * d);
  const asMaxMm2 = 0.04 * b * input.depthMm;

  const asCalcMm2 = reqLeverArmMm > 0 ? mEdNmm / (fyd * reqLeverArmMm) : asMinMm2;
  const requiredAstMm2 = Math.max(asCalcMm2, asMinMm2);

  const singleBarArea = barAreaMm2(input.mainBarDiaMm);
  const barCount = Math.max(2, Math.ceil(requiredAstMm2 / singleBarArea));
  const providedAstMm2 = barCount * singleBarArea;

  if (providedAstMm2 > asMaxMm2) {
    flexureSectionOk = false;
    warnings.push(
      `Provided Ast (${providedAstMm2.toFixed(0)} mm²) exceeds EN 1992-1-1 §9.2.1.1 maximum 4% gross area limit (${asMaxMm2.toFixed(0)} mm²).`
    );
  }

  // Provided flexural resistance MRd from equilibrium of provided Ast
  const xProvMm = (providedAstMm2 * fyd) / (eta * fcd * lambda * b);
  const xdProv = xProvMm / d;
  if (xdProv > xdLimit) {
    flexureSectionOk = false;
    warnings.push(
      `Provided reinforcement ratio yields neutral axis ratio x/d=${xdProv.toFixed(
        3
      )} exceeding EC2 limit ${xdLimit.toFixed(2)}.`
    );
  }
  const zProvMm = Math.max(0.4 * d, d - 0.5 * lambda * Math.min(xProvMm, d / lambda));
  const mRdKnm = (providedAstMm2 * fyd * zProvMm) / 1e6;

  // EN 1992-1-1 §6.2.2 Concrete shear resistance without shear reinforcement (VRd,c)
  const cRdc = 0.18 / gammaC; // 0.12
  const kSize = Math.min(2.0, 1 + Math.sqrt(200 / d));
  const rhoL = Math.min(0.02, providedAstMm2 / (b * d));
  const vRdcTermMpa = cRdc * kSize * Math.pow(100 * rhoL * fck, 1 / 3);
  const vMinMpa = 0.035 * Math.pow(kSize, 1.5) * Math.sqrt(fck);
  const vRdcKn = (Math.max(vRdcTermMpa, vMinMpa) * b * d) / 1000;

  // EN 1992-1-1 §6.2.3 Variable Strut Inclination Shear Truss
  const zShearMm = 0.9 * d;
  const nu1 = 0.6 * (1 - fck / 250);
  const alphaCw = 1.0; // Non-prestressed member
  const vEdN = vEdKn * 1000;

  const vRdMax45Kn = (alphaCw * b * zShearMm * nu1 * fcd) / (2 * 1000);
  let cotTheta = 2.5;
  const vRdMax22Kn = (alphaCw * b * zShearMm * nu1 * fcd) / ((2.5 + 1 / 2.5) * 1000);

  let shearStrutOk = true;
  if (vEdKn > vRdMax45Kn) {
    shearStrutOk = false;
    cotTheta = 1.0;
    warnings.push(
      `Factored shear VEd (${vEdKn.toFixed(1)} kN) exceeds EN 1992-1-1 §6.2.3 maximum strut capacity VRd,max(θ=45°)=${vRdMax45Kn.toFixed(1)} kN; increase width or depth.`
    );
  } else if (vEdKn > vRdMax22Kn) {
    const sin2Theta = Math.min(1, (2 * vEdN) / (alphaCw * b * zShearMm * nu1 * fcd));
    const thetaRad = 0.5 * Math.asin(sin2Theta);
    cotTheta = Math.max(1.0, Math.min(2.5, 1 / Math.tan(thetaRad)));
  }

  const vRdMaxAtThetaKn =
    (alphaCw * b * zShearMm * nu1 * fcd) / ((cotTheta + 1 / cotTheta) * 1000);

  // EN 1992-1-1 §9.2.2 Minimum & Required Shear Links
  const fywd = fyk / gammaS;
  const rhoWmin = (0.08 * Math.sqrt(fck)) / fyk;
  const aswPerSMin = rhoWmin * b; // mm²/mm
  const shearReinfRequired = vEdKn > vRdcKn;
  const aswPerSReq = shearReinfRequired
    ? Math.max(aswPerSMin, vEdN / (zShearMm * fywd * cotTheta))
    : aswPerSMin;

  const avMm2 = 2 * barAreaMm2(input.stirrupDiaMm);
  const sMaxCodeMm = 0.75 * d; // EN 1992-1-1 §9.2.2(6)
  const rawSpacingMm = aswPerSReq > 0 ? avMm2 / aswPerSReq : Math.min(sMaxCodeMm, 300);
  const stirrupSpacingMm = Math.max(
    75,
    Math.min(Math.floor(Math.min(rawSpacingMm, sMaxCodeMm, 300) / 25) * 25, 300)
  );

  const vRdsKn = ((avMm2 / stirrupSpacingMm) * zShearMm * fywd * cotTheta) / 1000;
  // Under EC2 §6.2.3, when VEd > VRd,c, truss capacity is min(VRd,s, VRd,max); VRd,c is NOT added to VRd,s
  const designShearCapacityKn = shearReinfRequired
    ? Math.min(vRdsKn, vRdMaxAtThetaKn)
    : Math.max(vRdcKn, Math.min(vRdsKn, vRdMaxAtThetaKn));

  const flexureUtilization = mRdKnm > 0 ? mEdKnm / mRdKnm : 9.99;
  const shearUtilization = designShearCapacityKn > 0 ? vEdKn / designShearCapacityKn : 9.99;

  return {
    factoredLoadKnPerM: wu,
    maxMomentKnm: mEdKnm,
    maxShearKn: vEdKn,
    resistanceMomentKnm: mRdKnm,
    concreteShearKn: vRdcKn,
    requiredAstMm2,
    providedAstMm2,
    barCount,
    stirrupSpacingMm,
    flexureUtilization,
    shearUtilization,
    sectionAdequate: flexureSectionOk && shearStrutOk && flexureUtilization <= 1 && shearUtilization <= 1,
    designBasis: {
      code: input.designCode,
      edition: 'EN 1992-1-1:2004 (Eurocode 2)',
      loadCombination: '1.35 Gk + 1.50 Qk (STR/GEO Set B)',
      concreteStrengthSymbol: 'fck',
      resistanceMomentLabel: 'MRd',
      concreteShearLabel: 'VRd,c',
      partialFactors: {
        gammaG,
        gammaQ,
        gammaC,
        gammaS,
        alphaCc,
      },
      neutralAxisRatio: Math.round(xdProv * 1000) / 1000,
      neutralAxisLimit: xdLimit,
      leverArmMm: Math.round(zProvMm * 10) / 10,
      shearReinforcementRequired: shearReinfRequired,
      shearCapacityKn: Math.round(designShearCapacityKn * 100) / 100,
      maxStrutShearKn: Math.round(vRdMax45Kn * 100) / 100,
      assumptions: [
        `Uses EN 1992-1-1 partial factors γc=${gammaC}, γs=${gammaS}, and long-term compressive coefficient αcc=${alphaCc} (fcd=${fcd.toFixed(2)} MPa, fyd=${fyd.toFixed(1)} MPa).`,
        `Input strength fc=${fck} MPa is interpreted as 28-day characteristic cylinder strength fck; stress block uses λ=${lambda.toFixed(3)}, η=${eta.toFixed(3)}.`,
        `Shear truss uses EN 1992-1-1 §6.2.3 variable strut inclination (cot θ=${cotTheta.toFixed(2)}) with z=0.9d and αcw=1.0; VRd,c is not added to VRd,s when shear links are required.`,
      ],
      limitations: [
        'Singly-reinforced rectangular section only; compression reinforcement (x/d > limit) and torsion/axial load interactions are excluded.',
        'Deflection (span/depth), crack-width control (§7.3), and end anchorage lengths require separate detailing verification.',
      ],
    },
  };
}

function solveAci318Beam(
  input: BeamDesignInput,
  d: number,
  warnings: string[]
): InternalCodeSolution {
  // ACI 318-19 / Pakistan Building Code (PBC-21 Concrete Provisions)
  const gammaG = 1.2;
  const gammaQ = 1.6;
  const phiShear = 0.75;
  const esMpa = 200000;

  const fc = input.fcMPa;
  const fy = input.fyMPa;
  // ACI 318-19 §22.2.2.4.3 stress block factor beta1
  const beta1 = fc <= 28 ? 0.85 : Math.max(0.65, 0.85 - (0.05 * (fc - 28)) / 7);

  const wu = gammaG * input.deadLoadKnPerM + gammaQ * input.liveLoadKnPerM;
  const L = input.spanM;
  const muKnm = (wu * L * L) / 8;
  const vuKn = (wu * L) / 2;

  const b = input.widthMm;
  const muNmm = muKnm * 1e6;

  // Initial sizing assumes tension-controlled phi = 0.90
  const phiTarget = 0.9;
  const rn = muNmm / (phiTarget * b * d * d);
  const fcTerm = 0.85 * fc;
  const radical = 1 - (2 * rn) / fcTerm;

  let flexureSectionOk = true;
  let rhoReq: number;
  if (radical <= 0) {
    flexureSectionOk = false;
    warnings.push(
      'Section depth is under-sized for singly reinforced ACI 318 capacity; increase depth, width, or f\'c.'
    );
    rhoReq = 0.025;
  } else {
    rhoReq = (fcTerm / fy) * (1 - Math.sqrt(radical));
  }

  // ACI 318-19 §9.6.1.2 Minimum flexural steel
  const rhoMin = Math.max(1.4 / fy, (0.25 * Math.sqrt(fc)) / fy);
  const requiredAstMm2 = Math.max(rhoReq, rhoMin) * b * d;

  const singleBarArea = barAreaMm2(input.mainBarDiaMm);
  const barCount = Math.max(2, Math.ceil(requiredAstMm2 / singleBarArea));
  const providedAstMm2 = barCount * singleBarArea;

  const aMm = (providedAstMm2 * fy) / (0.85 * fc * b);
  const cMm = aMm / beta1;
  const cdRatio = cMm / d;
  const epsTy = fy / esMpa;
  const epsT = cMm > 0 ? 0.003 * ((d - cMm) / cMm) : 0.02;

  // ACI 318-19 Table 21.2.2 & §9.3.3.1 tension-controlled check
  const tensionControlledThreshold = epsTy + 0.003;
  let phiFlex = 0.9;
  if (epsT < epsTy) {
    phiFlex = 0.65;
    flexureSectionOk = false;
    warnings.push(
      `Net tensile strain εt=${epsT.toFixed(4)} <= εty (${epsTy.toFixed(
        4
      )}); violates ACI 318-19 §9.3.3.1 beam ductility requirement.`
    );
  } else if (epsT < tensionControlledThreshold) {
    phiFlex = 0.65 + (0.25 * (epsT - epsTy)) / 0.003;
    if (epsT < 0.004) {
      flexureSectionOk = false;
    }
    warnings.push(
      `Section is in ACI 318-19 transition zone (εt=${epsT.toFixed(
        4
      )} < ${tensionControlledThreshold.toFixed(4)}); φ reduced to ${phiFlex.toFixed(3)}.`
    );
  }

  const phiMnKnm = (phiFlex * providedAstMm2 * fy * Math.max(0.2 * d, d - aMm / 2)) / 1e6;

  // ACI 318-19 §22.5 Simplified Concrete Shear Capacity Vc = 0.17 * λ * sqrt(f'c) * bw * d
  const vcKn = (0.17 * Math.sqrt(fc) * b * d) / 1000;
  const phiVcKn = phiShear * vcKn;
  const vsMaxKn = (0.66 * Math.sqrt(fc) * b * d) / 1000; // ACI §22.5.1.2

  const avMm2 = 2 * barAreaMm2(input.stirrupDiaMm);
  const vsReqKn = Math.max(0, vuKn / phiShear - vcKn);
  let shearStrutOk = true;
  if (vsReqKn > vsMaxKn) {
    shearStrutOk = false;
    warnings.push(
      `Required stirrup shear Vs (${vsReqKn.toFixed(1)} kN) exceeds ACI 318-19 §22.5.1.2 upper limit Vs,max=${vsMaxKn.toFixed(1)} kN.`
    );
  }

  // ACI §9.6.3.3 Minimum stirrup spacing & §9.7.6.2.2 Maximum spacing
  const avPerSMin = Math.max((0.062 * Math.sqrt(fc) * b) / fy, (0.35 * b) / fy);
  const sMaxByMinSteel = avPerSMin > 0 ? avMm2 / avPerSMin : 300;
  const highShearThresholdKn = (0.33 * Math.sqrt(fc) * b * d) / 1000;
  const sMaxByCodeMm = vsReqKn > highShearThresholdKn ? Math.min(d / 4, 300) : Math.min(d / 2, 600);

  const rawSpacingReq = vsReqKn > 0.1 ? (avMm2 * fy * d) / (vsReqKn * 1000) : sMaxByCodeMm;
  const shearReinfRequired = vuKn > 0.5 * phiVcKn;
  const controllingMaxMm = shearReinfRequired
    ? Math.min(rawSpacingReq, sMaxByMinSteel, sMaxByCodeMm, 300)
    : Math.min(sMaxByCodeMm, 300);
  const stirrupSpacingMm = Math.max(75, Math.floor(controllingMaxMm / 25) * 25);

  const vsProvidedKn = (avMm2 * fy * d) / (stirrupSpacingMm * 1000);
  const phiVnKn = phiShear * (vcKn + Math.min(vsProvidedKn, vsMaxKn));

  const flexureUtilization = phiMnKnm > 0 ? muKnm / phiMnKnm : 9.99;
  const shearUtilization = phiVnKn > 0 ? vuKn / phiVnKn : 9.99;

  return {
    factoredLoadKnPerM: wu,
    maxMomentKnm: muKnm,
    maxShearKn: vuKn,
    resistanceMomentKnm: phiMnKnm,
    concreteShearKn: phiVcKn,
    requiredAstMm2,
    providedAstMm2,
    barCount,
    stirrupSpacingMm,
    flexureUtilization,
    shearUtilization,
    sectionAdequate: flexureSectionOk && shearStrutOk && flexureUtilization <= 1 && shearUtilization <= 1,
    designBasis: {
      code: input.designCode,
      edition:
        input.designCode === 'Pakistan Building Code'
          ? 'PBC-21 (ACI 318-19 Concrete Provisions)'
          : 'ACI 318-19 (Strength Design)',
      loadCombination: '1.20 D + 1.60 L',
      concreteStrengthSymbol: "f'c",
      resistanceMomentLabel: 'φMn',
      concreteShearLabel: 'φVc',
      partialFactors: {
        gammaG,
        gammaQ,
        phiFlex: Math.round(phiFlex * 1000) / 1000,
        phiShear,
      },
      neutralAxisRatio: Math.round(cdRatio * 1000) / 1000,
      neutralAxisLimit: Math.round((0.003 / (0.003 + tensionControlledThreshold)) * 1000) / 1000,
      leverArmMm: Math.round((d - aMm / 2) * 10) / 10,
      tensileStrainEt: Math.round(epsT * 10000) / 10000,
      shearReinforcementRequired: shearReinfRequired,
      shearCapacityKn: Math.round(phiVnKn * 100) / 100,
      maxStrutShearKn: Math.round((phiShear * (vcKn + vsMaxKn)) * 100) / 100,
      assumptions: [
        `Uses ACI 318-19 strength reduction φ_flex=${phiFlex.toFixed(2)} (transition checked vs εty+0.003), φ_shear=${phiShear.toFixed(2)}, β1=${beta1.toFixed(3)}.`,
        'Normal-weight concrete (λ=1.0) and simplified shear Vc = 0.17√f\'c·bw·d without axial force.',
      ],
      limitations: [
        'Singly-reinforced rectangular beam only; excludes seismic special moment frame detailing (ACI Ch. 18 / PBC Seismic Zones) and serviceability crack/deflection checks.',
      ],
    },
  };
}

export function analyzeSimplySupportedRccBeam(input: BeamDesignInput): BeamDesignResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(input.spanM) || input.spanM <= 0 || input.spanM > 40) {
    errors.push('Beam span must be between 0.5 m and 40 m.');
  }
  if (!Number.isFinite(input.widthMm) || input.widthMm < 150 || input.widthMm > 2500) {
    errors.push('Beam width b must be between 150 mm and 2,500 mm.');
  }
  if (!Number.isFinite(input.depthMm) || input.depthMm < 200 || input.depthMm > 3500) {
    errors.push('Beam total depth h must be between 200 mm and 3,500 mm.');
  }
  if (!Number.isFinite(input.coverMm) || input.coverMm < 15 || input.coverMm > 100) {
    errors.push('Clear cover must be between 15 mm and 100 mm.');
  }
  if (!Number.isFinite(input.fcMPa) || input.fcMPa < 15 || input.fcMPa > 80) {
    errors.push('Concrete cylinder strength must be between 15 MPa and 80 MPa.');
  }
  if (!Number.isFinite(input.fyMPa) || input.fyMPa < 250 || input.fyMPa > 600) {
    errors.push('Steel yield strength must be between 250 MPa and 600 MPa.');
  }
  if (!Number.isFinite(input.deadLoadKnPerM) || input.deadLoadKnPerM < 0) {
    errors.push('Service dead load must be non-negative.');
  }
  if (!Number.isFinite(input.liveLoadKnPerM) || input.liveLoadKnPerM < 0) {
    errors.push('Service live load must be non-negative.');
  }

  const effectiveDepthMm = input.depthMm - input.coverMm - input.stirrupDiaMm - input.mainBarDiaMm / 2;
  if (effectiveDepthMm <= 80) {
    errors.push('Effective depth d is too small for the selected cover and bar diameters.');
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      warnings,
      factoredLoadKnPerM: 0,
      effectiveDepthMm: 0,
      maxMomentKnm: 0,
      maxShearKn: 0,
      phiMnKnm: 0,
      phiVcKn: 0,
      requiredAstMm2: 0,
      providedAstMm2: 0,
      barCount: 0,
      stirrupSpacingMm: 0,
      flexureUtilization: 0,
      shearUtilization: 0,
      status: 'FAIL',
      designBasis: emptyDesignBasis(input.designCode),
      diagramSamples: [],
      bbs: [],
      totalSteelKg: 0,
    };
  }

  const solution =
    input.designCode === 'Eurocode 2'
      ? solveEurocode2Beam(input, effectiveDepthMm, warnings)
      : solveAci318Beam(input, effectiveDepthMm, warnings);

  if (solution.barCount * (input.mainBarDiaMm + 25) + 2 * input.coverMm > input.widthMm) {
    warnings.push('Bottom tension bars may require two layers due to clear bar spacing limits.');
  }
  if (solution.flexureUtilization > 1 || solution.shearUtilization > 1) {
    warnings.push('Utilization exceeds 1.00 — increase beam depth, width, or rebar size.');
  }

  // 21-point SFD & BMD samples
  const L = input.spanM;
  const diagramSamples: DiagramSample[] = [];
  for (let i = 0; i <= 20; i++) {
    const x = (i / 20) * L;
    const shearKn = solution.maxShearKn - solution.factoredLoadKnPerM * x;
    const momentKnm = (solution.factoredLoadKnPerM * x * (L - x)) / 2;
    diagramSamples.push({
      xM: Math.round(x * 1000) / 1000,
      shearKn: Math.round(shearKn * 100) / 100,
      momentKnm: Math.round(momentKnm * 100) / 100,
    });
  }

  // Bar Bending Schedule (Bottom tension bars, top hanger bars, 2-leg stirrups)
  const devHookM = (12 * input.mainBarDiaMm) / 1000;
  const mainCutLenM = L + 0.4 + 2 * devHookM;
  const topHangerDia = Math.max(12, Math.min(16, input.mainBarDiaMm - 4));
  const topCutLenM = L + 0.35;
  const stirrupInnerW = Math.max(0.08, (input.widthMm - 2 * input.coverMm) / 1000);
  const stirrupInnerH = Math.max(0.1, (input.depthMm - 2 * input.coverMm) / 1000);
  const stirrupCutLenM = 2 * (stirrupInnerW + stirrupInnerH) + (20 * input.stirrupDiaMm) / 1000;
  const stirrupCount = Math.ceil((L * 1000) / solution.stirrupSpacingMm) + 1;

  const bbs: BbsRow[] = [
    {
      mark: 'B1',
      member: 'Bottom Tension Main Bars',
      barDiaMm: input.mainBarDiaMm,
      count: solution.barCount,
      cutLengthM: Math.round(mainCutLenM * 100) / 100,
      totalLengthM: Math.round(solution.barCount * mainCutLenM * 100) / 100,
      unitWeightKgPerM: barUnitWeightKgPerM(input.mainBarDiaMm),
      totalWeightKg:
        Math.round(solution.barCount * mainCutLenM * barUnitWeightKgPerM(input.mainBarDiaMm) * 10) /
        10,
    },
    {
      mark: 'T1',
      member: 'Top Hanger / Anchor Bars',
      barDiaMm: topHangerDia,
      count: 2,
      cutLengthM: Math.round(topCutLenM * 100) / 100,
      totalLengthM: Math.round(2 * topCutLenM * 100) / 100,
      unitWeightKgPerM: barUnitWeightKgPerM(topHangerDia),
      totalWeightKg: Math.round(2 * topCutLenM * barUnitWeightKgPerM(topHangerDia) * 10) / 10,
    },
    {
      mark: 'S1',
      member: `Closed Stirrups @ ${solution.stirrupSpacingMm} mm c/c`,
      barDiaMm: input.stirrupDiaMm,
      count: stirrupCount,
      cutLengthM: Math.round(stirrupCutLenM * 100) / 100,
      totalLengthM: Math.round(stirrupCount * stirrupCutLenM * 100) / 100,
      unitWeightKgPerM: barUnitWeightKgPerM(input.stirrupDiaMm),
      totalWeightKg:
        Math.round(stirrupCount * stirrupCutLenM * barUnitWeightKgPerM(input.stirrupDiaMm) * 10) /
        10,
    },
  ];

  const totalSteelKg = Math.round(bbs.reduce((sum, r) => sum + r.totalWeightKg, 0) * 10) / 10;

  return {
    ok: true,
    errors: [],
    warnings,
    factoredLoadKnPerM: Math.round(solution.factoredLoadKnPerM * 100) / 100,
    effectiveDepthMm: Math.round(effectiveDepthMm * 10) / 10,
    maxMomentKnm: Math.round(solution.maxMomentKnm * 100) / 100,
    maxShearKn: Math.round(solution.maxShearKn * 100) / 100,
    phiMnKnm: Math.round(solution.resistanceMomentKnm * 100) / 100,
    phiVcKn: Math.round(solution.concreteShearKn * 100) / 100,
    requiredAstMm2: Math.round(solution.requiredAstMm2 * 10) / 10,
    providedAstMm2: Math.round(solution.providedAstMm2 * 10) / 10,
    barCount: solution.barCount,
    stirrupSpacingMm: solution.stirrupSpacingMm,
    flexureUtilization: Math.round(solution.flexureUtilization * 1000) / 1000,
    shearUtilization: Math.round(solution.shearUtilization * 1000) / 1000,
    status: solution.sectionAdequate ? 'PASS' : 'FAIL',
    designBasis: solution.designBasis,
    diagramSamples,
    bbs,
    totalSteelKg,
  };
}

