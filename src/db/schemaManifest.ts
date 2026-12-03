import type { StoreName } from './storageAdapter';

export interface StoreIndexSpec {
  readonly name: string;
  readonly keyPath: string | string[];
  readonly unique: boolean;
}

export interface StoreSchemaSpec {
  readonly name: StoreName;
  readonly keyPath: 'id' | 'version';
  readonly indexes: readonly StoreIndexSpec[];
}

export const SCHEMA_VERSION_8_NAME = 'phaseD02_declarative_indexes_and_forensic_hardening';

/**
 * Declarative schema manifest for all 25 IndexedDB object stores of CivilEngineerProDB.
 * Guarantees fresh installs (v0 -> v8) and legacy upgrades (v1..v7 -> v8, including
 * previously installed v7 databases missing mrs_rates/rate_analyses secondary indexes)
 * converge to the exact same store and index topology with zero data loss.
 */
export const SCHEMA_MANIFEST_V8: readonly StoreSchemaSpec[] = [
  { name: 'users', keyPath: 'id', indexes: [] },
  { name: 'projects', keyPath: 'id', indexes: [] },
  {
    name: 'boq_items',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'boq_revisions',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'measurement_sheets',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'mrs_rates',
    keyPath: 'id',
    indexes: [
      { name: 'itemCode', keyPath: 'itemCode', unique: false },
      { name: 'district', keyPath: 'district', unique: false },
      { name: 'edition', keyPath: 'edition', unique: false },
      { name: 'chapter', keyPath: 'chapter', unique: false },
    ],
  },
  {
    name: 'rate_analyses',
    keyPath: 'id',
    indexes: [
      { name: 'projectId', keyPath: 'projectId', unique: false },
      { name: 'itemNo', keyPath: 'itemNo', unique: false },
    ],
  },
  {
    name: 'tasks',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'documents',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'calculations',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'survey_points',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'gis_layers',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'qaqc_records',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'cad_records',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'studio_scenes',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  {
    name: 'contract_records',
    keyPath: 'id',
    indexes: [{ name: 'projectId', keyPath: 'projectId', unique: false }],
  },
  { name: 'business_entries', keyPath: 'id', indexes: [] },
  { name: 'knowledge_notes', keyPath: 'id', indexes: [] },
  { name: 'automation_workflows', keyPath: 'id', indexes: [] },
  { name: 'plugins', keyPath: 'id', indexes: [] },
  { name: 'agents', keyPath: 'id', indexes: [] },
  {
    name: 'audit_logs',
    keyPath: 'id',
    indexes: [{ name: 'timestamp', keyPath: 'timestamp', unique: false }],
  },
  {
    name: 'sync_queue',
    keyPath: 'id',
    indexes: [{ name: 'status', keyPath: 'status', unique: false }],
  },
  { name: 'settings', keyPath: 'id', indexes: [] },
  { name: 'schema_migrations', keyPath: 'version', indexes: [] },
] as const;

export const SCHEMA_MANIFEST_BY_STORE: ReadonlyMap<StoreName, StoreSchemaSpec> = new Map(
  SCHEMA_MANIFEST_V8.map((spec) => [spec.name, spec])
);

export interface UpgradeDbLike {
  objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string, options: { keyPath: string }): UpgradeObjectStoreLike;
}

export interface UpgradeObjectStoreLike {
  indexNames: { contains(name: string): boolean };
  createIndex(name: string, keyPath: string | string[], options: { unique: boolean }): unknown;
  put(value: unknown): unknown;
}

export interface UpgradeTransactionLike {
  objectStore(name: string): UpgradeObjectStoreLike;
}

/**
 * Declaratively applies all 25 object stores and all secondary indexes inside an
 * IndexedDB onupgradeneeded transaction. Strictly additive — never deletes stores or records.
 */
export function applyDeclarativeSchemaV8(
  db: UpgradeDbLike,
  upgradeTx: UpgradeTransactionLike,
  targetVersion: number
): { storesCreated: string[]; indexesCreated: string[] } {
  const storesCreated: string[] = [];
  const indexesCreated: string[] = [];

  for (const spec of SCHEMA_MANIFEST_V8) {
    let os: UpgradeObjectStoreLike;
    if (!db.objectStoreNames.contains(spec.name)) {
      os = db.createObjectStore(spec.name, { keyPath: spec.keyPath });
      storesCreated.push(spec.name);
    } else {
      os = upgradeTx.objectStore(spec.name);
    }

    for (const idx of spec.indexes) {
      if (!os.indexNames.contains(idx.name)) {
        os.createIndex(idx.name, idx.keyPath, { unique: idx.unique });
        indexesCreated.push(`${spec.name}.${idx.name}`);
      }
    }
  }

  // Record migration inside the upgrade transaction so init() needs zero post-open writes.
  const migrationsStore = upgradeTx.objectStore('schema_migrations');
  migrationsStore.put({
    version: targetVersion,
    name: SCHEMA_VERSION_8_NAME,
    appliedAt: new Date().toISOString(),
  });

  return { storesCreated, indexesCreated };
}
