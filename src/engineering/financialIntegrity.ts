/**
 * CIVIL ENGINEER PRO — Phase D0.2 Financial Integrity & Forensic Primitives
 *
 * Strict numeric validation (zero implicit JS coercion), financial anomaly error types,
 * zero-rate NSI governance verification, and recursive deep-freeze hydration helpers.
 */

export type ZeroRateNSIClassification =
  | 'INCLUDED_IN_OTHER_ITEM'
  | 'FREE_OF_COST_PROVISION'
  | 'EMPLOYER_SUPPLIED_MATERIAL'
  | 'CONTRACTUAL_ZERO_RATE_ITEM';

export const VALID_ZERO_RATE_NSI_CLASSIFICATIONS: readonly ZeroRateNSIClassification[] = [
  'INCLUDED_IN_OTHER_ITEM',
  'FREE_OF_COST_PROVISION',
  'EMPLOYER_SUPPLIED_MATERIAL',
  'CONTRACTUAL_ZERO_RATE_ITEM',
] as const;

export const MIN_ZERO_RATE_JUSTIFICATION_LENGTH = 20;

export type FinancialAnomalyCode =
  | 'NEGATIVE_RATE'
  | 'NEGATIVE_QUANTITY'
  | 'NEGATIVE_AMOUNT'
  | 'NEGATIVE_COMPOSITE_RATE'
  | 'NON_FINITE_NUMBER'
  | 'IMPLICIT_COERCION_REJECTED'
  | 'INVALID_NUMERIC_TYPE';

export interface FinancialAnomalyRecord {
  code: FinancialAnomalyCode;
  field: string;
  rawValueDescription: string;
  detectedAt: string;
  source: 'backup_restore' | 'cloud_restore' | 'cloud_push' | 'valuation';
  quarantined: true;
}

export interface StrictFiniteNumberSuccess {
  ok: true;
  value: number;
}

export interface StrictFiniteNumberFailure {
  ok: false;
  code: FinancialAnomalyCode;
  reason: string;
  rawValueDescription: string;
}

export type StrictFiniteNumberResult = StrictFiniteNumberSuccess | StrictFiniteNumberFailure;

export class FinancialAnomalyError extends Error {
  readonly code: FinancialAnomalyCode;
  readonly entityType: string;
  readonly entityId: string;
  readonly field: string;
  readonly rawValueDescription: string;

  constructor(params: {
    code: FinancialAnomalyCode;
    entityType: string;
    entityId: string;
    field: string;
    rawValueDescription: string;
    message?: string;
  }) {
    super(
      params.message ??
        `Financial anomaly (${params.code}) on ${params.entityType}/${params.entityId}.${params.field}: raw=${params.rawValueDescription}`
    );
    this.name = 'FinancialAnomalyError';
    this.code = params.code;
    this.entityType = params.entityType;
    this.entityId = params.entityId;
    this.field = params.field;
    this.rawValueDescription = params.rawValueDescription;
  }
}

export function describeRawForensicValue(raw: unknown): string {
  if (raw === undefined) return 'undefined';
  if (raw === null) return 'null';
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) return 'NaN';
    if (Object.is(raw, -0)) return '-0';
    if (!Number.isFinite(raw)) return raw > 0 ? '+Infinity' : '-Infinity';
    return String(raw);
  }
  if (typeof raw === 'string') return JSON.stringify(raw);
  if (typeof raw === 'boolean') return String(raw);
  if (typeof raw === 'bigint') return `${raw.toString()}n`;
  if (Array.isArray(raw)) return `[Array(len=${raw.length})]`;
  try {
    return JSON.stringify(raw);
  } catch {
    return `[${typeof raw}]`;
  }
}

export function buildFinancialAnomaly(
  failure: StrictFiniteNumberFailure,
  field: string,
  source: FinancialAnomalyRecord['source']
): FinancialAnomalyRecord {
  return {
    code: failure.code,
    field,
    rawValueDescription: failure.rawValueDescription,
    detectedAt: new Date().toISOString(),
    source,
    quarantined: true,
  };
}

/**
 * Strictly parses a finite number with ZERO implicit JavaScript coercion.
 * Rejects null, undefined, booleans, empty/whitespace strings, arrays, objects,
 * NaN, ±Infinity, and (by default when allowNegative is false) negative numbers.
 */
export function parseStrictFiniteNumber(
  raw: unknown,
  options: {
    field: string;
    allowNegative?: boolean;
    allowZero?: boolean;
    negativeCode?: FinancialAnomalyCode;
  }
): StrictFiniteNumberResult {
  const rawDesc = describeRawForensicValue(raw);

  if (
    raw === null ||
    raw === undefined ||
    typeof raw === 'boolean' ||
    typeof raw === 'object' ||
    typeof raw === 'symbol' ||
    typeof raw === 'function' ||
    typeof raw === 'bigint'
  ) {
    return {
      ok: false,
      code:
        raw === null || typeof raw === 'boolean' || Array.isArray(raw)
          ? 'IMPLICIT_COERCION_REJECTED'
          : 'INVALID_NUMERIC_TYPE',
      reason: `Field '${options.field}' requires a strict finite number (received ${rawDesc}).`,
      rawValueDescription: rawDesc,
    };
  }

  let parsed: number;
  if (typeof raw === 'number') {
    parsed = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return {
        ok: false,
        code: 'IMPLICIT_COERCION_REJECTED',
        reason: `Field '${options.field}' cannot be an empty or whitespace string.`,
        rawValueDescription: rawDesc,
      };
    }
    // Accept only strict decimal / scientific numeric literals (no hex/octal/binary coercion)
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
      return {
        ok: false,
        code: 'INVALID_NUMERIC_TYPE',
        reason: `Field '${options.field}' contains non-numeric string ${rawDesc}.`,
        rawValueDescription: rawDesc,
      };
    }
    parsed = Number(trimmed);
  } else {
    return {
      ok: false,
      code: 'INVALID_NUMERIC_TYPE',
      reason: `Field '${options.field}' has unsupported type '${typeof raw}'.`,
      rawValueDescription: rawDesc,
    };
  }

  if (!Number.isFinite(parsed)) {
    return {
      ok: false,
      code: 'NON_FINITE_NUMBER',
      reason: `Field '${options.field}' must be a finite number (received ${rawDesc}).`,
      rawValueDescription: rawDesc,
    };
  }

  if (!options.allowNegative && parsed < 0) {
    return {
      ok: false,
      code: options.negativeCode ?? 'NEGATIVE_AMOUNT',
      reason: `Field '${options.field}' cannot be negative (received ${parsed}).`,
      rawValueDescription: rawDesc,
    };
  }

  if (options.allowZero === false && parsed === 0) {
    return {
      ok: false,
      code: 'INVALID_NUMERIC_TYPE',
      reason: `Field '${options.field}' must be strictly greater than zero (received 0).`,
      rawValueDescription: rawDesc,
    };
  }

  return { ok: true, value: Object.is(parsed, -0) ? 0 : parsed };
}

export function isValidZeroRateClassification(
  val: unknown
): val is ZeroRateNSIClassification {
  return (
    typeof val === 'string' &&
    (VALID_ZERO_RATE_NSI_CLASSIFICATIONS as readonly string[]).includes(val)
  );
}

export interface ZeroRateNsiGovernanceCheck {
  valid: boolean;
  reasons: string[];
}

/**
 * Enforces explicit engineering governance for any zero-rate NSI item or rate analysis:
 * requires an approved 4-value classification enum and a substantive (>= 20 char) justification.
 */
export function isValidZeroRateNsiGovernance(params: {
  rate?: number;
  zeroRateClassification?: unknown;
  zeroRateJustification?: unknown;
  approvedBy?: string | null;
  approvedAt?: string | null;
  approvalNotes?: string | null;
  requireApprovalEvidence?: boolean;
}): ZeroRateNsiGovernanceCheck {
  const reasons: string[] = [];

  if (!isValidZeroRateClassification(params.zeroRateClassification)) {
    reasons.push(
      `Zero-rate NSI requires an explicit zeroRateClassification (${VALID_ZERO_RATE_NSI_CLASSIFICATIONS.join(', ')}).`
    );
  }

  const justification =
    typeof params.zeroRateJustification === 'string'
      ? params.zeroRateJustification.trim()
      : '';
  if (justification.length < MIN_ZERO_RATE_JUSTIFICATION_LENGTH) {
    reasons.push(
      `Zero-rate NSI requires a zeroRateJustification of at least ${MIN_ZERO_RATE_JUSTIFICATION_LENGTH} characters (got ${justification.length}).`
    );
  }

  if (params.requireApprovalEvidence) {
    if (!params.approvedBy?.trim() || !params.approvedAt?.trim()) {
      reasons.push(
        'Zero-rate NSI requires Principal Engineer approval metadata (approvedBy and approvedAt).'
      );
    }
  }

  return { valid: reasons.length === 0, reasons };
}

/**
 * Recursively freezes an object graph in memory.
 * Note: Object.freeze() does NOT survive IndexedDB structured cloning; call deepFreeze()
 * on retrieval from StorageAdapter after verifying SHA-256 payload digests.
 */
export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const obj = value as unknown as object;
  if (seen.has(obj)) return value;
  seen.add(obj);

  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item, seen);
    }
  } else {
    for (const key of Object.keys(obj)) {
      deepFreeze((obj as Record<string, unknown>)[key], seen);
    }
  }

  return Object.freeze(value);
}
