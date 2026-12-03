/**
 * CIVIL ENGINEER PRO — Phase D0.2 Backup Security Validator, Legacy Upgrader,
 * 10-Crash-Window OPFS Restore Journal State Machine & Forensic CAS Blob Archive
 */

import {
  ALL_STORES,
  CURRENT_SCHEMA_VERSION,
  type ExclusiveLockContext,
  type StorageAdapter,
  type StoreName,
  type WorkspaceBackupIntegrity,
  type WorkspaceBackupPayload,
} from '../db/storageAdapter';
import { SCHEMA_VERSION_8_NAME } from '../db/schemaManifest';
import {
  assertJsonSafeValue,
  canonicalForensicStringify,
  computeCanonicalDigest,
  computeMerkleRootHex,
  computePerStoreDigests,
  decodeForensicValue,
  FORENSIC_CODEC_TAG,
  sha256Hex,
  utf8ByteLength,
} from '../engineering/forensicJsonCodec';
import { deepFreeze } from '../engineering/financialIntegrity';
import type {
  CoalescedHistoryEntry,
  SchemaMigrationRecord,
  SyncQueueItem,
} from '../types/domain';

export const MAX_BACKUP_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MB provisional cap
export const MAX_JSON_NESTING_DEPTH = 24;
export const INLINE_FORENSIC_PAYLOAD_LIMIT_BYTES = 64 * 1024; // 64 KB
export const MAX_INLINE_FINANCIAL_FALLBACK_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_OPFS_CAS_BLOB_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ROLLBACK_ATTEMPTS = 3;

export const BACKUP_INTEGRITY_NOTICE =
  'Embedded SHA-256 digests detect accidental file corruption or truncation only; they do not provide cryptographic authenticity against intentional tampering.';

/**
 * Provisional 25-store tiered record byte & count caps (Tier A / B / C).
 */
export const STORE_RECORD_LIMITS: Record<StoreName, { maxBytes: number; maxRecords: number }> = {
  // Tier A: Compact identity / metadata / queue-pointer stores (64 KB/record)
  users: { maxBytes: 64 * 1024, maxRecords: 5_000 },
  projects: { maxBytes: 64 * 1024, maxRecords: 5_000 },
  tasks: { maxBytes: 64 * 1024, maxRecords: 50_000 },
  survey_points: { maxBytes: 64 * 1024, maxRecords: 100_000 },
  qaqc_records: { maxBytes: 64 * 1024, maxRecords: 50_000 },
  business_entries: { maxBytes: 64 * 1024, maxRecords: 50_000 },
  automation_workflows: { maxBytes: 64 * 1024, maxRecords: 5_000 },
  plugins: { maxBytes: 64 * 1024, maxRecords: 1_000 },
  agents: { maxBytes: 64 * 1024, maxRecords: 1_000 },
  audit_logs: { maxBytes: 64 * 1024, maxRecords: 200_000 },
  settings: { maxBytes: 64 * 1024, maxRecords: 100 },
  schema_migrations: { maxBytes: 16 * 1024, maxRecords: 200 },
  // Tier B: Engineering & QS structured records (512 KB/record)
  boq_items: { maxBytes: 512 * 1024, maxRecords: 100_000 },
  mrs_rates: { maxBytes: 512 * 1024, maxRecords: 100_000 },
  rate_analyses: { maxBytes: 512 * 1024, maxRecords: 50_000 },
  documents: { maxBytes: 512 * 1024, maxRecords: 50_000 },
  calculations: { maxBytes: 512 * 1024, maxRecords: 50_000 },
  contract_records: { maxBytes: 512 * 1024, maxRecords: 50_000 },
  knowledge_notes: { maxBytes: 512 * 1024, maxRecords: 50_000 },
  cad_records: { maxBytes: 512 * 1024, maxRecords: 20_000 },
  // Tier C: Composite / snapshot / spatial stores (5 MB/record)
  boq_revisions: { maxBytes: 5 * 1024 * 1024, maxRecords: 5_000 },
  measurement_sheets: { maxBytes: 5 * 1024 * 1024, maxRecords: 20_000 },
  gis_layers: { maxBytes: 5 * 1024 * 1024, maxRecords: 5_000 },
  studio_scenes: { maxBytes: 5 * 1024 * 1024, maxRecords: 5_000 },
  sync_queue: { maxBytes: 5 * 1024 * 1024, maxRecords: 50_000 },
};

export const FINANCIAL_FORENSIC_STORES: ReadonlySet<string> = new Set([
  'boq_items',
  'contract_records',
  'business_entries',
  'rate_analyses',
  'boq_revisions',
  'measurement_sheets',
  'mrs_rates',
]);

export const PROJECT_SCOPED_STORES: ReadonlySet<StoreName> = new Set([
  'boq_items',
  'boq_revisions',
  'measurement_sheets',
  'rate_analyses',
  'tasks',
  'documents',
  'calculations',
  'survey_points',
  'gis_layers',
  'qaqc_records',
  'cad_records',
  'studio_scenes',
  'contract_records',
]);

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_STORE_SET: ReadonlySet<string> = new Set<string>(ALL_STORES);

/**
 * Version-dispatched expected store sets for legacy backup upgrades v1..v8.
 */
const STORES_INTRODUCED_BY_VERSION: Record<number, readonly StoreName[]> = {
  1: [
    'users',
    'projects',
    'boq_items',
    'tasks',
    'documents',
    'calculations',
    'survey_points',
    'agents',
    'audit_logs',
    'sync_queue',
    'settings',
    'schema_migrations',
  ],
  2: ['qaqc_records', 'cad_records'],
  3: [
    'contract_records',
    'business_entries',
    'knowledge_notes',
    'automation_workflows',
    'plugins',
  ],
  4: ['gis_layers', 'studio_scenes'],
  5: ['boq_revisions', 'measurement_sheets'],
  6: ['mrs_rates'],
  7: ['rate_analyses'],
  8: [],
};

export function getAllowedStoresForSchemaVersion(version: number): Set<StoreName> {
  const allowed = new Set<StoreName>();
  for (let v = 1; v <= Math.min(version, CURRENT_SCHEMA_VERSION); v++) {
    for (const s of STORES_INTRODUCED_BY_VERSION[v] ?? []) {
      allowed.add(s);
    }
  }
  return allowed;
}

export class BackupSecurityError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'BackupSecurityError';
    this.code = code;
  }
}

export class ForensicRetentionError extends Error {
  readonly code: 'FORENSIC_RETENTION_REQUIRED' | 'FORENSIC_QUOTA_EXHAUSTED';
  constructor(
    code: 'FORENSIC_RETENTION_REQUIRED' | 'FORENSIC_QUOTA_EXHAUSTED',
    message: string
  ) {
    super(message);
    this.name = 'ForensicRetentionError';
    this.code = code;
  }
}

/**
 * Defense #2: Rejects unpaired UTF-16 surrogates and forbidden ASCII NUL/control characters
 * outside standard whitespace (\t, \n, \r).
 */
export function assertCleanUnicodeString(raw: string): void {
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 0x00 || (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d)) {
      throw new BackupSecurityError(
        'MALFORMED_CONTROL_CHAR',
        `Backup JSON contains forbidden control character 0x${code.toString(16)} at offset ${i}.`
      );
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < raw.length ? raw.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        throw new BackupSecurityError(
          'UNPAIRED_SURROGATE',
          `Backup JSON contains unpaired high UTF-16 surrogate at offset ${i}.`
        );
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new BackupSecurityError(
        'UNPAIRED_SURROGATE',
        `Backup JSON contains unpaired low UTF-16 surrogate at offset ${i}.`
      );
    }
  }
}

/**
 * Defense #3: Lightweight strict JSON token scanner that detects duplicate keys in any
 * JSON object and enforces maximum nesting depth before JSON.parse() silently collapses keys.
 */
export function assertNoDuplicateKeysAndDepth(jsonText: string, maxDepth = MAX_JSON_NESTING_DEPTH): void {
  const stack: Array<{ type: 'object'; keys: Set<string>; expectKey: boolean } | { type: 'array' }> = [];
  let i = 0;
  const len = jsonText.length;

  const skipWs = () => {
    while (i < len) {
      const c = jsonText.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i++;
      else break;
    }
  };

  const readString = (): string => {
    const start = i;
    i++; // opening quote
    while (i < len) {
      const ch = jsonText[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        i++;
        return JSON.parse(jsonText.slice(start, i)) as string;
      }
      i++;
    }
    throw new BackupSecurityError('MALFORMED_JSON', 'Unterminated JSON string literal.');
  };

  while (i < len) {
    skipWs();
    if (i >= len) break;
    const ch = jsonText[i];
    const top = stack[stack.length - 1];

    if (ch === '{') {
      if (stack.length >= maxDepth) {
        throw new BackupSecurityError(
          'MAX_NESTING_DEPTH_EXCEEDED',
          `Backup JSON nesting depth exceeded maximum allowed depth (${maxDepth}).`
        );
      }
      if (top && top.type === 'object') top.expectKey = false;
      stack.push({ type: 'object', keys: new Set<string>(), expectKey: true });
      i++;
    } else if (ch === '}') {
      stack.pop();
      i++;
    } else if (ch === '[') {
      if (stack.length >= maxDepth) {
        throw new BackupSecurityError(
          'MAX_NESTING_DEPTH_EXCEEDED',
          `Backup JSON nesting depth exceeded maximum allowed depth (${maxDepth}).`
        );
      }
      if (top && top.type === 'object') top.expectKey = false;
      stack.push({ type: 'array' });
      i++;
    } else if (ch === ']') {
      stack.pop();
      i++;
    } else if (ch === ':') {
      if (top && top.type === 'object') top.expectKey = false;
      i++;
    } else if (ch === ',') {
      if (top && top.type === 'object') top.expectKey = true;
      i++;
    } else if (ch === '"') {
      const str = readString();
      if (top && top.type === 'object' && top.expectKey) {
        if (FORBIDDEN_KEYS.has(str)) {
          throw new BackupSecurityError(
            'PROTOTYPE_POLLUTION_KEY',
            `Forbidden prototype-pollution key '${str}' detected in backup JSON.`
          );
        }
        if (top.keys.has(str)) {
          throw new BackupSecurityError(
            'DUPLICATE_JSON_KEY',
            `Duplicate JSON object key '${str}' detected in backup archive.`
          );
        }
        top.keys.add(str);
      }
    } else {
      i++;
    }
  }
}

/**
 * Defense #4, #5, #6: Recursively audits an object tree for prototype pollution keys,
 * nesting depth, and unsupported non-JSON runtime types.
 */
export function auditPayloadTree(
  value: unknown,
  path = '$',
  depth = 0,
  maxDepth = MAX_JSON_NESTING_DEPTH
): void {
  if (depth > maxDepth) {
    throw new BackupSecurityError(
      'MAX_NESTING_DEPTH_EXCEEDED',
      `Backup payload exceeded maximum nesting depth (${maxDepth}) at ${path}.`
    );
  }
  if (value === null || value === undefined) return;
  const t = typeof value;
  if (t === 'string' || t === 'boolean' || t === 'number') return;
  if (t === 'bigint' || t === 'symbol' || t === 'function') {
    throw new BackupSecurityError(
      'UNSUPPORTED_JS_TYPE',
      `Unsupported JavaScript type '${t}' in backup at ${path}.`
    );
  }
  if (Array.isArray(value)) {
    for (let idx = 0; idx < value.length; idx++) {
      auditPayloadTree(value[idx], `${path}[${idx}]`, depth + 1, maxDepth);
    }
    return;
  }
  assertJsonSafeValue(value, path, depth, maxDepth);
  const keys = Object.keys(value as Record<string, unknown>);
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new BackupSecurityError(
        'PROTOTYPE_POLLUTION_KEY',
        `Forbidden key '${key}' detected at ${path}.${key}.`
      );
    }
    auditPayloadTree((value as Record<string, unknown>)[key], `${path}.${key}`, depth + 1, maxDepth);
  }
}

/**
 * Parses raw backup JSON text enforcing all 9 malicious JSON defenses before touching IndexedDB.
 */
export async function parseAndValidateBackupJson(
  rawJsonText: string,
  options?: { maxBytes?: number; maxDepth?: number }
): Promise<WorkspaceBackupPayload> {
  const maxBytes = options?.maxBytes ?? MAX_BACKUP_TOTAL_BYTES;
  const maxDepth = options?.maxDepth ?? MAX_JSON_NESTING_DEPTH;

  if (typeof rawJsonText !== 'string' || rawJsonText.trim().length === 0) {
    throw new BackupSecurityError('EMPTY_BACKUP', 'Backup JSON text is empty.');
  }
  const byteSize = utf8ByteLength(rawJsonText);
  if (byteSize > maxBytes) {
    throw new BackupSecurityError(
      'MAX_BACKUP_SIZE_EXCEEDED',
      `Backup file (${byteSize} bytes) exceeds maximum allowed size (${maxBytes} bytes).`
    );
  }

  assertCleanUnicodeString(rawJsonText);
  assertNoDuplicateKeysAndDepth(rawJsonText, maxDepth);

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (err) {
    throw new BackupSecurityError(
      'MALFORMED_JSON',
      `Invalid backup JSON syntax: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const decoded = decodeForensicValue(parsed, 0, maxDepth);
  return validateAndUpgradeBackupPayload(decoded as WorkspaceBackupPayload);
}

/**
 * Validates all 25 stores of a backup payload (object or parsed JSON), verifies embedded
 * integrity digests if present, and upgrades legacy v1..v7 backups deterministically to v8.
 */
export async function validateAndUpgradeBackupPayload(
  rawPayload: unknown
): Promise<WorkspaceBackupPayload> {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new BackupSecurityError('INVALID_ENVELOPE', 'Invalid CIVIL ENGINEER PRO backup archive.');
  }

  auditPayloadTree(rawPayload, '$', 0, MAX_JSON_NESTING_DEPTH);

  const payload = rawPayload as Record<string, unknown>;
  if (payload.application !== 'CIVIL ENGINEER PRO') {
    throw new BackupSecurityError(
      'INVALID_APPLICATION',
      'Backup archive application header does not match CIVIL ENGINEER PRO.'
    );
  }
  if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    throw new BackupSecurityError('MISSING_DATA_MAP', 'Backup archive is missing data store map.');
  }

  const rawVersion = payload.schemaVersion;
  const schemaVersion =
    typeof rawVersion === 'number' &&
    Number.isInteger(rawVersion) &&
    rawVersion >= 1 &&
    rawVersion <= CURRENT_SCHEMA_VERSION
      ? rawVersion
      : null;

  if (schemaVersion === null) {
    throw new BackupSecurityError(
      'UNSUPPORTED_SCHEMA_VERSION',
      `Unsupported backup schemaVersion '${String(rawVersion)}' (supported: v1..v${CURRENT_SCHEMA_VERSION}).`
    );
  }

  const rawData = payload.data as Record<string, unknown>;
  for (const storeKey of Object.keys(rawData)) {
    if (!VALID_STORE_SET.has(storeKey)) {
      throw new BackupSecurityError(
        'UNKNOWN_STORE_NAME',
        `Backup archive contains unrecognized object store '${storeKey}'.`
      );
    }
  }

  // Verify embedded integrity checksums against raw decoded stores before migration
  if (payload.integrity !== undefined) {
    const integrity = payload.integrity as Partial<WorkspaceBackupIntegrity>;
    if (
      !integrity ||
      typeof integrity !== 'object' ||
      !integrity.perStoreDigests ||
      typeof integrity.workspaceDigest !== 'string'
    ) {
      throw new BackupSecurityError(
        'MALFORMED_INTEGRITY_BLOCK',
        'Backup integrity metadata is malformed.'
      );
    }

    const preUpgradeMap = {} as Record<StoreName, unknown[]>;
    for (const store of ALL_STORES) {
      const arr = rawData[store];
      preUpgradeMap[store] = Array.isArray(arr) ? arr : [];
    }
    const computed = await computePerStoreDigests(preUpgradeMap);
    if (computed.workspaceDigest !== integrity.workspaceDigest) {
      throw new BackupSecurityError(
        'CHECKSUM_MISMATCH',
        `Backup integrity checksum mismatch: expected ${integrity.workspaceDigest}, computed ${computed.workspaceDigest}.`
      );
    }
    for (const store of ALL_STORES) {
      if (
        integrity.perStoreDigests[store] !== undefined &&
        integrity.perStoreDigests[store] !== computed.perStoreDigests[store]
      ) {
        throw new BackupSecurityError(
          'STORE_CHECKSUM_MISMATCH',
          `Backup store '${store}' checksum mismatch.`
        );
      }
    }
  }

  // Build upgraded 25-store map (synthesizing missing stores from older v1..v7 backups as [])
  const upgradedData = {} as WorkspaceBackupPayload['data'];
  const allowedForVersion = getAllowedStoresForSchemaVersion(schemaVersion);

  for (const store of ALL_STORES) {
    const rawRows = rawData[store];
    if (rawRows === undefined) {
      if (schemaVersion === CURRENT_SCHEMA_VERSION && allowedForVersion.has(store)) {
        throw new BackupSecurityError(
          'MISSING_REQUIRED_STORE',
          `Backup v${schemaVersion} is missing required store '${store}'.`
        );
      }
      (upgradedData as Record<string, unknown[]>)[store] = [];
      continue;
    }
    if (!Array.isArray(rawRows)) {
      throw new BackupSecurityError(
        'INVALID_STORE_ARRAY',
        `Backup store '${store}' must be an array.`
      );
    }

    const limits = STORE_RECORD_LIMITS[store];
    if (rawRows.length > limits.maxRecords) {
      throw new BackupSecurityError(
        'STORE_RECORD_COUNT_EXCEEDED',
        `Store '${store}' exceeds provisional max record limit (${limits.maxRecords}).`
      );
    }

    const validatedRows: unknown[] = [];
    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new BackupSecurityError(
          'INVALID_RECORD_SHAPE',
          `Store '${store}' record #${i} must be a plain object.`
        );
      }

      if (store === 'schema_migrations') {
        const ver = (row as { version?: unknown }).version;
        if (typeof ver !== 'number' || !Number.isInteger(ver) || ver < 1) {
          throw new BackupSecurityError(
            'INVALID_MIGRATION_KEY',
            `Store 'schema_migrations' record #${i} has invalid integer version.`
          );
        }
      } else {
        const id = (row as { id?: unknown }).id;
        if (typeof id !== 'string' || id.trim().length === 0) {
          throw new BackupSecurityError(
            'INVALID_RECORD_ID',
            `Store '${store}' record #${i} is missing a non-empty string 'id'.`
          );
        }
      }

      const rowBytes = utf8ByteLength(canonicalForensicStringify(row));
      if (rowBytes > limits.maxBytes) {
        throw new BackupSecurityError(
          'RECORD_SIZE_EXCEEDED',
          `Store '${store}' record #${i} (${rowBytes} bytes) exceeds provisional cap (${limits.maxBytes} bytes).`
        );
      }

      validatedRows.push(structuredClone(row));
    }

    (upgradedData as Record<string, unknown[]>)[store] = validatedRows;
  }

  // Enforce project foreign-key scoping on all project-scoped non-QS stores as well
  const validProjectIds = new Set(
    upgradedData.projects
      .filter((p) => typeof p?.id === 'string' && p.id.trim().length > 0)
      .map((p) => p.id)
  );
  for (const store of PROJECT_SCOPED_STORES) {
    if (
      store === 'boq_items' ||
      store === 'boq_revisions' ||
      store === 'measurement_sheets' ||
      store === 'rate_analyses'
    ) {
      continue; // Handled with forensic quarantine in WorkspaceService.importBackup
    }
    (upgradedData as Record<string, unknown[]>)[store] = (
      upgradedData[store] as Array<{ projectId?: unknown }>
    ).filter(
      (row) => typeof row.projectId === 'string' && validProjectIds.has(row.projectId)
    );
  }

  // Zero-loss sync_queue preservation: never strip pending queue records; mark restored
  // pending items as `requires_manual_review` so they cannot auto-replay blindly on reconnect.
  upgradedData.sync_queue = upgradedData.sync_queue.map((rawItem): SyncQueueItem => {
    const item = rawItem as SyncQueueItem;
    if (item.status === 'pending') {
      return {
        ...item,
        status: 'requires_manual_review',
        resolution: 'restored_from_backup_unreviewed',
        requiresReviewBeforeReplay: true,
        errorMessage:
          item.errorMessage ??
          'Restored from backup; operator must review before replaying queued changes.',
      };
    }
    return item;
  });

  // Ensure schema_migrations includes v8 record cleanly
  const now = new Date().toISOString();
  const migrations = [...upgradedData.schema_migrations] as SchemaMigrationRecord[];
  if (!migrations.some((m) => m.version === CURRENT_SCHEMA_VERSION)) {
    migrations.push({
      version: CURRENT_SCHEMA_VERSION,
      name: SCHEMA_VERSION_8_NAME,
      appliedAt: now,
    });
  }
  upgradedData.schema_migrations = migrations;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt:
      typeof payload.exportedAt === 'string' && payload.exportedAt.trim().length > 0
        ? payload.exportedAt
        : now,
    application: 'CIVIL ENGINEER PRO',
    data: upgradedData,
  };
}

/**
 * Attaches canonical per-store SHA-256 digests and Merkle root to an exported backup.
 */
export async function attachBackupIntegrity(
  payload: WorkspaceBackupPayload
): Promise<WorkspaceBackupPayload> {
  const { perStoreDigests, perStoreCounts, workspaceDigest } = await computePerStoreDigests(
    payload.data as Record<StoreName, unknown[]>
  );
  const orderedDigests = ALL_STORES.map((s) => perStoreDigests[s]);
  const merkleRoot = await computeMerkleRootHex(orderedDigests);
  return {
    ...payload,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    integrity: {
      codec: FORENSIC_CODEC_TAG,
      perStoreDigests,
      perStoreCounts,
      workspaceDigest,
      merkleRoot,
      integrityNotice: BACKUP_INTEGRITY_NOTICE,
    },
  };
}

/* ============================================================================
 * 10-CRASH-WINDOW DUAL-SLOT OPFS RESTORE JOURNAL & FORENSIC CAS BLOB ARCHIVE
 * ============================================================================ */

export type RestoreJournalState =
  | 'VALIDATING'
  | 'SNAPSHOTTING'
  | 'SNAPSHOT_READY'
  | 'COMMITTING'
  | 'VERIFYING'
  | 'ROLLBACK_REQUIRED'
  | 'ROLLING_BACK'
  | 'ROLLED_BACK'
  | 'CLEANING_UP'
  | 'RECOVERY_BLOCKED_MANUAL_INTERVENTION';

export type CrashWindowId =
  | 'W1_BEFORE_SNAPSHOT'
  | 'W2_DURING_SNAPSHOT'
  | 'W3_AFTER_SNAPSHOT_BEFORE_COMMITTING'
  | 'W4_DURING_TX1'
  | 'W5_AFTER_TX1_BEFORE_JOURNAL_UPDATE'
  | 'W6_DURING_POST_COMMIT_VERIFY'
  | 'W7_AFTER_VERIFY_FAIL_BEFORE_ROLLBACK_REQUIRED'
  | 'W8_DURING_TX3_ROLLBACK'
  | 'W9_AFTER_TX3_BEFORE_ROLLBACK_VERIFY'
  | 'W10_DURING_CLEANUP';

export interface RestoreJournalRecord {
  readonly restoreOperationId: string;
  readonly epoch: number;
  readonly state: RestoreJournalState;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly targetSchemaVersion: number;
  readonly preRestoreSnapshotFile: string | null;
  readonly preRestoreSnapshotSha256: string | null;
  readonly preRestorePerStoreDigests: Record<StoreName, string> | null;
  readonly preRestoreWorkspaceDigest: string | null;
  readonly targetPerStoreDigests: Record<StoreName, string> | null;
  readonly targetWorkspaceDigest: string | null;
  readonly rollbackAttempts: number;
  readonly finalOutcome?: 'COMPLETED' | 'ROLLED_BACK';
  readonly failureReason?: string;
  readonly journalSha256?: string;
}

export interface DurableFileBackend {
  readonly isAvailable: boolean;
  readText(path: string): Promise<string | null>;
  writeText(path: string, content: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  estimateQuota?(): Promise<{ usage: number; quota: number } | null>;
}

/**
 * Browser OPFS file backend (`navigator.storage.getDirectory()`).
 * Honest durability note: FileSystemWritableFileStream.close() flushes to OS buffers,
 * NOT guaranteed hardware fsync on sudden power loss.
 */
export class BrowserOpfsFileBackend implements DurableFileBackend {
  get isAvailable(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.storage) &&
      typeof navigator.storage.getDirectory === 'function'
    );
  }

  private async getRootDir(): Promise<FileSystemDirectoryHandle> {
    if (!this.isAvailable) {
      throw new Error('Origin Private File System (OPFS) is unavailable in this browser.');
    }
    return navigator.storage.getDirectory();
  }

  private async resolveDirAndName(
    path: string,
    createDirs: boolean
  ): Promise<{ dir: FileSystemDirectoryHandle; fileName: string }> {
    const parts = path.split('/').filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) throw new Error(`Invalid OPFS file path '${path}'.`);
    let dir = await this.getRootDir();
    for (const seg of parts) {
      dir = await dir.getDirectoryHandle(seg, { create: createDirs });
    }
    return { dir, fileName };
  }

  async readText(path: string): Promise<string | null> {
    if (!this.isAvailable) return null;
    try {
      const { dir, fileName } = await this.resolveDirAndName(path, false);
      const handle = await dir.getFileHandle(fileName, { create: false });
      const file = await handle.getFile();
      return await file.text();
    } catch {
      return null;
    }
  }

  async writeText(path: string, content: string): Promise<void> {
    const { dir, fileName } = await this.resolveDirAndName(path, true);
    const handle = await dir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(content);
      await writable.close();
    } catch (err) {
      try {
        await writable.abort();
      } catch {
        // Ignore abort failure
      }
      throw err;
    }
  }

  async deleteFile(path: string): Promise<void> {
    if (!this.isAvailable) return;
    try {
      const { dir, fileName } = await this.resolveDirAndName(path, false);
      await dir.removeEntry(fileName);
    } catch {
      // Idempotent delete
    }
  }

  async estimateQuota(): Promise<{ usage: number; quota: number } | null> {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
        return { usage: est.usage, quota: est.quota };
      }
      return null;
    } catch {
      return null;
    }
  }
}

/**
 * Deterministic in-memory durable-file backend for Node unit tests and crash-window fault injection.
 */
export class InMemoryDurableFileBackend implements DurableFileBackend {
  readonly files = new Map<string, string>();
  isAvailable: boolean;
  quotaBytes: number;

  constructor(options?: { isAvailable?: boolean; quotaBytes?: number }) {
    this.isAvailable = options?.isAvailable ?? true;
    this.quotaBytes = options?.quotaBytes ?? 100 * 1024 * 1024;
  }

  private totalUsedBytes(): number {
    let total = 0;
    for (const content of this.files.values()) {
      total += utf8ByteLength(content);
    }
    return total;
  }

  async readText(path: string): Promise<string | null> {
    if (!this.isAvailable) return null;
    return this.files.get(path) ?? null;
  }

  async writeText(path: string, content: string): Promise<void> {
    if (!this.isAvailable) {
      throw new Error('OPFS unavailable.');
    }
    const existingBytes = this.files.has(path) ? utf8ByteLength(this.files.get(path)!) : 0;
    const nextBytes = utf8ByteLength(content);
    if (this.totalUsedBytes() - existingBytes + nextBytes > this.quotaBytes) {
      const err = new Error('QuotaExceededError: simulated OPFS quota exceeded.');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.files.set(path, content);
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(path);
  }

  async estimateQuota(): Promise<{ usage: number; quota: number } | null> {
    return { usage: this.totalUsedBytes(), quota: this.quotaBytes };
  }
}

const JOURNAL_SLOT_A = 'cep-restore-journal-a.json';
const JOURNAL_SLOT_B = 'cep-restore-journal-b.json';

async function signJournalRecord(
  record: Omit<RestoreJournalRecord, 'journalSha256'> & { journalSha256?: string }
): Promise<RestoreJournalRecord> {
  const { journalSha256: _prevSig, ...unsigned } = record;
  const { sha256 } = await computeCanonicalDigest(unsigned);
  return { ...unsigned, journalSha256: sha256 };
}

async function parseVerifiedJournalSlot(raw: string | null): Promise<RestoreJournalRecord | null> {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RestoreJournalRecord;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.restoreOperationId !== 'string' ||
      typeof parsed.epoch !== 'number' ||
      typeof parsed.journalSha256 !== 'string'
    ) {
      return null;
    }
    const { journalSha256, ...unsigned } = parsed;
    const { sha256 } = await computeCanonicalDigest(unsigned);
    if (sha256 !== journalSha256) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function readLatestRestoreJournal(
  backend: DurableFileBackend
): Promise<RestoreJournalRecord | null> {
  if (!backend.isAvailable) return null;
  const [rawA, rawB] = await Promise.all([
    backend.readText(JOURNAL_SLOT_A),
    backend.readText(JOURNAL_SLOT_B),
  ]);
  const [a, b] = await Promise.all([
    parseVerifiedJournalSlot(rawA),
    parseVerifiedJournalSlot(rawB),
  ]);
  if (a && b) return b.epoch >= a.epoch ? b : a;
  return a ?? b ?? null;
}

export async function writeRestoreJournalSlot(
  backend: DurableFileBackend,
  record: Omit<RestoreJournalRecord, 'journalSha256'>
): Promise<RestoreJournalRecord> {
  const signed = await signJournalRecord(record);
  const slotPath = record.epoch % 2 === 1 ? JOURNAL_SLOT_A : JOURNAL_SLOT_B;
  await backend.writeText(slotPath, canonicalForensicStringify(signed));
  return signed;
}

export async function clearRestoreJournalAndSnapshot(
  backend: DurableFileBackend,
  snapshotFile?: string | null
): Promise<void> {
  if (snapshotFile) {
    await backend.deleteFile(snapshotFile);
  }
  await backend.deleteFile(JOURNAL_SLOT_A);
  await backend.deleteFile(JOURNAL_SLOT_B);
}

export interface FiveGateVerificationResult {
  passed: boolean;
  failures: string[];
  livePerStoreDigests: Record<StoreName, string>;
  liveWorkspaceDigest: string;
}

/**
 * Executes all 5 post-commit verification gates against a live snapshot of all 25 stores.
 */
export async function runFiveGateVerification(
  liveData: WorkspaceBackupPayload['data'],
  expectedPerStoreDigests: Record<StoreName, string>,
  expectedPerStoreCounts: Record<StoreName, number>
): Promise<FiveGateVerificationResult> {
  const failures: string[] = [];
  const { perStoreDigests, perStoreCounts, workspaceDigest } = await computePerStoreDigests(
    liveData as Record<StoreName, unknown[]>
  );

  // Gate 1 & Gate 2: Exact 25-store counts & canonical SHA-256 digests
  for (const store of ALL_STORES) {
    if (perStoreCounts[store] !== expectedPerStoreCounts[store]) {
      failures.push(
        `Gate 1 count mismatch on '${store}': live=${perStoreCounts[store]}, expected=${expectedPerStoreCounts[store]}.`
      );
    }
    if (perStoreDigests[store] !== expectedPerStoreDigests[store]) {
      failures.push(`Gate 2 digest mismatch on '${store}'.`);
    }
  }

  // Gate 3: Project foreign-key integrity
  const projectIds = new Set(liveData.projects.map((p) => p.id));
  for (const store of PROJECT_SCOPED_STORES) {
    const rows = liveData[store] as Array<{ id?: string; projectId?: string }>;
    for (const row of rows) {
      if (!row.projectId || !projectIds.has(row.projectId)) {
        failures.push(
          `Gate 3 FK violation: ${store}/${String(row.id)} references missing project '${String(row.projectId)}'.`
        );
      }
    }
  }

  // Gate 4: Phase 5D financial safety invariants (no forged certified anomalies)
  for (const boq of liveData.boq_items) {
    if (boq.financialAnomaly && (boq.eligibleForCertification || !boq.isRateLocked)) {
      failures.push(
        `Gate 4 financial safety violation: quarantined BOQ '${boq.id}' is marked eligible or unlocked.`
      );
    }
    if (boq.eligibleForCertification && (boq.rate < 0 || boq.quantity < 0 || boq.amount < 0)) {
      failures.push(
        `Gate 4 financial safety violation: certified BOQ '${boq.id}' carries negative financial values.`
      );
    }
  }

  // Gate 5: schema_migrations contains CURRENT_SCHEMA_VERSION (v8)
  if (!liveData.schema_migrations.some((m) => m.version === CURRENT_SCHEMA_VERSION)) {
    failures.push(`Gate 5 schema version violation: missing v${CURRENT_SCHEMA_VERSION} migration record.`);
  }

  return {
    passed: failures.length === 0,
    failures,
    livePerStoreDigests: perStoreDigests,
    liveWorkspaceDigest: workspaceDigest,
  };
}

export interface StartupRecoveryOutcome {
  status:
    | 'CLEAN'
    | 'RECOVERED_PRE_COMMIT_ABORT'
    | 'RECOVERED_COMMIT_COMPLETED'
    | 'RECOVERED_ROLLED_BACK'
    | 'BLOCKED_UNRECOVERABLE';
  workspaceBlocked: boolean;
  userNotice: string | null;
  journalSnapshot?: RestoreJournalRecord | null;
}

/**
 * Runs on WorkspaceService.initialize() before granting normal workspace access.
 * Disambiguates all 10 crash windows using live 25-store canonical SHA-256 digest vectors.
 */
export async function reconcileStartupRecovery(
  db: StorageAdapter,
  backend: DurableFileBackend,
  options?: {
    faultHook?: (windowId: CrashWindowId) => void;
    verifyOverride?: (live: WorkspaceBackupPayload['data']) => string[] | null;
  }
): Promise<StartupRecoveryOutcome> {
  const journal = await readLatestRestoreJournal(backend);
  if (!journal) {
    return { status: 'CLEAN', workspaceBlocked: false, userNotice: null };
  }

  if (journal.state === 'RECOVERY_BLOCKED_MANUAL_INTERVENTION') {
    return {
      status: 'BLOCKED_UNRECOVERABLE',
      workspaceBlocked: true,
      userNotice:
        journal.failureReason ??
        'Workspace is locked due to an unrecoverable restore failure. Export diagnostics or restore from an external verified backup.',
      journalSnapshot: journal,
    };
  }

  const runRecoveryUnderLock = async (ctx: ExclusiveLockContext): Promise<StartupRecoveryOutcome> => {
    const now = () => new Date().toISOString();

    // Windows #1, #2, #3: Pre-commit crash (no TX #1 attempted)
    if (
      journal.state === 'VALIDATING' ||
      journal.state === 'SNAPSHOTTING' ||
      journal.state === 'SNAPSHOT_READY'
    ) {
      if (journal.preRestoreWorkspaceDigest) {
        const liveData = await ctx.readAllStoresSnapshot();
        const live = await computePerStoreDigests(liveData as Record<StoreName, unknown[]>);
        if (live.workspaceDigest !== journal.preRestoreWorkspaceDigest) {
          const blocked = await writeRestoreJournalSlot(backend, {
            ...journal,
            epoch: journal.epoch + 1,
            state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
            updatedAt: now(),
            failureReason:
              'Unrecoverable divergence: live database changed unexpectedly before TX #1 started.',
          });
          return {
            status: 'BLOCKED_UNRECOVERABLE',
            workspaceBlocked: true,
            userNotice: blocked.failureReason ?? 'Unrecoverable pre-commit divergence.',
            journalSnapshot: blocked,
          };
        }
      }
      await clearRestoreJournalAndSnapshot(backend, journal.preRestoreSnapshotFile);
      return {
        status: 'RECOVERED_PRE_COMMIT_ABORT',
        workspaceBlocked: false,
        userNotice: 'Previous backup restore was interrupted before modifying the database. Workspace is intact.',
      };
    }

    // Window #10: Cleanup crash
    if (journal.state === 'CLEANING_UP' || journal.state === 'ROLLED_BACK') {
      await clearRestoreJournalAndSnapshot(backend, journal.preRestoreSnapshotFile);
      return {
        status:
          journal.finalOutcome === 'ROLLED_BACK' || journal.state === 'ROLLED_BACK'
            ? 'RECOVERED_ROLLED_BACK'
            : 'RECOVERED_COMMIT_COMPLETED',
        workspaceBlocked: false,
        userNotice:
          journal.finalOutcome === 'ROLLED_BACK' || journal.state === 'ROLLED_BACK'
            ? 'Recovered workspace to pre-restore snapshot after interrupted restore.'
            : 'Completed final cleanup for previously verified backup restore.',
      };
    }

    // Helper: Execute bounded compensating TX #3 rollback from verified OPFS snapshot
    const attemptCompensatingRollback = async (
      currentJournal: RestoreJournalRecord,
      reason: string
    ): Promise<StartupRecoveryOutcome> => {
      if (
        !currentJournal.preRestoreSnapshotFile ||
        !currentJournal.preRestoreSnapshotSha256 ||
        !currentJournal.preRestoreWorkspaceDigest ||
        !currentJournal.preRestorePerStoreDigests
      ) {
        const blocked = await writeRestoreJournalSlot(backend, {
          ...currentJournal,
          epoch: currentJournal.epoch + 1,
          state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
          updatedAt: now(),
          failureReason: `Unrecoverable restore failure (${reason}): pre-restore snapshot metadata missing.`,
        });
        return {
          status: 'BLOCKED_UNRECOVERABLE',
          workspaceBlocked: true,
          userNotice: blocked.failureReason!,
          journalSnapshot: blocked,
        };
      }

      if (currentJournal.rollbackAttempts >= MAX_ROLLBACK_ATTEMPTS) {
        const blocked = await writeRestoreJournalSlot(backend, {
          ...currentJournal,
          epoch: currentJournal.epoch + 1,
          state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
          updatedAt: now(),
          failureReason: `Compensating rollback exhausted ${MAX_ROLLBACK_ATTEMPTS} attempts (${reason}). Download staged OPFS snapshot or restore externally.`,
        });
        return {
          status: 'BLOCKED_UNRECOVERABLE',
          workspaceBlocked: true,
          userNotice: blocked.failureReason!,
          journalSnapshot: blocked,
        };
      }

      const snapText = await backend.readText(currentJournal.preRestoreSnapshotFile);
      if (!snapText) {
        const blocked = await writeRestoreJournalSlot(backend, {
          ...currentJournal,
          epoch: currentJournal.epoch + 1,
          state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
          updatedAt: now(),
          failureReason: `Unrecoverable restore failure (${reason}): OPFS pre-restore snapshot was evicted or missing.`,
        });
        return {
          status: 'BLOCKED_UNRECOVERABLE',
          workspaceBlocked: true,
          userNotice: blocked.failureReason!,
          journalSnapshot: blocked,
        };
      }

      const snapDigest = await sha256Hex(snapText);
      if (snapDigest !== currentJournal.preRestoreSnapshotSha256) {
        const blocked = await writeRestoreJournalSlot(backend, {
          ...currentJournal,
          epoch: currentJournal.epoch + 1,
          state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
          updatedAt: now(),
          failureReason: `Unrecoverable restore failure (${reason}): OPFS pre-restore snapshot SHA-256 verification failed.`,
        });
        return {
          status: 'BLOCKED_UNRECOVERABLE',
          workspaceBlocked: true,
          userNotice: blocked.failureReason!,
          journalSnapshot: blocked,
        };
      }

      const preRestorePayload = decodeForensicValue(JSON.parse(snapText)) as WorkspaceBackupPayload;
      const rollingJournal = await writeRestoreJournalSlot(backend, {
        ...currentJournal,
        epoch: currentJournal.epoch + 1,
        state: 'ROLLING_BACK',
        rollbackAttempts: currentJournal.rollbackAttempts + 1,
        failureReason: reason,
        updatedAt: now(),
      });

      options?.faultHook?.('W8_DURING_TX3_ROLLBACK');

      try {
        await ctx.commitAtomicReplaceAll(preRestorePayload);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const blocked = await writeRestoreJournalSlot(backend, {
          ...rollingJournal,
          epoch: rollingJournal.epoch + 1,
          state:
            rollingJournal.rollbackAttempts >= MAX_ROLLBACK_ATTEMPTS
              ? 'RECOVERY_BLOCKED_MANUAL_INTERVENTION'
              : 'ROLLBACK_REQUIRED',
          failureReason: `TX #3 compensating rollback failed: ${errMsg}`,
          updatedAt: now(),
        });
        return {
          status: 'BLOCKED_UNRECOVERABLE',
          workspaceBlocked: true,
          userNotice: blocked.failureReason!,
          journalSnapshot: blocked,
        };
      }

      options?.faultHook?.('W9_AFTER_TX3_BEFORE_ROLLBACK_VERIFY');

      const afterRollbackData = await ctx.readAllStoresSnapshot();
      const afterRollback = await computePerStoreDigests(
        afterRollbackData as Record<StoreName, unknown[]>
      );
      if (afterRollback.workspaceDigest !== currentJournal.preRestoreWorkspaceDigest) {
        const blocked = await writeRestoreJournalSlot(backend, {
          ...rollingJournal,
          epoch: rollingJournal.epoch + 1,
          state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
          failureReason:
            'Post-rollback digest verification failed: live database does not match pre-restore snapshot.',
          updatedAt: now(),
        });
        return {
          status: 'BLOCKED_UNRECOVERABLE',
          workspaceBlocked: true,
          userNotice: blocked.failureReason!,
          journalSnapshot: blocked,
        };
      }

      const cleaning = await writeRestoreJournalSlot(backend, {
        ...rollingJournal,
        epoch: rollingJournal.epoch + 1,
        state: 'CLEANING_UP',
        finalOutcome: 'ROLLED_BACK',
        updatedAt: now(),
      });
      options?.faultHook?.('W10_DURING_CLEANUP');
      await clearRestoreJournalAndSnapshot(backend, cleaning.preRestoreSnapshotFile);

      return {
        status: 'RECOVERED_ROLLED_BACK',
        workspaceBlocked: false,
        userNotice: `Interrupted backup restore failed verification (${reason}) and was rolled back to the verified pre-restore snapshot.`,
      };
    };

    const liveData = await ctx.readAllStoresSnapshot();
    const live = await computePerStoreDigests(liveData as Record<StoreName, unknown[]>);

    // Windows #4 vs #5 (COMMITTING) & Windows #6 vs #7 (VERIFYING)
    if (journal.state === 'COMMITTING' || journal.state === 'VERIFYING') {
      if (
        journal.state === 'COMMITTING' &&
        journal.preRestoreWorkspaceDigest &&
        live.workspaceDigest === journal.preRestoreWorkspaceDigest
      ) {
        // Window #4: TX #1 aborted atomically by IndexedDB — DB completely intact
        await writeRestoreJournalSlot(backend, {
          ...journal,
          epoch: journal.epoch + 1,
          state: 'CLEANING_UP',
          finalOutcome: 'ROLLED_BACK',
          updatedAt: now(),
        });
        await clearRestoreJournalAndSnapshot(backend, journal.preRestoreSnapshotFile);
        return {
          status: 'RECOVERED_PRE_COMMIT_ABORT',
          workspaceBlocked: false,
          userNotice: 'Interrupted backup restore aborted atomically before commit. Existing workspace data is intact.',
        };
      }

      if (
        journal.targetWorkspaceDigest &&
        journal.targetPerStoreDigests &&
        live.workspaceDigest === journal.targetWorkspaceDigest
      ) {
        // Window #5, #6, or #7: TX #1 committed — run deterministic 5-gate verification
        const verifyingJournal =
          journal.state === 'VERIFYING'
            ? journal
            : await writeRestoreJournalSlot(backend, {
                ...journal,
                epoch: journal.epoch + 1,
                state: 'VERIFYING',
                updatedAt: now(),
              });

        const counts = {} as Record<StoreName, number>;
        for (const s of ALL_STORES) counts[s] = liveData[s].length;
        const gateRes = await runFiveGateVerification(
          liveData,
          journal.targetPerStoreDigests,
          counts
        );
        const overrideFailures = options?.verifyOverride?.(liveData) ?? [];
        const allFailures = [...gateRes.failures, ...overrideFailures];

        if (allFailures.length === 0) {
          const cleaning = await writeRestoreJournalSlot(backend, {
            ...verifyingJournal,
            epoch: verifyingJournal.epoch + 1,
            state: 'CLEANING_UP',
            finalOutcome: 'COMPLETED',
            updatedAt: now(),
          });
          await clearRestoreJournalAndSnapshot(backend, cleaning.preRestoreSnapshotFile);
          return {
            status: 'RECOVERED_COMMIT_COMPLETED',
            workspaceBlocked: false,
            userNotice:
              'Previous backup restore committed before interruption and passed all 5 integrity verification gates.',
          };
        }

        const rollbackReq = await writeRestoreJournalSlot(backend, {
          ...verifyingJournal,
          epoch: verifyingJournal.epoch + 1,
          state: 'ROLLBACK_REQUIRED',
          failureReason: allFailures.join(' '),
          updatedAt: now(),
        });
        return attemptCompensatingRollback(rollbackReq, allFailures.join(' '));
      }

      // Neither preRestore nor target -> unrecoverable divergence
      const blocked = await writeRestoreJournalSlot(backend, {
        ...journal,
        epoch: journal.epoch + 1,
        state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
        failureReason:
          'Unrecoverable database divergence: live 25-store digest matches neither pre-restore nor target snapshot.',
        updatedAt: now(),
      });
      return {
        status: 'BLOCKED_UNRECOVERABLE',
        workspaceBlocked: true,
        userNotice: blocked.failureReason!,
        journalSnapshot: blocked,
      };
    }

    // Windows #8 vs #9 (ROLLBACK_REQUIRED / ROLLING_BACK)
    if (journal.state === 'ROLLBACK_REQUIRED' || journal.state === 'ROLLING_BACK') {
      if (
        journal.preRestoreWorkspaceDigest &&
        live.workspaceDigest === journal.preRestoreWorkspaceDigest
      ) {
        // Window #9: TX #3 already committed before crash!
        await writeRestoreJournalSlot(backend, {
          ...journal,
          epoch: journal.epoch + 1,
          state: 'CLEANING_UP',
          finalOutcome: 'ROLLED_BACK',
          updatedAt: now(),
        });
        await clearRestoreJournalAndSnapshot(backend, journal.preRestoreSnapshotFile);
        return {
          status: 'RECOVERED_ROLLED_BACK',
          workspaceBlocked: false,
          userNotice:
            'Verified that previous rollback committed cleanly; workspace restored to pre-import snapshot.',
        };
      }

      if (
        journal.targetWorkspaceDigest &&
        live.workspaceDigest === journal.targetWorkspaceDigest
      ) {
        // Window #8: TX #3 aborted cleanly; retry bounded rollback
        return attemptCompensatingRollback(
          journal,
          journal.failureReason ?? 'Retrying interrupted compensating rollback.'
        );
      }

      // Divergent state during rollback -> hard lockout
      const blocked = await writeRestoreJournalSlot(backend, {
        ...journal,
        epoch: journal.epoch + 1,
        state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
        failureReason:
          'Unrecoverable divergence during rollback: live database matches neither pre-restore nor failed target state.',
        updatedAt: now(),
      });
      return {
        status: 'BLOCKED_UNRECOVERABLE',
        workspaceBlocked: true,
        userNotice: blocked.failureReason!,
        journalSnapshot: blocked,
      };
    }

    return { status: 'CLEAN', workspaceBlocked: false, userNotice: null };
  };

  if (db.withExclusiveWorkspaceLock) {
    return db.withExclusiveWorkspaceLock('recovery', runRecoveryUnderLock);
  }

  // Fallback for mock adapters without exclusive lock
  return {
    status: 'BLOCKED_UNRECOVERABLE',
    workspaceBlocked: true,
    userNotice: 'Exclusive workspace lock is required for crash recovery.',
    journalSnapshot: journal,
  };
}

export interface CrashSafeRestoreOptions {
  /**
   * Non-OPFS explicit acknowledgement: only permitted when user has exported & confirmed
   * a pre-restore backup externally. Defaults to false (safe refusal when OPFS unavailable).
   */
  allowNonOpfsWithoutRollback?: boolean;
  /**
   * Optional fault-injection hook for deterministic testing of all 10 crash windows.
   */
  faultHook?: (windowId: CrashWindowId) => void;
  /**
   * Optional verification hook for testing Gate failure -> TX #3 compensating rollback.
   */
  verifyOverride?: (live: WorkspaceBackupPayload['data']) => string[] | null;
  /**
   * Callback to write TX #2 post-restore audit record under the exclusive lock.
   */
  onWriteRestoreAudit?: (ctx: ExclusiveLockContext) => Promise<void>;
}

/**
 * Executes the full crash-safe restore protocol under an exclusive workspace lock:
 *   VALIDATING -> SNAPSHOTTING -> SNAPSHOT_READY -> COMMITTING (TX #1) ->
 *   VERIFYING (5 gates) -> TX #2 audit -> CLEANING_UP
 * On post-commit verification failure, executes bounded compensating TX #3 rollback
 * from the SHA-256-verified OPFS pre-restore snapshot.
 */
export async function executeCrashSafeRestore(
  db: StorageAdapter,
  backend: DurableFileBackend,
  validatedTargetPayload: WorkspaceBackupPayload,
  options?: CrashSafeRestoreOptions
): Promise<{
  restoreOperationId: string;
  targetWorkspaceDigest: string;
  opfsRollbackAvailable: boolean;
}> {
  if (!backend.isAvailable && !options?.allowNonOpfsWithoutRollback) {
    throw new BackupSecurityError(
      'OPFS_UNAVAILABLE_REFUSED',
      'Destructive restore refused: browser OPFS durable staging is unavailable. Export and confirm a manual pre-restore backup first.'
    );
  }

  if (!db.withExclusiveWorkspaceLock) {
    throw new BackupSecurityError(
      'EXCLUSIVE_LOCK_UNAVAILABLE',
      'StorageAdapter does not support exclusive workspace freeze locking.'
    );
  }

  return db.withExclusiveWorkspaceLock('import', async (ctx) => {
    const restoreOperationId = `restore-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = () => new Date().toISOString();
    const useOpfs = backend.isAvailable;

    const targetDigests = await computePerStoreDigests(
      validatedTargetPayload.data as Record<StoreName, unknown[]>
    );

    let journal: RestoreJournalRecord | null = null;

    if (useOpfs) {
      journal = await writeRestoreJournalSlot(backend, {
        restoreOperationId,
        epoch: 1,
        state: 'VALIDATING',
        startedAt: now(),
        updatedAt: now(),
        targetSchemaVersion: CURRENT_SCHEMA_VERSION,
        preRestoreSnapshotFile: null,
        preRestoreSnapshotSha256: null,
        preRestorePerStoreDigests: null,
        preRestoreWorkspaceDigest: null,
        targetPerStoreDigests: targetDigests.perStoreDigests,
        targetWorkspaceDigest: targetDigests.workspaceDigest,
        rollbackAttempts: 0,
      });
    }

    options?.faultHook?.('W1_BEFORE_SNAPSHOT');

    // Read pre-restore snapshot in a single readonly IDB transaction
    const preRestoreData = await ctx.readAllStoresSnapshot();
    const preRestorePayload: WorkspaceBackupPayload = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: now(),
      application: 'CIVIL ENGINEER PRO',
      data: preRestoreData,
    };
    const preRestoreDigests = await computePerStoreDigests(
      preRestoreData as Record<StoreName, unknown[]>
    );

    const snapshotFile = `cep-prerestore-${restoreOperationId}.json`;
    let snapshotSha256: string | null = null;

    if (useOpfs && journal) {
      journal = await writeRestoreJournalSlot(backend, {
        ...journal,
        epoch: 2,
        state: 'SNAPSHOTTING',
        preRestoreSnapshotFile: snapshotFile,
        preRestorePerStoreDigests: preRestoreDigests.perStoreDigests,
        preRestoreWorkspaceDigest: preRestoreDigests.workspaceDigest,
        updatedAt: now(),
      });

      options?.faultHook?.('W2_DURING_SNAPSHOT');

      const serializedPreRestore = canonicalForensicStringify(preRestorePayload);
      snapshotSha256 = await sha256Hex(serializedPreRestore);
      await backend.writeText(snapshotFile, serializedPreRestore);

      // Read-back verify OPFS pre-restore snapshot before advancing
      const readBack = await backend.readText(snapshotFile);
      if (!readBack || (await sha256Hex(readBack)) !== snapshotSha256) {
        await clearRestoreJournalAndSnapshot(backend, snapshotFile);
        throw new BackupSecurityError(
          'SNAPSHOT_VERIFY_FAILED',
          'Pre-restore OPFS snapshot failed read-back SHA-256 verification. Aborted before modifying database.'
        );
      }

      journal = await writeRestoreJournalSlot(backend, {
        ...journal,
        epoch: 3,
        state: 'SNAPSHOT_READY',
        preRestoreSnapshotSha256: snapshotSha256,
        updatedAt: now(),
      });

      options?.faultHook?.('W3_AFTER_SNAPSHOT_BEFORE_COMMITTING');

      journal = await writeRestoreJournalSlot(backend, {
        ...journal,
        epoch: 4,
        state: 'COMMITTING',
        updatedAt: now(),
      });
    }

    // TX #1: Single atomic 25-store IndexedDB replacement
    options?.faultHook?.('W4_DURING_TX1');
    await ctx.commitAtomicReplaceAll(validatedTargetPayload);
    options?.faultHook?.('W5_AFTER_TX1_BEFORE_JOURNAL_UPDATE');

    if (useOpfs && journal) {
      journal = await writeRestoreJournalSlot(backend, {
        ...journal,
        epoch: 5,
        state: 'VERIFYING',
        updatedAt: now(),
      });
    }

    options?.faultHook?.('W6_DURING_POST_COMMIT_VERIFY');

    // Post-commit 5-gate verification
    const liveData = await ctx.readAllStoresSnapshot();
    const gateRes = await runFiveGateVerification(
      liveData,
      targetDigests.perStoreDigests,
      targetDigests.perStoreCounts
    );
    const overrideFailures = options?.verifyOverride?.(liveData) ?? [];
    const allFailures = [...gateRes.failures, ...overrideFailures];

    if (allFailures.length > 0) {
      options?.faultHook?.('W7_AFTER_VERIFY_FAIL_BEFORE_ROLLBACK_REQUIRED');
      const failureMsg = allFailures.join(' ');

      if (useOpfs && journal && snapshotSha256) {
        journal = await writeRestoreJournalSlot(backend, {
          ...journal,
          epoch: 6,
          state: 'ROLLBACK_REQUIRED',
          failureReason: failureMsg,
          updatedAt: now(),
        });

        journal = await writeRestoreJournalSlot(backend, {
          ...journal,
          epoch: 7,
          state: 'ROLLING_BACK',
          rollbackAttempts: 1,
          updatedAt: now(),
        });

        options?.faultHook?.('W8_DURING_TX3_ROLLBACK');

        // TX #3: Compensating rollback from verified OPFS snapshot
        const snapText = await backend.readText(snapshotFile);
        if (!snapText || (await sha256Hex(snapText)) !== snapshotSha256) {
          await writeRestoreJournalSlot(backend, {
            ...journal,
            epoch: 8,
            state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
            failureReason: `Post-commit verification failed (${failureMsg}) and OPFS rollback snapshot failed integrity check.`,
            updatedAt: now(),
          });
          throw new BackupSecurityError(
            'ROLLBACK_SNAPSHOT_CORRUPT',
            `Restore verification failed (${failureMsg}) and pre-restore snapshot could not be verified.`
          );
        }

        const verifiedPreRestore = decodeForensicValue(
          JSON.parse(snapText)
        ) as WorkspaceBackupPayload;
        await ctx.commitAtomicReplaceAll(verifiedPreRestore);

        options?.faultHook?.('W9_AFTER_TX3_BEFORE_ROLLBACK_VERIFY');

        const afterRollback = await ctx.readAllStoresSnapshot();
        const afterDigests = await computePerStoreDigests(
          afterRollback as Record<StoreName, unknown[]>
        );
        if (afterDigests.workspaceDigest !== preRestoreDigests.workspaceDigest) {
          await writeRestoreJournalSlot(backend, {
            ...journal,
            epoch: 8,
            state: 'RECOVERY_BLOCKED_MANUAL_INTERVENTION',
            failureReason: 'Compensating rollback verification failed.',
            updatedAt: now(),
          });
          throw new BackupSecurityError(
            'ROLLBACK_VERIFY_FAILED',
            'Compensating TX #3 rollback did not restore pre-import digest.'
          );
        }

        await writeRestoreJournalSlot(backend, {
          ...journal,
          epoch: 9,
          state: 'CLEANING_UP',
          finalOutcome: 'ROLLED_BACK',
          updatedAt: now(),
        });
        options?.faultHook?.('W10_DURING_CLEANUP');
        await clearRestoreJournalAndSnapshot(backend, snapshotFile);
      }

      throw new BackupSecurityError(
        'POST_COMMIT_VERIFICATION_FAILED',
        `Backup restore failed 5-gate verification and was rolled back: ${failureMsg}`
      );
    }

    // TX #2: Write restore audit log under the exclusive lock
    if (options?.onWriteRestoreAudit) {
      await options.onWriteRestoreAudit(ctx);
    }

    if (useOpfs && journal) {
      await writeRestoreJournalSlot(backend, {
        ...journal,
        epoch: 9,
        state: 'CLEANING_UP',
        finalOutcome: 'COMPLETED',
        updatedAt: now(),
      });
      options?.faultHook?.('W10_DURING_CLEANUP');
      await clearRestoreJournalAndSnapshot(backend, snapshotFile);
    }

    return {
      restoreOperationId,
      targetWorkspaceDigest: targetDigests.workspaceDigest,
      opfsRollbackAvailable: useOpfs,
    };
  });
}

/* ============================================================================
 * OVERSIZED (> 64 KB) FORENSIC PAYLOAD RETENTION & HYDRATION (DEF-03)
 * ============================================================================ */

export function casBlobPathForDigest(digest: string): string {
  return `cep-forensic-blobs/sha256/${digest}.json`;
}

export interface ForensicRetentionOptions {
  backend: DurableFileBackend;
  syncQueueSnapshot: readonly SyncQueueItem[];
  allowNonFinancialDegraded?: boolean;
}

/**
 * Persists a frozen forensic history snapshot for a coalesced sync_queue operation:
 * - <= 64 KB: inline full `cep-forensic-value/v1` snapshot + SHA-256 digest
 * - > 64 KB: verified content-addressed OPFS archive (`sha256/<digest>.json`)
 * - Financial/QS/Contract stores NEVER silently degrade to a summary; falls back to
 *   <= 2 MB inline if OPFS unavailable, otherwise rejects coalescing fail-closed.
 */
export async function buildRetainedCoalescedHistoryEntry(
  params: {
    operationId: string;
    operation: 'CREATE' | 'UPDATE' | 'DELETE';
    recordedAt: string;
    baseVersion?: number;
    targetVersion?: number;
    entityType: string;
    payload: unknown;
  },
  options: ForensicRetentionOptions
): Promise<CoalescedHistoryEntry> {
  const { canonicalJson, byteLength, sha256 } = await computeCanonicalDigest(params.payload);
  const isFinancial = FINANCIAL_FORENSIC_STORES.has(params.entityType);

  if (byteLength <= INLINE_FORENSIC_PAYLOAD_LIMIT_BYTES) {
    return deepFreeze({
      operationId: params.operationId,
      operation: params.operation,
      recordedAt: params.recordedAt,
      baseVersion: params.baseVersion,
      targetVersion: params.targetVersion,
      payloadDigest: sha256,
      byteLength,
      storageMode: 'inline',
      payloadSnapshot: structuredClone(params.payload),
    });
  }

  // > 64 KB: Attempt verified OPFS CAS retention (with safe GC of verified synced blobs on quota pressure)
  if (options.backend.isAvailable && byteLength <= MAX_OPFS_CAS_BLOB_BYTES) {
    const attemptOpfsWrite = async (): Promise<boolean> => {
      const est = await options.backend.estimateQuota?.();
      if (est && est.quota > 0 && (est.usage + byteLength) / est.quota >= 0.9) {
        return false;
      }
      const path = casBlobPathForDigest(sha256);
      await options.backend.writeText(path, canonicalJson);
      const readBack = await options.backend.readText(path);
      if (!readBack || (await sha256Hex(readBack)) !== sha256) {
        await options.backend.deleteFile(path);
        throw new Error('OPFS CAS read-back SHA-256 verification failed.');
      }
      return true;
    };

    try {
      const ok = await attemptOpfsWrite();
      if (ok) {
        return deepFreeze({
          operationId: params.operationId,
          operation: params.operation,
          recordedAt: params.recordedAt,
          baseVersion: params.baseVersion,
          targetVersion: params.targetVersion,
          payloadDigest: sha256,
          byteLength,
          storageMode: 'opfs_cas',
          casDigest: sha256,
        });
      }
    } catch {
      // Fall through to GC + single re-attempt
    }

    // Step 2: Reclaim ONLY OPFS blobs exclusively referenced by terminal `synced` items
    const activeDigests = new Set<string>();
    const reclaimableDigests = new Set<string>();
    for (const q of options.syncQueueSnapshot) {
      for (const h of q.coalescedHistory ?? []) {
        if (h.storageMode === 'opfs_cas' && h.casDigest) {
          if (q.status === 'synced') reclaimableDigests.add(h.casDigest);
          else activeDigests.add(h.casDigest);
        }
      }
    }
    for (const digest of reclaimableDigests) {
      if (!activeDigests.has(digest)) {
        await options.backend.deleteFile(casBlobPathForDigest(digest));
      }
    }

    // Step 3: Single re-attempt after safe GC
    try {
      const ok = await attemptOpfsWrite();
      if (ok) {
        return deepFreeze({
          operationId: params.operationId,
          operation: params.operation,
          recordedAt: params.recordedAt,
          baseVersion: params.baseVersion,
          targetVersion: params.targetVersion,
          payloadDigest: sha256,
          byteLength,
          storageMode: 'opfs_cas',
          casDigest: sha256,
        });
      }
    } catch {
      // Fall through to bounded inline fallback or fail-closed rejection
    }
  }

  // Bounded inline fallback (<= 2 MB) for financial/QS records when OPFS is unavailable
  if (isFinancial && !options.backend.isAvailable && byteLength <= MAX_INLINE_FINANCIAL_FALLBACK_BYTES) {
    return deepFreeze({
      operationId: params.operationId,
      operation: params.operation,
      recordedAt: params.recordedAt,
      baseVersion: params.baseVersion,
      targetVersion: params.targetVersion,
      payloadDigest: sha256,
      byteLength,
      storageMode: 'inline',
      payloadSnapshot: structuredClone(params.payload),
      retentionNote: 'OPFS unavailable; retained full financial forensic snapshot inline (<= 2 MB).',
    });
  }

  // Non-financial explicit user-authorized degraded mode ONLY (never silent)
  if (!isFinancial && options.allowNonFinancialDegraded) {
    return deepFreeze({
      operationId: params.operationId,
      operation: params.operation,
      recordedAt: params.recordedAt,
      baseVersion: params.baseVersion,
      targetVersion: params.targetVersion,
      payloadDigest: sha256,
      byteLength,
      storageMode: 'digest_and_metadata_only',
      retentionNote: 'Explicitly authorized non-financial degraded retention (digest & metadata only).',
    });
  }

  // Step 4: Fail-closed rejection (NEVER silently summarize financial/QS/contractual records)
  throw new ForensicRetentionError(
    options.backend.isAvailable ? 'FORENSIC_QUOTA_EXHAUSTED' : 'FORENSIC_RETENTION_REQUIRED',
    `Cannot coalesce ${params.entityType} operation (${byteLength} bytes) without guaranteed forensic snapshot retention. Sync pending operations or free storage first.`
  );
}

/**
 * Hydrates a retrieved SyncQueueItem after IndexedDB structured cloning:
 * 1. Verifies SHA-256 digest of payload & all inline/OPFS CAS coalescedHistory entries
 * 2. Recursively deep-freezes the returned object graph in memory
 * 3. Flags `requires_manual_review` / `forensic_digest_mismatch` if tampering/corruption is detected
 */
export async function hydrateVerifiedImmutableSyncQueueItem(
  raw: SyncQueueItem,
  backend?: DurableFileBackend
): Promise<{ item: Readonly<SyncQueueItem>; integrityValid: boolean; mismatchReason?: string }> {
  const clone = structuredClone(raw);

  if (clone.payloadDigest) {
    const { sha256 } = await computeCanonicalDigest(clone.payload);
    if (sha256 !== clone.payloadDigest) {
      const flagged: SyncQueueItem = {
        ...clone,
        status: 'requires_manual_review',
        resolution: 'forensic_digest_mismatch',
        requiresReviewBeforeReplay: true,
        errorMessage: `Forensic digest mismatch on sync_queue/${clone.id}: expected ${clone.payloadDigest}, computed ${sha256}.`,
      };
      return {
        item: deepFreeze(flagged),
        integrityValid: false,
        mismatchReason: flagged.errorMessage,
      };
    }
  }

  for (const entry of clone.coalescedHistory ?? []) {
    if (entry.storageMode === 'inline' && entry.payloadSnapshot !== undefined) {
      const { sha256 } = await computeCanonicalDigest(entry.payloadSnapshot);
      if (sha256 !== entry.payloadDigest) {
        const flagged: SyncQueueItem = {
          ...clone,
          status: 'requires_manual_review',
          resolution: 'forensic_digest_mismatch',
          requiresReviewBeforeReplay: true,
          errorMessage: `Forensic history snapshot mismatch for op '${entry.operationId}'.`,
        };
        return {
          item: deepFreeze(flagged),
          integrityValid: false,
          mismatchReason: flagged.errorMessage,
        };
      }
    } else if (entry.storageMode === 'opfs_cas' && entry.casDigest && backend?.isAvailable) {
      const casText = await backend.readText(casBlobPathForDigest(entry.casDigest));
      if (!casText || (await sha256Hex(casText)) !== entry.payloadDigest) {
        const flagged: SyncQueueItem = {
          ...clone,
          status: 'requires_manual_review',
          resolution: 'forensic_digest_mismatch',
          requiresReviewBeforeReplay: true,
          errorMessage: `OPFS forensic CAS blob missing or corrupted for op '${entry.operationId}'.`,
        };
        return {
          item: deepFreeze(flagged),
          integrityValid: false,
          mismatchReason: flagged.errorMessage,
        };
      }
    }
  }

  return { item: deepFreeze(clone), integrityValid: true };
}
