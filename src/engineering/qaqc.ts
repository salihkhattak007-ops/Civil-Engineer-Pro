export type ConcreteSpecimenStandard =
  | 'aci318_cylinder'
  | 'bs_en206_cube_identity'
  | 'bs_en206_cube_initial';

export interface CubeTestEvaluation {
  ok: boolean;
  errors: string[];
  specimenStandard: ConcreteSpecimenStandard;
  standardLabel: string;
  clauseRef: string;
  strengthBasisLabel: string;
  meanMpa: number;
  minIndividualMpa: number;
  maxIndividualMpa: number;
  requiredMeanMpa: number;
  minAllowedIndividualMpa: number;
  passesMeanCriteria: boolean;
  passesIndividualCriteria: boolean;
  overallStatus: 'Passed' | 'Failed';
  notes: string;
  cautionNote: string;
}

/**
 * Evaluates a set of 3 consecutive concrete compression test specimens against explicit standards:
 * 1) ACI 318-19 §26.12.3.1(b) (Standard 150×300 mm cylinders, target f'c):
 *    - Mean of 3 consecutive tests >= f'c
 *    - Individual test >= f'c - 3.5 MPa (when f'c <= 35 MPa) OR >= 0.90 * f'c (when f'c > 35 MPa)
 * 2) BS EN 206 Table B.1 Identity Testing (150 mm cubes, target fck,cube):
 *    - Mean of n=3 >= fck,cube + 1.0 MPa; any individual >= fck,cube - 4.0 MPa
 * 3) BS EN 206 Table 17 Method A Initial Production (150 mm cubes, target fck,cube):
 *    - Mean of n=3 >= fck,cube + 4.0 MPa; any individual >= fck,cube - 4.0 MPa
 */
export function evaluateConcreteCubeSet(params: {
  specifiedFcMPa: number;
  cube1MPa: number;
  cube2MPa: number;
  cube3MPa: number;
  specimenStandard?: ConcreteSpecimenStandard;
}): CubeTestEvaluation {
  const errors: string[] = [];
  const {
    specifiedFcMPa,
    cube1MPa,
    cube2MPa,
    cube3MPa,
    specimenStandard = 'aci318_cylinder',
  } = params;

  const isCube = specimenStandard !== 'aci318_cylinder';
  const specimenWord = isCube ? 'Cube' : 'Cylinder';
  const targetSymbol = isCube ? 'fck,cube' : "f'c";

  if (!Number.isFinite(specifiedFcMPa) || specifiedFcMPa < 10 || specifiedFcMPa > 100) {
    errors.push(`Specified strength ${targetSymbol} must be between 10 MPa and 100 MPa.`);
  }
  for (const [label, val] of [
    [`${specimenWord} 1`, cube1MPa],
    [`${specimenWord} 2`, cube2MPa],
    [`${specimenWord} 3`, cube3MPa],
  ] as const) {
    if (!Number.isFinite(val) || val <= 0 || val > 150) {
      errors.push(`${label} strength must be between 0.1 MPa and 150 MPa.`);
    }
  }

  const standardMeta =
    specimenStandard === 'bs_en206_cube_initial'
      ? {
          standardLabel: 'BS EN 206 Cube (Table 17 Method A — Initial)',
          clauseRef: 'BS EN 206 §8.2.1.3 / Table 17 (n=3 Initial)',
          strengthBasisLabel: 'fck,cube (150 mm Cube)',
          cautionNote:
            'Target must be specified cube strength fck,cube (typically ~1.25× cylinder f\'c). Do not mix cylinder f\'c targets directly with cube breaks.',
        }
      : specimenStandard === 'bs_en206_cube_identity'
      ? {
          standardLabel: 'BS EN 206 Cube (Table B.1 — Identity)',
          clauseRef: 'BS EN 206 Annex B Table B.1 (n=3 Certified Mix)',
          strengthBasisLabel: 'fck,cube (150 mm Cube)',
          cautionNote:
            'Target must be specified cube strength fck,cube (typically ~1.25× cylinder f\'c). Requires certified continuous production conformity.',
        }
      : {
          standardLabel: 'ACI 318-19 Cylinder (150×300 mm)',
          clauseRef:
            Number.isFinite(specifiedFcMPa) && specifiedFcMPa > 35
              ? 'ACI 318-19 §26.12.3.1(b) (f\'c > 35 MPa: 0.90·f\'c floor)'
              : 'ACI 318-19 §26.12.3.1(b) (f\'c ≤ 35 MPa: f\'c - 3.5 MPa floor)',
          strengthBasisLabel: "f'c (150×300 mm Cylinder)",
          cautionNote:
            'Applies directly to standard cured 150×300 mm cylinder strength tests. Convert 150 mm cube results before evaluating against cylinder f\'c.',
        };

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      specimenStandard,
      ...standardMeta,
      meanMpa: 0,
      minIndividualMpa: 0,
      maxIndividualMpa: 0,
      requiredMeanMpa: 0,
      minAllowedIndividualMpa: 0,
      passesMeanCriteria: false,
      passesIndividualCriteria: false,
      overallStatus: 'Failed',
      notes: errors.join(' '),
    };
  }

  const samples = [cube1MPa, cube2MPa, cube3MPa];
  const meanMpa = Math.round(((cube1MPa + cube2MPa + cube3MPa) / 3) * 100) / 100;
  const minIndividualMpa = Math.min(...samples);
  const maxIndividualMpa = Math.max(...samples);

  let requiredMeanMpa: number;
  let minAllowedIndividualMpa: number;

  if (specimenStandard === 'bs_en206_cube_initial') {
    requiredMeanMpa = Math.round((specifiedFcMPa + 4.0) * 100) / 100;
    minAllowedIndividualMpa = Math.round((specifiedFcMPa - 4.0) * 100) / 100;
  } else if (specimenStandard === 'bs_en206_cube_identity') {
    requiredMeanMpa = Math.round((specifiedFcMPa + 1.0) * 100) / 100;
    minAllowedIndividualMpa = Math.round((specifiedFcMPa - 4.0) * 100) / 100;
  } else {
    requiredMeanMpa = Math.round(specifiedFcMPa * 100) / 100;
    minAllowedIndividualMpa =
      specifiedFcMPa <= 35
        ? Math.round((specifiedFcMPa - 3.5) * 100) / 100
        : Math.round(0.9 * specifiedFcMPa * 100) / 100;
  }

  const passesMeanCriteria = meanMpa >= requiredMeanMpa;
  const passesIndividualCriteria = minIndividualMpa >= minAllowedIndividualMpa;
  const overallStatus: 'Passed' | 'Failed' =
    passesMeanCriteria && passesIndividualCriteria ? 'Passed' : 'Failed';

  const notes =
    overallStatus === 'Passed'
      ? `COMPLIANT (${standardMeta.clauseRef}): Mean ${meanMpa} MPa >= ${requiredMeanMpa} MPa and min ${specimenWord.toLowerCase()} ${minIndividualMpa} MPa >= ${minAllowedIndividualMpa} MPa.`
      : `NON-COMPLIANT (${standardMeta.clauseRef}): Mean ${meanMpa} MPa (req >= ${requiredMeanMpa}), Min ${minIndividualMpa} MPa (req >= ${minAllowedIndividualMpa}). Raise NCR.`;

  return {
    ok: true,
    errors: [],
    specimenStandard,
    ...standardMeta,
    meanMpa,
    minIndividualMpa,
    maxIndividualMpa,
    requiredMeanMpa,
    minAllowedIndividualMpa,
    passesMeanCriteria,
    passesIndividualCriteria,
    overallStatus,
    notes,
  };
}
