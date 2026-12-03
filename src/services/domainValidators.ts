import type {
  ApprovalStatus,
  AutomationTrigger,
  BusinessEntryKind,
  BusinessEntryStatus,
  CadEntityKind,
  CadStatus,
  CalculationRecord,
  ContractRecordKind,
  ContractRecordStatus,
  DocumentStatus,
  DocumentType,
  KnowledgeCategory,
  QaqcRecordType,
  QaqcStatus,
  RateSource,
} from '../types/domain';

const VALID_ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidEntityId(id: string): boolean {
  return typeof id === 'string' && VALID_ENTITY_ID_RE.test(id);
}

export function clampString(value: string | null | undefined, maxLength: number): string {
  const trimmed = (value ?? '').trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength);
}

export const BOQ_LIMITS = {
  itemNo: 32,
  category: 80,
  description: 600,
  unit: 24,
  mrsCode: 64,
  idRef: 128,
  approvedBy: 160,
  approvedAt: 64,
  edition: 64,
  district: 64,
  sourceDocument: 240,
  pageReference: 64,
} as const;

export const VALID_BOQ_RATE_SOURCES: readonly RateSource[] = [
  'Verified Official MRS Rate',
  'Imported — Not Verified',
  'NSI — Rate Required',
  'Market Rate',
  'User Entered',
  'Approved Rate Analysis',
  'Rejected',
  'Superseded',
];

export const VALID_BOQ_APPROVAL_STATUSES: readonly ApprovalStatus[] = [
  'Draft',
  'Submitted',
  'Approved',
  'Rejected',
];

export const TASK_LIMITS = {
  title: 240,
  discipline: 80,
  dueDate: 32,
} as const;

export const CALC_LIMITS = {
  module: 32,
  title: 200,
  code: 64,
  status: 16,
  maxMapKeys: 32,
  mapKeyLen: 48,
  mapValLen: 160,
} as const;

export const SURVEY_LIMITS = {
  pointNo: 40,
  code: 32,
  description: 240,
  datum: 64,
  minCoord: -20000000,
  maxCoord: 20000000,
  minElev: -1000,
  maxElev: 10000,
} as const;

export const QAQC_LIMITS = {
  recordNo: 48,
  title: 200,
  location: 160,
  inspector: 120,
  unit: 24,
  notes: 500,
  minVal: -1000000,
  maxVal: 1000000,
} as const;

export const CAD_LIMITS = {
  modelNo: 48,
  title: 200,
  discipline: 80,
  notes: 500,
  maxLayers: 10000,
  maxEntities: 10000000,
} as const;

export const CONTRACT_LIMITS = {
  refNo: 48,
  title: 200,
  counterparty: 160,
  dueDate: 32,
  notes: 500,
  maxAmount: 100000000000,
} as const;

export const BUSINESS_LIMITS = {
  refNo: 48,
  title: 200,
  counterparty: 160,
  notes: 500,
  maxAmount: 100000000000,
} as const;

export const KNOWLEDGE_LIMITS = {
  codeRef: 64,
  title: 200,
  sourceCitation: 240,
  content: 2000,
  maxTags: 12,
} as const;

export const GIS_LAYER_LIMITS = {
  name: 160,
  color: 32,
  storagePath: 512,
  downloadUrl: 1024,
  warningLen: 240,
  maxWarnings: 10,
} as const;

export const STUDIO_SCENE_LIMITS = {
  title: 160,
  isolatedPartId: 120,
  snapshotDocId: 128,
  snapshotUrl: 1024,
  notes: 500,
} as const;

export const AUTOMATION_LIMITS = {
  name: 200,
  conditionSummary: 300,
  actionType: 200,
  lastRunAt: 64,
  lastOutcome: 500,
  maxRunCount: 1000000,
} as const;

export const PLUGIN_LIMITS = {
  pluginKey: 120,
  name: 160,
  versionLabel: 32,
  category: 80,
  description: 500,
  author: 120,
  maxPermissions: 16,
  permLen: 48,
} as const;

export const VALID_QAQC_TYPES: readonly QaqcRecordType[] = [
  'IR',
  'MIR',
  'RFI',
  'NCR',
  'CUBE_TEST',
  'HSE_AUDIT',
];

export const VALID_QAQC_STATUSES: readonly QaqcStatus[] = ['Open', 'Passed', 'Failed', 'Closed'];

export const VALID_CAD_KINDS: readonly CadEntityKind[] = [
  'ARCH_PLAN',
  'DXF_EXCHANGE',
  'LANDXML_TIN',
  'BIM_CLASH',
];

export const VALID_CAD_STATUSES: readonly CadStatus[] = [
  'Draft',
  'Coordinated',
  'Clash Flagged',
  'Issued',
];

export const VALID_CALC_MODULES: readonly CalculationRecord['module'][] = [
  'Civil',
  'Structural',
  'Surveying',
  'Roads',
  'Geotech',
  'Water',
];

export const VALID_CALC_STATUSES: readonly CalculationRecord['status'][] = [
  'Verified',
  'Draft',
  'Warning',
];

export const VALID_CONTRACT_KINDS: readonly ContractRecordKind[] = [
  'CONTRACT',
  'VO',
  'PO',
  'SUPPLIER',
  'CLAIM',
];

export const VALID_CONTRACT_STATUSES: readonly ContractRecordStatus[] = [
  'Draft',
  'Active',
  'Pending Approval',
  'Approved',
  'Closed',
];

export const VALID_BUSINESS_KINDS: readonly BusinessEntryKind[] = [
  'INVOICE',
  'EXPENSE',
  'CLIENT',
  'GBP_POST',
  'GBP_REPLY',
  'GBP_PROFILE',
];

export const VALID_BUSINESS_STATUSES: readonly BusinessEntryStatus[] = [
  'Draft',
  'Issued',
  'Paid',
  'Pending Approval',
  'Ready',
  'Rejected',
];

export const VALID_KNOWLEDGE_CATEGORIES: readonly KnowledgeCategory[] = [
  'Structural Codes',
  'Concrete & Materials',
  'Geotech & Roads',
  'Hydraulics',
  'QS & Contracts',
  'Field Notes',
];

export const VALID_AUTOMATION_TRIGGERS: readonly AutomationTrigger[] = [
  'CUBE_TEST_FAILED',
  'BOQ_OVER_BUDGET',
  'TASK_DELAYED',
  'PENDING_VARIATION_ORDER',
  'MANUAL',
];

// Document & Attachment Validation Helpers
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

export const DOCUMENT_LIMITS = {
  docNo: 64,
  title: 240,
  revision: 16,
  author: 120,
  storagePath: 512,
  fileName: 240,
  mimeType: 120,
  downloadUrl: 1024,
} as const;

export const VALID_DOCUMENT_TYPES: readonly DocumentType[] = [
  'DPR',
  'MPR',
  'RFI',
  'NCR',
  'BOQ',
  'Calculation',
  'Method Statement',
  'Drawing',
];

export const VALID_DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  'Draft',
  'In Review',
  'Issued',
  'Approved',
];

export const ALLOWED_DOCUMENT_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.csv',
  '.xlsx',
  '.xls',
  '.docx',
  '.doc',
  '.dxf',
  '.dwg',
  '.kml',
  '.kmz',
  '.xml',
  '.txt',
  '.json',
  '.geojson',
] as const;

export const ALLOWED_AVATAR_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.csv': 'text/csv',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.dxf': 'application/dxf',
  '.dwg': 'application/acad',
  '.kml': 'application/vnd.google-earth.kml+xml',
  '.kmz': 'application/vnd.google-earth.kmz',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
};

export const DOCUMENT_ACCEPT_STRING = ALLOWED_DOCUMENT_EXTENSIONS.join(',');

export function getFileExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx).toLowerCase();
}

export function sanitizeStorageFileName(rawName: string): string {
  const base = (rawName ?? '').split(/[\\/]/).pop()?.trim() ?? '';
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/^\.+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_');

  if (!cleaned) {
    return 'engineering_file.bin';
  }
  if (cleaned.length <= 180) {
    return cleaned;
  }
  const ext = getFileExtension(cleaned);
  const stemLen = Math.max(1, 180 - ext.length);
  return `${cleaned.slice(0, stemLen)}${ext}`;
}

export function resolveUploadContentType(extension: string, browserType?: string): string {
  const trimmed = (browserType ?? '').trim().toLowerCase();
  if (
    trimmed &&
    (trimmed === 'application/pdf' ||
      trimmed.startsWith('image/') ||
      trimmed.startsWith('text/') ||
      trimmed.startsWith('application/vnd.') ||
      trimmed === 'application/json' ||
      trimmed === 'application/geo+json' ||
      trimmed === 'application/xml' ||
      trimmed === 'application/msword' ||
      trimmed === 'application/dxf' ||
      trimmed === 'application/acad' ||
      trimmed === 'application/dwg')
  ) {
    return trimmed;
  }
  return EXTENSION_MIME_MAP[extension] ?? 'application/octet-stream';
}

export function formatFileSize(bytes?: number): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface FileValidationResult {
  valid: boolean;
  errors: string[];
  sanitizedName: string;
  extension: string;
  contentType: string;
}

export function validateUploadFile(
  file: { name: string; size: number; type?: string },
  kind: 'document' | 'avatar' = 'document'
): FileValidationResult {
  const errors: string[] = [];
  const sanitizedName = sanitizeStorageFileName(file.name);
  const extension = getFileExtension(sanitizedName);
  const maxBytes = kind === 'avatar' ? MAX_AVATAR_BYTES : MAX_DOCUMENT_BYTES;
  const allowedExts: readonly string[] =
    kind === 'avatar' ? ALLOWED_AVATAR_EXTENSIONS : ALLOWED_DOCUMENT_EXTENSIONS;

  if (!file.name || !file.name.trim()) {
    errors.push('File name is required.');
  }
  if (!extension || !allowedExts.includes(extension)) {
    errors.push(
      `Unsupported file extension '${extension || 'none'}'. Allowed: ${allowedExts.join(', ')}.`
    );
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    errors.push('File must be non-empty (> 0 bytes).');
  } else if (file.size > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    errors.push(`File exceeds the ${limitMb} MB limit (${formatFileSize(file.size)}).`);
  }

  const contentType = resolveUploadContentType(extension, file.type);

  return {
    valid: errors.length === 0,
    errors,
    sanitizedName,
    extension,
    contentType,
  };
}

export function validateDocumentInput(input: {
  projectId: string;
  docNo: string;
  title: string;
  revision?: string;
}): string[] {
  const errors: string[] = [];
  if (!input.projectId || !isValidEntityId(input.projectId)) {
    errors.push('Select a valid parent project.');
  }
  if (!input.docNo.trim()) {
    errors.push('Document number (Doc No.) is required.');
  } else if (input.docNo.trim().length > DOCUMENT_LIMITS.docNo) {
    errors.push(`Document number cannot exceed ${DOCUMENT_LIMITS.docNo} characters.`);
  }
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('Document title must be at least 2 characters.');
  } else if (input.title.trim().length > DOCUMENT_LIMITS.title) {
    errors.push(`Document title cannot exceed ${DOCUMENT_LIMITS.title} characters.`);
  }
  if (input.revision && input.revision.trim().length > DOCUMENT_LIMITS.revision) {
    errors.push(`Revision cannot exceed ${DOCUMENT_LIMITS.revision} characters.`);
  }
  return errors;
}

export function validateBoqItemInput(input: {
  projectId: string;
  itemNo: string;
  description: string;
  unit: string;
  quantity: number;
  rate: number;
  isNSI?: boolean;
  mrsCode?: string;
}): string[] {
  const errors: string[] = [];
  if (!isValidEntityId(input.projectId)) errors.push('Parent project is required.');
  if (!input.itemNo.trim()) errors.push('BOQ Item No. is required.');
  if (!input.description.trim()) errors.push('BOQ item description is required.');
  if (!input.unit.trim()) errors.push('Unit is required.');
  if (!Number.isFinite(input.quantity) || input.quantity < 0) {
    errors.push('Quantity must be a non-negative number.');
  }
  if (!Number.isFinite(input.rate) || input.rate < 0) {
    errors.push('Rate must be a non-negative number.');
  }
  if (input.isNSI === false && !input.mrsCode?.trim()) {
    errors.push('Schedule (MRS) items should specify an MRS code or mark NSI.');
  }
  return errors;
}

export function sanitizeScalarMap(
  raw: Record<string, unknown> | undefined
): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (Object.keys(out).length >= CALC_LIMITS.maxMapKeys) break;
    const key = clampString(k, CALC_LIMITS.mapKeyLen);
    if (!key) continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = v;
    } else if (typeof v === 'string') {
      out[key] = clampString(v, CALC_LIMITS.mapValLen);
    } else if (typeof v === 'boolean') {
      out[key] = v ? 'true' : 'false';
    }
  }
  return out;
}

export function validateCalculationInput(input: {
  projectId: string;
  title: string;
  code: string;
}): string[] {
  const errors: string[] = [];
  if (!isValidEntityId(input.projectId)) errors.push('Parent project is required.');
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('Calculation title must be at least 2 characters.');
  }
  if (!input.code.trim()) errors.push('Design code or formula reference is required.');
  return errors;
}

export function validateSurveyPointInput(input: {
  projectId: string;
  pointNo: string;
  easting: number;
  northing: number;
  elevation: number;
}): string[] {
  const errors: string[] = [];
  if (!isValidEntityId(input.projectId)) errors.push('Parent project is required.');
  if (!input.pointNo.trim()) errors.push('Point ID / Benchmark No. is required.');
  if (
    !Number.isFinite(input.easting) ||
    input.easting < SURVEY_LIMITS.minCoord ||
    input.easting > SURVEY_LIMITS.maxCoord
  ) {
    errors.push('Easting must be a valid coordinate within ±20,000,000 m.');
  }
  if (
    !Number.isFinite(input.northing) ||
    input.northing < SURVEY_LIMITS.minCoord ||
    input.northing > SURVEY_LIMITS.maxCoord
  ) {
    errors.push('Northing must be a valid coordinate within ±20,000,000 m.');
  }
  if (
    !Number.isFinite(input.elevation) ||
    input.elevation < SURVEY_LIMITS.minElev ||
    input.elevation > SURVEY_LIMITS.maxElev
  ) {
    errors.push('Elevation (RL) must be between -1,000 m and +10,000 m.');
  }
  return errors;
}

export function validateTaskInput(input: {
  projectId: string;
  title: string;
  durationDays?: number;
  startOffsetDays?: number;
}): string[] {
  const errors: string[] = [];
  if (!isValidEntityId(input.projectId)) errors.push('Parent project is required.');
  if (!input.title.trim()) errors.push('Task title is required.');
  if (
    input.durationDays !== undefined &&
    (!Number.isFinite(input.durationDays) || input.durationDays < 1 || input.durationDays > 3650)
  ) {
    errors.push('Task duration must be between 1 and 3,650 days.');
  }
  if (
    input.startOffsetDays !== undefined &&
    (!Number.isFinite(input.startOffsetDays) ||
      input.startOffsetDays < 0 ||
      input.startOffsetDays > 3650)
  ) {
    errors.push('Task start offset must be between 0 and 3,650 days.');
  }
  return errors;
}

export function validateQaqcInput(input: {
  projectId: string;
  recordNo: string;
  title: string;
  measuredValue?: number;
  targetValue?: number;
}): string[] {
  const errors: string[] = [];
  if (!isValidEntityId(input.projectId)) errors.push('Parent project is required.');
  if (!input.recordNo.trim()) errors.push('QA/QC Record No. is required.');
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('QA/QC title must be at least 2 characters.');
  }
  if (
    input.measuredValue !== undefined &&
    (!Number.isFinite(input.measuredValue) ||
      input.measuredValue < QAQC_LIMITS.minVal ||
      input.measuredValue > QAQC_LIMITS.maxVal)
  ) {
    errors.push('Measured value must be finite and within ±1,000,000.');
  }
  if (
    input.targetValue !== undefined &&
    (!Number.isFinite(input.targetValue) ||
      input.targetValue < QAQC_LIMITS.minVal ||
      input.targetValue > QAQC_LIMITS.maxVal)
  ) {
    errors.push('Target value must be finite and within ±1,000,000.');
  }
  return errors;
}

export function validateCadInput(input: {
  projectId: string;
  modelNo: string;
  title: string;
  layerCount: number;
  entityCount: number;
}): string[] {
  const errors: string[] = [];
  if (!isValidEntityId(input.projectId)) errors.push('Parent project is required.');
  if (!input.modelNo.trim()) errors.push('Drawing / Model No. is required.');
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('CAD/BIM title must be at least 2 characters.');
  }
  if (
    !Number.isFinite(input.layerCount) ||
    input.layerCount < 0 ||
    input.layerCount > CAD_LIMITS.maxLayers
  ) {
    errors.push('Layer count must be between 0 and 10,000.');
  }
  if (
    !Number.isFinite(input.entityCount) ||
    input.entityCount < 0 ||
    input.entityCount > CAD_LIMITS.maxEntities
  ) {
    errors.push('Entity count must be non-negative.');
  }
  return errors;
}

export function validateContractInput(input: {
  projectId: string;
  refNo: string;
  title: string;
  amount: number;
}): string[] {
  const errors: string[] = [];
  if (!isValidEntityId(input.projectId)) errors.push('Parent project is required.');
  if (!input.refNo.trim()) errors.push('Contract / PO reference number is required.');
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('Title must be at least 2 characters.');
  }
  if (
    !Number.isFinite(input.amount) ||
    input.amount < 0 ||
    input.amount > CONTRACT_LIMITS.maxAmount
  ) {
    errors.push('Amount must be finite and non-negative.');
  }
  return errors;
}

export function validateBusinessEntryInput(input: {
  refNo: string;
  title: string;
  amount: number;
}): string[] {
  const errors: string[] = [];
  if (!input.refNo.trim()) errors.push('Reference number is required.');
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('Title must be at least 2 characters.');
  }
  if (
    !Number.isFinite(input.amount) ||
    input.amount < 0 ||
    input.amount > BUSINESS_LIMITS.maxAmount
  ) {
    errors.push('Amount must be finite and non-negative.');
  }
  return errors;
}

export function validateKnowledgeNoteInput(input: {
  codeRef: string;
  title: string;
  sourceCitation: string;
  content: string;
}): string[] {
  const errors: string[] = [];
  if (!input.codeRef.trim()) errors.push('Standard / code clause reference is required.');
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('Note title must be at least 2 characters.');
  }
  if (!input.sourceCitation.trim() || input.sourceCitation.trim().length < 2) {
    errors.push('Source citation is required.');
  }
  if (!input.content.trim() || input.content.trim().length < 2) {
    errors.push('Technical content is required.');
  }
  return errors;
}

export function validateGisLayerInput(input: {
  projectId: string;
  name: string;
  features: unknown[];
}): string[] {
  const errors: string[] = [];
  if (!input.projectId || !isValidEntityId(input.projectId)) {
    errors.push('Select a valid parent project for the GIS overlay layer.');
  }
  if (!input.name.trim()) {
    errors.push('GIS layer name is required.');
  } else if (input.name.trim().length > GIS_LAYER_LIMITS.name) {
    errors.push(`GIS layer name cannot exceed ${GIS_LAYER_LIMITS.name} characters.`);
  }
  if (!Array.isArray(input.features) || input.features.length === 0) {
    errors.push('GIS layer must contain at least one valid geometry feature.');
  }
  return errors;
}

export function validateStudioSceneInput(input: {
  projectId: string;
  title: string;
}): string[] {
  const errors: string[] = [];
  if (!input.projectId || !isValidEntityId(input.projectId)) {
    errors.push('Select a valid parent project before saving a 3D Studio scene.');
  }
  if (!input.title.trim() || input.title.trim().length < 2) {
    errors.push('Scene title must be at least 2 characters.');
  } else if (input.title.trim().length > STUDIO_SCENE_LIMITS.title) {
    errors.push(`Scene title cannot exceed ${STUDIO_SCENE_LIMITS.title} characters.`);
  }
  return errors;
}

export function validateAutomationWorkflowInput(input: {
  name: string;
  trigger?: AutomationTrigger;
}): string[] {
  const errors: string[] = [];
  if (!input.name.trim()) {
    errors.push('Workflow name is required.');
  } else if (input.name.trim().length > AUTOMATION_LIMITS.name) {
    errors.push(`Workflow name cannot exceed ${AUTOMATION_LIMITS.name} characters.`);
  }
  if (input.trigger && !VALID_AUTOMATION_TRIGGERS.includes(input.trigger)) {
    errors.push('Invalid automation trigger.');
  }
  return errors;
}

export function validatePluginInput(input: {
  pluginKey: string;
  name: string;
}): string[] {
  const errors: string[] = [];
  if (!input.pluginKey.trim()) errors.push('Plugin key is required.');
  if (!input.name.trim()) errors.push('Plugin display name is required.');
  return errors;
}
