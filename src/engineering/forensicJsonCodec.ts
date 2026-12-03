/**
 * CIVIL ENGINEER PRO — Forensic JSON Codec (`cep-forensic-value/v1`) & Canonical SHA-256
 *
 * Losslessly encodes and decodes JavaScript forensic edge values (NaN, +Infinity, -Infinity,
 * -0, and explicit undefined) into deterministic JSON without mutating evidence into null/0.
 * Computes canonical SHA-256 digests and Merkle roots using Web Crypto (`crypto.subtle`).
 */

import { ALL_STORES, type StoreName } from '../db/storageAdapter';

export const FORENSIC_CODEC_TAG = 'cep-forensic-value/v1' as const;

export type ForensicSpecialKind = 'NaN' | '+Infinity' | '-Infinity' | '-0' | 'undefined';

export interface ForensicEncodedSentinel {
  readonly __cepCodec: typeof FORENSIC_CODEC_TAG;
  readonly kind: ForensicSpecialKind;
}

const VALID_SPECIAL_KINDS: ReadonlySet<string> = new Set<ForensicSpecialKind>([
  'NaN',
  '+Infinity',
  '-Infinity',
  '-0',
  'undefined',
]);

export function isForensicSentinel(value: unknown): value is ForensicEncodedSentinel {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec);
  return (
    keys.length === 2 &&
    rec.__cepCodec === FORENSIC_CODEC_TAG &&
    typeof rec.kind === 'string' &&
    VALID_SPECIAL_KINDS.has(rec.kind)
  );
}

/**
 * Verifies no unsupported non-JSON runtime object types (Date, Blob, File, ArrayBuffer,
 * TypedArray, DataView, Map, Set, RegExp, Function, Symbol, BigInt) exist in persisted data.
 */
export function assertJsonSafeValue(value: unknown, path = '$', depth = 0, maxDepth = 32): void {
  if (depth > maxDepth) {
    throw new Error(`Forensic serialization failed: nesting depth exceeded ${maxDepth} at ${path}.`);
  }
  if (value === null || value === undefined) return;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return;
  if (t === 'bigint' || t === 'symbol' || t === 'function') {
    throw new Error(`Unsupported persisted JS value type '${t}' at ${path}.`);
  }
  if (value instanceof Date) {
    throw new Error(`Unsupported Date instance at ${path}; ISO strings are required.`);
  }
  if (value instanceof RegExp || value instanceof Map || value instanceof Set) {
    throw new Error(`Unsupported ${value.constructor.name} instance at ${path}.`);
  }
  if (
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value) ||
    (typeof Blob !== 'undefined' && value instanceof Blob)
  ) {
    throw new Error(`Unsupported binary object (${value.constructor.name}) at ${path}.`);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertJsonSafeValue(value[i], `${path}[${i}]`, depth + 1, maxDepth);
    }
    return;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(`Unsupported class instance '${value.constructor?.name ?? 'Unknown'}' at ${path}.`);
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    assertJsonSafeValue(v, `${path}.${k}`, depth + 1, maxDepth);
  }
}

/**
 * Encodes an arbitrary JSON-safe value tree so NaN, ±Infinity, -0, and explicit
 * object/array `undefined` values survive JSON serialization losslessly.
 */
export function encodeForensicValue(value: unknown, depth = 0, maxDepth = 32): unknown {
  if (depth > maxDepth) {
    throw new Error(`Forensic codec depth exceeded ${maxDepth}.`);
  }
  if (value === undefined) {
    return { __cepCodec: FORENSIC_CODEC_TAG, kind: 'undefined' } satisfies ForensicEncodedSentinel;
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (Number.isNaN(value)) {
      return { __cepCodec: FORENSIC_CODEC_TAG, kind: 'NaN' } satisfies ForensicEncodedSentinel;
    }
    if (value === Infinity) {
      return { __cepCodec: FORENSIC_CODEC_TAG, kind: '+Infinity' } satisfies ForensicEncodedSentinel;
    }
    if (value === -Infinity) {
      return { __cepCodec: FORENSIC_CODEC_TAG, kind: '-Infinity' } satisfies ForensicEncodedSentinel;
    }
    if (Object.is(value, -0)) {
      return { __cepCodec: FORENSIC_CODEC_TAG, kind: '-0' } satisfies ForensicEncodedSentinel;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => encodeForensicValue(item, depth + 1, maxDepth));
  }
  if (typeof value === 'object') {
    assertJsonSafeValue(value, '$', depth, maxDepth);
    const out: Record<string, unknown> = {};
    const sortedKeys = Object.keys(value as Record<string, unknown>).sort();
    for (const k of sortedKeys) {
      const v = (value as Record<string, unknown>)[k];
      out[k] = encodeForensicValue(v, depth + 1, maxDepth);
    }
    return out;
  }
  throw new Error(`Unsupported value type '${typeof value}' for forensic codec.`);
}

/**
 * Decodes a `cep-forensic-value/v1` tree back into exact JavaScript values
 * (including NaN, ±Infinity, -0, and undefined).
 */
export function decodeForensicValue(value: unknown, depth = 0, maxDepth = 32): unknown {
  if (depth > maxDepth) {
    throw new Error(`Forensic codec decode depth exceeded ${maxDepth}.`);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (isForensicSentinel(value)) {
    switch (value.kind) {
      case 'NaN':
        return Number.NaN;
      case '+Infinity':
        return Number.POSITIVE_INFINITY;
      case '-Infinity':
        return Number.NEGATIVE_INFINITY;
      case '-0':
        return -0;
      case 'undefined':
        return undefined;
    }
  }
  if (Array.isArray(value)) {
    return value.map((item) => decodeForensicValue(item, depth + 1, maxDepth));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
      throw new Error(`Forbidden prototype-pollution key '${k}' detected during forensic decode.`);
    }
    out[k] = decodeForensicValue(v, depth + 1, maxDepth);
  }
  return out;
}

/**
 * Produces deterministic, sorted-key canonical JSON using `cep-forensic-value/v1`.
 */
export function canonicalForensicStringify(value: unknown): string {
  return JSON.stringify(encodeForensicValue(value));
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * Computes lowercase hexadecimal SHA-256 digest of a UTF-8 string using Web Crypto.
 */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable for SHA-256 digest computation.');
  }
  const digest = await subtle.digest('SHA-256', bytes);
  const arr = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function computeCanonicalDigest(value: unknown): Promise<{
  canonicalJson: string;
  byteLength: number;
  sha256: string;
}> {
  const canonicalJson = canonicalForensicStringify(value);
  const byteLength = utf8ByteLength(canonicalJson);
  const sha256 = await sha256Hex(canonicalJson);
  return { canonicalJson, byteLength, sha256 };
}

function getRowSortKey(store: StoreName, row: unknown): string {
  if (!row || typeof row !== 'object') return '';
  if (store === 'schema_migrations') {
    const v = (row as { version?: unknown }).version;
    return String(v ?? '').padStart(10, '0');
  }
  return String((row as { id?: unknown }).id ?? '');
}

/**
 * Computes deterministic canonical SHA-256 digest for each of the 25 stores plus an
 * aggregate workspace digest vector hash. Used for 5-gate backup verification and
 * 10-crash-window startup disambiguation.
 */
export async function computePerStoreDigests(
  data: Record<StoreName, unknown[]>
): Promise<{
  perStoreDigests: Record<StoreName, string>;
  perStoreCounts: Record<StoreName, number>;
  workspaceDigest: string;
}> {
  const perStoreDigests = {} as Record<StoreName, string>;
  const perStoreCounts = {} as Record<StoreName, number>;

  for (const store of ALL_STORES) {
    const rows = Array.isArray(data[store]) ? data[store] : [];
    const sorted = [...rows].sort((a, b) =>
      getRowSortKey(store, a).localeCompare(getRowSortKey(store, b))
    );
    perStoreCounts[store] = sorted.length;
    const { sha256 } = await computeCanonicalDigest(sorted);
    perStoreDigests[store] = sha256;
  }

  const { sha256: workspaceDigest } = await computeCanonicalDigest(perStoreDigests);
  return { perStoreDigests, perStoreCounts, workspaceDigest };
}

/**
 * Computes a binary SHA-256 Merkle root over an ordered list of chunk hex digests.
 */
export async function computeMerkleRootHex(chunkDigests: readonly string[]): Promise<string> {
  if (chunkDigests.length === 0) {
    return sha256Hex('cep-merkle-empty/v1');
  }
  let level = [...chunkDigests];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      next.push(await sha256Hex(`${left}:${right}`));
    }
    level = next;
  }
  return level[0];
}
