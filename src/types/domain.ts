import type {
  FinancialAnomalyRecord,
  ZeroRateNSIClassification,
} from '../engineering/financialIntegrity';

export type ModuleId =
  | 'dashboard'
  | 'projects'
  | 'civil-engineering'
  | 'quantity-surveying'
  | 'surveying-gis'
  | 'topographic-survey'
  | 'structural-engineering'
  | 'architecture'
  | 'cad-bim'
  | 'studio-3d'
  | 'roads-highways'
  | 'geotechnical'
  | 'water-environmental'
  | 'construction-management'
  | 'qaqc-hse'
  | 'documents-reports'
  | 'contracts-procurement'
  | 'business-management'
  | 'google-business'
  | 'knowledge-hub'
  | 'ai-center'
  | 'ai-agents'
  | 'automation-center'
  | 'plugin-marketplace'
  | 'settings';

export type ModuleCategory =
  | 'Core Workspace'
  | 'Engineering & Design'
  | 'Spatial & Infrastructure'
  | 'Field & Delivery'
  | 'Business & Knowledge'
  | 'Intelligence & System';

export type ModuleLifecycleStatus =
  | 'Not Started'
  | 'Design Reviewed'
  | 'In Development'
  | 'Implemented'
  | 'Testing'
  | 'Verified'
  | 'Blocked';

export type UserRole =
  | 'principal_engineer'
  | 'quantity_surveyor'
  | 'land_surveyor'
  | 'qaqc_inspector'
  | 'viewer';

export type UnitSystem = 'SI' | 'Imperial';
export type ThemeMode = 'dark' | 'light';
export type DesignCode = 'ACI 318' | 'AISC 360' | 'ASCE 7' | 'Eurocode 2' | 'Pakistan Building Code';
export type SyncState = 'synced' | 'pending' | 'conflict';

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  syncState: SyncState;
}

export interface UserProfile extends BaseEntity {
  name: string;
  email: string;
  role: UserRole;
  licenseNo: string;
  organization: string;
}

export type ProjectStatus = 'Active' | 'Planning' | 'On Hold' | 'Completed' | 'Archived';

export interface ProjectSiteCoordinates {
  lat: number;
  lng: number;
  accuracyM?: number;
  pinnedAt?: string;
  source?: 'geolocation' | 'manual' | 'gazetteer';
}

export interface ProjectRecord extends BaseEntity {
  code: string;
  name: string;
  clientName: string;
  consultantName: string;
  contractorName: string;
  location: string;
  siteCoordinates?: ProjectSiteCoordinates;
  contractAmount: number;
  budget: number;
  currency: string;
  startDate: string;
  completionDate: string;
  status: ProjectStatus;
  progress: number; // 0 - 100
  designCode: DesignCode;
  unitSystem: UnitSystem;
}

export type RateSource =
  | 'Verified Official MRS Rate'
  | 'Imported — Not Verified'
  | 'NSI — Rate Required'
  | 'Market Rate'
  | 'User Entered'
  | 'Approved Rate Analysis'
  | 'Rejected'
  | 'Superseded';

export type ApprovalStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected';

export type NSILifecycleStatus =
  | 'Draft'
  | 'Rate Required'
  | 'Analysis in Progress'
  | 'Submitted for Review'
  | 'Reviewed'
  | 'Approved'
  | 'Rejected'
  | 'Superseded';

export type ResourceCategory = 'material' | 'labour' | 'equipment' | 'carriage' | 'lead_lift' | 'other';

export interface RateAnalysisResourceEntry {
  id: string;
  category: ResourceCategory;
  itemCodeOrRef?: string;
  description: string;
  unit: string;
  targetUnit?: string;
  originalQuantity?: number;
  originalUnit?: string;
  conversionFactor?: number;
  quantity: number;
  unitRate: number;
  totalAmount: number;
  source?: string;
  remarks?: string;
}

export interface RateAnalysisComponent {
  id: string;
  name: string;
  type: 'percentage' | 'fixed';
  operation?: 'addition' | 'deduction';
  value: number;
  basis: 'direct_cost' | 'material_cost' | 'labour_cost' | 'subtotal';
  calculatedAmount: number;
}

export interface RateAnalysisAuditEntry {
  timestamp: string;
  action: string;
  author: string;
  role: string;
  notes?: string;
}

export interface RateAnalysisRecord extends BaseEntity {
  projectId: string;
  boqItemId?: string | null;
  itemNo: string;
  chapter: string;
  description: string;
  unit: string;
  specification?: string;
  lifecycleStatus: NSILifecycleStatus;
  versionNo: number;
  previousRevisionId?: string | null;
  supersededByRevisionId?: string | null;
  supersededAt?: string | null;
  resources: RateAnalysisResourceEntry[];
  components: RateAnalysisComponent[];
  directCost: number;
  additionsTotal: number;
  deductionsTotal: number;
  finalAnalyzedRate: number;
  unitBasis?: string;
  sourceJustification: string;
  createdByUserId?: string;
  submittedBy?: string | null;
  submittedByUserId?: string | null;
  submittedAt?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  approvedBy?: string | null;
  approvedByUserId?: string | null;
  approvedAt?: string | null;
  approvedRevisionId?: string | null;
  approvalNotes?: string;
  rejectedBy?: string | null;
  rejectedByUserId?: string | null;
  rejectedAt?: string | null;
  rejectionNotes?: string;
  zeroRateClassification?: ZeroRateNSIClassification | null;
  zeroRateJustification?: string;
  financialAnomaly?: FinancialAnomalyRecord | null;
  auditTrail: RateAnalysisAuditEntry[];
}


export interface BOQItemRecord extends BaseEntity {
  projectId: string;
  itemNo: string;
  category: string;
  description: string;
  unit: string;
  quantity: number;
  rate: number;
  amount: number;
  mrsCode: string;
  isNSI: boolean;
  remarks: string;
  // Phase 5B: Chapter-wise organization & Revision Awareness
  chapter?: string;
  subchapter?: string;
  specification?: string;
  parentItemId?: string | null;
  isSubItem?: boolean;
  subItemNo?: string;
  sourceOfRate?: RateSource;
  rateApprovalStatus?: ApprovalStatus;
  rateAnalysisId?: string | null;
  rateAnalysisRevisionNo?: number | null;
  rateApprovedBy?: string | null;
  rateApprovedAt?: string | null;
  mrsRateId?: string | null;
  mrsEdition?: string;
  mrsDistrict?: string;
  mrsSourceDocument?: string;
  mrsPageReference?: string;
  isRateLocked?: boolean;
  eligibleForCertification?: boolean;
  revision?: number;
  sortOrder?: number;
  linkedMeasurementSheetId?: string | null;
  zeroRateClassification?: ZeroRateNSIClassification | null;
  zeroRateJustification?: string;
  financialAnomaly?: FinancialAnomalyRecord | null;
}

export interface BOQRevisionRecord extends BaseEntity {
  projectId: string;
  revisionNo: number;
  revisionLabel: string;
  title: string;
  description: string;
  createdBy: string;
  totalValue: number;
  approvedValue: number;
  unapprovedNsiValue: number;
  itemCount: number;
  changesSummary: string;
  itemsSnapshot: BOQItemRecord[];
}

export interface MRSRateRecord extends BaseEntity {
  edition: string; // e.g. "2025 First Bi-Annual"
  district: string; // e.g. "Peshawar", "Mardan", "Swat", "Abbottabad", "DI Khan", "All Districts"
  department: string; // e.g. "Buildings & Roads", "Public Health", "Irrigation"
  chapter: string; // e.g. "Chapter 1: Earthwork", "Chapter 6: Concrete"
  itemCode: string; // e.g. "01-001", "06-012"
  description: string;
  unit: string;
  rateBasis: string; // e.g. "Per 100 CFT", "Per Cubic Metre", "Per Metre", "Each"
  compositeRate: number;
  labourRate?: number;
  sourceDocument: string;
  pageReference: string;
  effectiveDate: string;
  verificationStatus: RateSource; // 'Verified Official MRS Rate', 'Imported — Not Verified', 'Rejected', 'Superseded'
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  financialAnomaly?: FinancialAnomalyRecord | null;
  verificationEvidence?: string;
}

export interface MeasurementEntry {
  id: string;
  itemRef: string;
  location: string;
  description: string;
  count: number;
  lengthM: number;
  widthM: number;
  heightDepthM: number;
  multiplier: number;
  isDeduction: boolean;
  quantity: number;
  unit: string;
  remarks?: string;
}

export interface MeasurementSheetRecord extends BaseEntity {
  projectId: string;
  boqItemId: string;
  sheetNo: string;
  title: string;
  unit: string;
  entries: MeasurementEntry[];
  grossQuantity: number;
  deductionQuantity: number;
  netQuantity: number;
  status: 'Draft' | 'Verified' | 'Incorporated';
  lastSyncedToBoqAt?: string;
  notes?: string;
}

export type TaskStatus = 'Pending' | 'In Progress' | 'Review' | 'Completed' | 'Delayed';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Critical';

export interface TaskRecord extends BaseEntity {
  projectId: string;
  activityCode?: string;
  title: string;
  discipline: string;
  dueDate: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: string;
  progress: number;
  startOffsetDays?: number;
  durationDays?: number;
  plannedStartDate?: string;
  plannedDurationDays?: number;
  plannedFinishDate?: string;
  actualStartDate?: string;
  actualDurationDays?: number;
  actualFinishDate?: string;
  predecessorIds?: string[];
  plannedValue?: number;
  actualCost?: number;
}

export type DocumentType =
  | 'DPR'
  | 'MPR'
  | 'RFI'
  | 'NCR'
  | 'BOQ'
  | 'Calculation'
  | 'Method Statement'
  | 'Drawing';

export type DocumentStatus = 'Draft' | 'In Review' | 'Issued' | 'Approved';

export interface DocumentRecord extends BaseEntity {
  projectId: string;
  docNo: string;
  type: DocumentType;
  title: string;
  revision: string;
  status: DocumentStatus;
  author: string;
  storagePath?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  downloadUrl?: string;
}

export interface CalculationRecord extends BaseEntity {
  projectId: string;
  module: 'Civil' | 'Structural' | 'Surveying' | 'Roads' | 'Geotech' | 'Water';
  title: string;
  code: string;
  inputs: Record<string, number | string>;
  results: Record<string, number | string>;
  status: 'Verified' | 'Draft' | 'Warning';
}

export interface SurveyPointRecord extends BaseEntity {
  projectId: string;
  pointNo: string;
  easting: number;
  northing: number;
  elevation: number;
  code: string;
  description: string;
  datum: string;
}

export type GisLayerSourceType = 'file' | 'pasted' | 'generated' | 'measurement';

export interface GisLayerRecord extends BaseEntity {
  projectId: string;
  name: string;
  sourceType: GisLayerSourceType;
  visible: boolean;
  color: string;
  featureCount: number;
  polygonCount: number;
  lineCount: number;
  pointCount: number;
  totalPerimeterM: number;
  totalAreaM2: number;
  bounds: { south: number; west: number; north: number; east: number } | null;
  center: { lat: number; lng: number } | null;
  features: Array<{
    type: 'Feature';
    id?: string | number;
    properties: Record<string, string | number | boolean | null>;
    geometry:
      | { type: 'Point'; coordinates: [number, number] }
      | { type: 'MultiPoint'; coordinates: Array<[number, number]> }
      | { type: 'LineString'; coordinates: Array<[number, number]> }
      | { type: 'MultiLineString'; coordinates: Array<Array<[number, number]>> }
      | { type: 'Polygon'; coordinates: Array<Array<[number, number]>> }
      | { type: 'MultiPolygon'; coordinates: Array<Array<Array<[number, number]>>> };
  }>;
  truncated?: boolean;
  warnings: string[];
  storagePath?: string;
  downloadUrl?: string;
  fileSize?: number;
}

export interface StudioSceneRecord extends BaseEntity {
  projectId: string;
  title: string;
  preset: 'frame' | 'bridge' | 'topo' | 'truss';
  cameraPreset: 'iso' | 'plan' | 'front' | 'side' | 'low';
  lightingId: 'studio' | 'daylight' | 'golden' | 'blueprint';
  sunAzimuthDeg: number;
  explodeFactor: number;
  sectionY: number;
  wireframe: boolean;
  showGrid: boolean;
  turntable: boolean;
  isolatedPartId?: string;
  measurePoints: Array<{ x: number; y: number; z: number }>;
  measurement?: {
    slopeDistanceM: number;
    horizontalDistanceM: number;
    deltaYM: number;
    gradePercent: number;
    inclinationDeg: number;
  };
  assemblyStats: {
    partCount: number;
    concreteVolumeM3: number;
    steelMassTonnes: number;
    totalEstimatedMassTonnes: number;
  };
  snapshotDocId?: string;
  snapshotUrl?: string;
  notes?: string;
}

export type QaqcRecordType = 'IR' | 'MIR' | 'RFI' | 'NCR' | 'CUBE_TEST' | 'HSE_AUDIT';
export type QaqcStatus = 'Open' | 'Passed' | 'Failed' | 'Closed';

export interface QaqcRecord extends BaseEntity {
  projectId: string;
  recordNo: string;
  recordType: QaqcRecordType;
  title: string;
  location: string;
  inspector: string;
  measuredValue?: number;
  targetValue?: number;
  unit?: string;
  status: QaqcStatus;
  notes: string;
}

export type CadEntityKind = 'ARCH_PLAN' | 'DXF_EXCHANGE' | 'LANDXML_TIN' | 'BIM_CLASH';
export type CadStatus = 'Draft' | 'Coordinated' | 'Clash Flagged' | 'Issued';

export interface CadRecord extends BaseEntity {
  projectId: string;
  modelNo: string;
  kind: CadEntityKind;
  title: string;
  discipline: string;
  layerCount: number;
  entityCount: number;
  metrics: Record<string, number | string>;
  status: CadStatus;
  notes: string;
}

export type ContractRecordKind = 'CONTRACT' | 'VO' | 'PO' | 'SUPPLIER' | 'CLAIM';
export type ContractRecordStatus = 'Draft' | 'Active' | 'Pending Approval' | 'Approved' | 'Closed';

export interface ContractRecord extends BaseEntity {
  projectId: string;
  refNo: string;
  kind: ContractRecordKind;
  title: string;
  counterparty: string;
  amount: number;
  status: ContractRecordStatus;
  dueDate: string;
  notes: string;
}

export type BusinessEntryKind =
  | 'INVOICE'
  | 'EXPENSE'
  | 'CLIENT'
  | 'GBP_POST'
  | 'GBP_REPLY'
  | 'GBP_PROFILE';
export type BusinessEntryStatus =
  | 'Draft'
  | 'Issued'
  | 'Paid'
  | 'Pending Approval'
  | 'Ready'
  | 'Rejected';

export interface BusinessEntryRecord extends BaseEntity {
  projectId?: string;
  refNo: string;
  kind: BusinessEntryKind;
  title: string;
  counterparty: string;
  amount: number;
  status: BusinessEntryStatus;
  notes: string;
}

export type KnowledgeCategory =
  | 'Structural Codes'
  | 'Concrete & Materials'
  | 'Geotech & Roads'
  | 'Hydraulics'
  | 'QS & Contracts'
  | 'Field Notes';

export interface KnowledgeNoteRecord extends BaseEntity {
  codeRef: string;
  category: KnowledgeCategory;
  title: string;
  sourceCitation: string;
  content: string;
  tags: string[];
}

export type AutomationTrigger =
  | 'CUBE_TEST_FAILED'
  | 'BOQ_OVER_BUDGET'
  | 'TASK_DELAYED'
  | 'PENDING_VARIATION_ORDER'
  | 'MANUAL';

export interface AutomationWorkflowRecord extends BaseEntity {
  name: string;
  trigger: AutomationTrigger;
  conditionSummary: string;
  actionType: string;
  requiresApproval: boolean;
  enabled: boolean;
  runCount: number;
  lastRunAt: string;
  lastOutcome: string;
}

export interface PluginManifestRecord extends BaseEntity {
  pluginKey: string;
  name: string;
  versionLabel: string;
  category: string;
  description: string;
  permissions: string[];
  enabled: boolean;
  author: string;
}

export interface AgentRecord extends BaseEntity {
  key: string;
  name: string;
  role: string;
  assignedModel: string;
  status: 'Idle' | 'Running' | 'Awaiting Approval' | 'Offline';
  lastTask: string;
  lastRunAt: string;
  tools: string[];
}

export type AuditLogSyncState =
  | 'pending'
  | 'synced'
  | 'conflict_remote_mismatch'
  | 'failed_permission'
  | 'failed_permission_denied'
  | 'failed_permission_denied_unverified'
  | 'failed_validation'
  | 'failed_permanent_invalid_payload'
  | 'local_only_unowned';

export interface AuditLogRecord {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  role: UserRole;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'NAVIGATION' | 'AUTH' | 'BACKUP' | 'SYNC' | 'SYSTEM';
  entityType: string;
  entityId: string;
  summary: string;
  syncState?: AuditLogSyncState;
  retryCount?: number;
  nextRetryAt?: string | null;
  lastSyncError?: string | null;
}

export type SyncQueueStatus =
  | 'pending'
  | 'synced'
  | 'cancelled_locally'
  | 'superseded'
  | 'conflict'
  | 'requires_manual_review';

export type SyncQueueResolution =
  | 'cloud_committed'
  | 'cloud_already_matching'
  | 'cancelled_local_create_delete'
  | 'superseded_by_operation'
  | 'remote_content_mismatch'
  | 'remote_version_ahead'
  | 'restored_from_backup_unreviewed'
  | 'forensic_digest_mismatch';

export interface CoalescedHistoryEntry {
  readonly operationId: string;
  readonly operation: 'CREATE' | 'UPDATE' | 'DELETE';
  readonly recordedAt: string;
  readonly baseVersion?: number;
  readonly targetVersion?: number;
  readonly payloadDigest: string;
  readonly byteLength: number;
  readonly storageMode: 'inline' | 'opfs_cas' | 'digest_and_metadata_only';
  readonly payloadSnapshot?: unknown;
  readonly casDigest?: string;
  readonly retentionNote?: string;
}

export interface SyncQueueItem {
  id: string;
  operationId?: string;
  entityType: string;
  entityId: string;
  operation: 'CREATE' | 'UPDATE' | 'DELETE';
  payload: unknown;
  createdAt: string;
  status: SyncQueueStatus;
  errorMessage?: string;
  baseVersion?: number;
  targetVersion?: number;
  payloadDigest?: string;
  resolution?: SyncQueueResolution;
  requiresReviewBeforeReplay?: boolean;
  supersededByOperationId?: string;
  coalescedHistory?: readonly CoalescedHistoryEntry[];
}

export interface SchemaMigrationRecord {
  version: number;
  name: string;
  appliedAt: string;
}

export interface AppSettingsRecord {
  id: 'app-settings';
  theme: ThemeMode;
  unitSystem: UnitSystem;
  defaultDesignCode: DesignCode;
  currency: string;
  activeUserId: string;
  activeProjectId: string | null;
  language: string;
  autoSyncOnReconnect: boolean;
  updatedAt: string;
}

export interface ModuleDefinition {
  id: ModuleId;
  code: string;
  name: string;
  shortName: string;
  category: ModuleCategory;
  targetPhase: number;
  description: string;
  designStatus: ModuleLifecycleStatus;
  frontendStatus: ModuleLifecycleStatus;
  backendStatus: ModuleLifecycleStatus;
  databaseStatus: ModuleLifecycleStatus;
  calculationStatus: ModuleLifecycleStatus;
  integrationStatus: ModuleLifecycleStatus;
  testingStatus: ModuleLifecycleStatus;
  remainingTasks: string[];
}
