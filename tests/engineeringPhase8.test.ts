import test from 'node:test';
import assert from 'node:assert/strict';
import { seedInitialWorkspace } from '../src/db/seed';
import {
  ALL_STORES,
  CURRENT_SCHEMA_VERSION,
  InMemoryStorageAdapter,
} from '../src/db/storageAdapter';
import {
  evaluateAutomationWorkflow,
  searchKnowledgeBase,
  summarizeBusinessAndCashflow,
  summarizeContractsAndProcurement,
} from '../src/engineering/ecosystem';
import {
  validateBusinessEntryInput,
  validateContractInput,
  validateKnowledgeNoteInput,
} from '../src/services/domainValidators';
import { MODULES_REGISTRY } from '../src/modules/registry';
import {
  ENGINEERING_UNIT_CATEGORIES,
  UNIT_CONVERSION_PRESETS,
  convertEngineeringUnit,
  formatUnitValue,
  getUnitsForCategory,
} from '../src/engineering/unitConverter';
import {
  appendDictatedTranscript,
  extractSpeechResults,
  getSpeechRecognitionConstructor,
  mapSpeechErrorMessage,
} from '../src/services/speechDictation';
import {
  formatOfflineStatusDisplay,
  resolveLastIndexedDbSyncAt,
} from '../src/services/syncStatus';
import {
  generateDocumentRegisterPdf,
  generateProjectSummaryPdf,
  generateSingleDocumentSummaryPdf,
  toPdfSafeText,
} from '../src/services/pdfReportExporter';
import { WorkspaceService } from '../src/services/workspaceService';
import type {
  AutomationWorkflowRecord,
  BusinessEntryRecord,
  ContractRecord,
  KnowledgeNoteRecord,
  ProjectRecord,
  UserProfile,
} from '../src/types/domain';

test('Phase 08 schema version, store catalog, registry completeness, and upgrade backfill', async () => {
  assert.ok(CURRENT_SCHEMA_VERSION >= 3);
  assert.ok(ALL_STORES.includes('contract_records'));
  assert.ok(ALL_STORES.includes('business_entries'));
  assert.ok(ALL_STORES.includes('knowledge_notes'));
  assert.ok(ALL_STORES.includes('automation_workflows'));
  assert.ok(ALL_STORES.includes('plugins'));

  assert.equal(MODULES_REGISTRY.length, 25);
  for (const mod of MODULES_REGISTRY) {
    assert.equal(
      mod.frontendStatus,
      'Implemented',
      `Module ${mod.code} (${mod.id}) frontendStatus should be Implemented`
    );
  }

  // Simulate upgrading a v2 database that already has a project but no Phase 08 stores populated
  const db = new InMemoryStorageAdapter();
  await db.init();
  const existingProj: ProjectRecord = {
    id: 'proj-existing-v2',
    code: 'EX-01',
    name: 'Legacy v2 Project',
    clientName: 'Client A',
    consultantName: 'Consultant B',
    contractorName: 'Contractor C',
    location: 'Islamabad',
    contractAmount: 1000000,
    budget: 900000,
    currency: 'PKR',
    startDate: '2026-01-01',
    completionDate: '2026-12-31',
    status: 'Active',
    progress: 25,
    designCode: 'ACI 318',
    unitSystem: 'SI',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    version: 1,
    syncState: 'synced',
  };
  await db.put('projects', existingProj);

  const fullSeeded = await seedInitialWorkspace(db, false);
  assert.equal(fullSeeded, false);

  const contracts = await db.getAll('contract_records');
  const biz = await db.getAll('business_entries');
  const notes = await db.getAll('knowledge_notes');
  const workflows = await db.getAll('automation_workflows');
  const plugins = await db.getAll('plugins');
  const agents = await db.getAll('agents');

  assert.ok(contracts.length >= 4);
  assert.ok(biz.length >= 4);
  assert.ok(notes.length >= 4);
  assert.ok(workflows.length >= 3);
  assert.ok(plugins.length >= 3);
  assert.ok(agents.length >= 3);
});

test('Deterministic contracts, business P&L, knowledge citation search, and automation evaluation', () => {
  const now = '2026-11-16T00:00:00.000Z';
  const contracts: ContractRecord[] = [
    {
      id: 'c1',
      projectId: 'p1',
      refNo: 'CTR-01',
      kind: 'CONTRACT',
      title: 'Main Civil Works',
      counterparty: 'Firm A',
      amount: 100_000_000,
      status: 'Active',
      dueDate: '2027-01-01',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'c2',
      projectId: 'p1',
      refNo: 'VO-01',
      kind: 'VO',
      title: 'Approved Pile Extension',
      counterparty: 'Firm A',
      amount: 5_500_000,
      status: 'Approved',
      dueDate: '2026-12-01',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'c3',
      projectId: 'p1',
      refNo: 'VO-02',
      kind: 'VO',
      title: 'Pending Culvert Wingwall',
      counterparty: 'Firm A',
      amount: 2_000_000,
      status: 'Pending Approval',
      dueDate: '2026-12-15',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'c4',
      projectId: 'p1',
      refNo: 'PO-01',
      kind: 'PO',
      title: 'Rebar Supply',
      counterparty: 'Steel Mill',
      amount: 12_000_000,
      status: 'Approved',
      dueDate: '2026-11-25',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
  ];
  const ctrSummary = summarizeContractsAndProcurement(contracts);
  assert.equal(ctrSummary.baseContractValue, 100_000_000);
  assert.equal(ctrSummary.approvedVariationTotal, 5_500_000);
  assert.equal(ctrSummary.pendingVariationTotal, 2_000_000);
  assert.equal(ctrSummary.adjustedContractValue, 105_500_000);
  assert.equal(ctrSummary.committedPoTotal, 12_000_000);
  assert.equal(ctrSummary.pendingApprovalCount, 1);

  const bizEntries: BusinessEntryRecord[] = [
    {
      id: 'b1',
      refNo: 'INV-1',
      kind: 'INVOICE',
      title: 'IPC 1',
      counterparty: 'Authority',
      amount: 4_000_000,
      status: 'Paid',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'b2',
      refNo: 'INV-2',
      kind: 'INVOICE',
      title: 'IPC 2',
      counterparty: 'Authority',
      amount: 1_000_000,
      status: 'Issued',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'b3',
      refNo: 'EXP-1',
      kind: 'EXPENSE',
      title: 'Site Lab',
      counterparty: 'Lab',
      amount: 1_250_000,
      status: 'Paid',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'b4',
      refNo: 'GBP-1',
      kind: 'GBP_POST',
      title: 'Project Update',
      counterparty: 'Google Business',
      amount: 0,
      status: 'Pending Approval',
      notes: '',
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
  ];
  const bizSummary = summarizeBusinessAndCashflow(bizEntries);
  assert.equal(bizSummary.totalInvoiced, 5_000_000);
  assert.equal(bizSummary.collectedRevenue, 4_000_000);
  assert.equal(bizSummary.outstandingReceivables, 1_000_000);
  assert.equal(bizSummary.totalExpenses, 1_250_000);
  assert.equal(bizSummary.netOperatingProfit, 3_750_000);
  assert.equal(bizSummary.operatingMarginPct, 75);
  assert.equal(bizSummary.gbpPendingApprovalCount, 1);

  const notes: KnowledgeNoteRecord[] = [
    {
      id: 'k1',
      codeRef: 'ACI 318-19 §26.12.3',
      category: 'Concrete & Materials',
      title: 'Concrete Strength Acceptance Criteria',
      sourceCitation: 'ACI 318-19 Building Code, Chapter 26, p. 512',
      content: 'Three consecutive tests average >= fc and no individual test below fc - 3.5 MPa.',
      tags: ['concrete', 'cube', 'fc'],
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
    {
      id: 'k2',
      codeRef: 'AASHTO GDHS-7',
      category: 'Geotech & Roads',
      title: 'Horizontal Curve Sight Distance',
      sourceCitation: 'AASHTO Green Book, Chapter 3, p. 3-32',
      content: 'Stopping sight distance envelope around bridge piers.',
      tags: ['highway', 'curve'],
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'synced',
    },
  ];
  const matches = searchKnowledgeBase(notes, '26.12.3 concrete');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].note.id, 'k1');
  assert.ok(matches[0].matchedFields.includes('codeRef'));

  const wfVo: AutomationWorkflowRecord = {
    id: 'w1',
    name: 'Pending VO Gate',
    trigger: 'PENDING_VARIATION_ORDER',
    conditionSummary: 'VO unapproved',
    actionType: 'Flag Principal Engineer',
    requiresApproval: true,
    enabled: true,
    runCount: 0,
    lastRunAt: now,
    lastOutcome: '',
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'synced',
  };
  const voEval = evaluateAutomationWorkflow(wfVo, {
    projects: [],
    boqItems: [],
    tasks: [],
    qaqcRecords: [],
    contractRecords: contracts,
  });
  assert.equal(voEval.triggered, true);
  assert.equal(voEval.matchedCount, 1);
  assert.deepEqual(voEval.matchedIds, ['VO-02']);

  const wfCube: AutomationWorkflowRecord = { ...wfVo, id: 'w2', trigger: 'CUBE_TEST_FAILED' };
  const cubeEval = evaluateAutomationWorkflow(wfCube, {
    projects: [],
    boqItems: [],
    tasks: [],
    qaqcRecords: [
      {
        id: 'q1',
        projectId: 'p1',
        recordNo: 'CUBE-99',
        recordType: 'CUBE_TEST',
        title: 'Low Break',
        location: 'Pier 1',
        inspector: 'Lab',
        measuredValue: 22.1,
        targetValue: 28,
        unit: 'MPa',
        status: 'Failed',
        notes: '',
        createdAt: now,
        updatedAt: now,
        version: 1,
        syncState: 'synced',
      },
    ],
    contractRecords: contracts,
  });
  assert.equal(cubeEval.triggered, true);
  assert.deepEqual(cubeEval.matchedIds, ['CUBE-99']);
});

test('Phase 08 domain validators validate Contract, BusinessEntry, and KnowledgeNote inputs', () => {
  assert.deepEqual(
    validateContractInput({
      projectId: 'proj-khyber-01',
      refNo: 'VO-09',
      title: 'Abutment Slope Protection',
      amount: 3_200_000,
    }),
    []
  );
  assert.deepEqual(
    validateBusinessEntryInput({
      refNo: 'EXP-99',
      title: 'Total Station Calibration',
      amount: 45_000,
    }),
    []
  );
  assert.deepEqual(
    validateKnowledgeNoteInput({
      codeRef: 'BS EN 206',
      title: 'Exposure Class XC3',
      sourceCitation: 'BS EN 206 Table F.1',
      content: 'Minimum cement 280 kg/m3, max w/c 0.55.',
    }),
    []
  );
});

test('WorkspaceService Phase 08 CRUD, automation execution, plugin toggle, agent approval & RBAC', async () => {
  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db);
  await service.initialize();

  const snapshot = await service.getSnapshot();
  const principal = snapshot.users.find((u) => u.role === 'principal_engineer')!;
  const viewer: UserProfile = {
    ...principal,
    id: 'user-viewer-test',
    name: 'Read-Only Observer',
    role: 'viewer',
  };

  // RBAC denial check for viewer
  await assert.rejects(
    () =>
      service.createContractRecord(viewer, {
        projectId: snapshot.projects[0].id,
        refNo: 'VO-999',
        kind: 'VO',
        title: 'Unauthorized VO',
        counterparty: 'None',
        amount: 1000,
        status: 'Draft',
      }),
    /Permission denied/
  );

  // Principal creates and approves a Variation Order
  const createdCtr = await service.createContractRecord(principal, {
    projectId: snapshot.projects[0].id,
    refNo: 'VO-010',
    kind: 'VO',
    title: 'Additional Approach Slab Dowel Bars',
    counterparty: 'Frontier Heavy Civil Works Ltd.',
    amount: 950_000,
    status: 'Pending Approval',
  });
  assert.equal(createdCtr.refNo, 'VO-010');

  const approvedCtr = await service.updateContractRecord(principal, createdCtr.id, {
    status: 'Approved',
  });
  assert.equal(approvedCtr.status, 'Approved');

  // Business entry CRUD
  const biz = await service.createBusinessEntry(principal, {
    projectId: snapshot.projects[0].id,
    refNo: 'INV-TEST-01',
    kind: 'INVOICE',
    title: 'Structural Peer Review Milestone',
    counterparty: 'Authority',
    amount: 750_000,
    status: 'Issued',
  });
  assert.equal(biz.status, 'Issued');
  const paidBiz = await service.updateBusinessEntry(principal, biz.id, { status: 'Paid' });
  assert.equal(paidBiz.status, 'Paid');

  // Knowledge note creation
  const note = await service.createKnowledgeNote(principal, {
    codeRef: 'PBC-SP-2021',
    category: 'Structural Codes',
    title: 'Seismic Zone 2B Ductile Detailing',
    sourceCitation: 'Pakistan Building Code Seismic Provisions 2021',
    content: 'Special moment frame transverse confinement spacing requirements.',
    tags: ['seismic', 'pbc'],
  });
  assert.equal(note.codeRef, 'PBC-SP-2021');

  // Automation workflow creation + execution
  const wf = await service.saveAutomationWorkflow(principal, {
    name: 'Test Manual Audit',
    trigger: 'MANUAL',
    conditionSummary: 'Manual sweep',
    actionType: 'Audit Portfolio',
    requiresApproval: false,
  });
  const runRes = await service.runAutomationWorkflow(principal, wf.id);
  assert.equal(runRes.triggered, true);
  assert.equal(runRes.workflow.runCount, 1);

  // Plugin toggle & registration
  const firstPlugin = snapshot.plugins[0];
  const toggled = await service.togglePlugin(principal, firstPlugin.id);
  assert.equal(toggled.enabled, !firstPlugin.enabled);

  const customPlugin = await service.registerPlugin(principal, {
    pluginKey: 'cep.custom.bridge',
    name: 'Bridge Bearing Helper',
    versionLabel: '1.2.0',
    category: 'Structural',
    description: 'Elastomeric bearing pad sizing checks',
    permissions: ['calc:read'],
  });
  assert.equal(customPlugin.pluginKey, 'cep.custom.bridge');

  // Agent state checkpoint lifecycle
  const firstAgent = snapshot.agents[0];
  const staged = await service.updateAgentState(principal, firstAgent.id, {
    status: 'Awaiting Approval',
    lastTask: 'Staged BOQ audit for check',
  });
  assert.equal(staged.status, 'Awaiting Approval');
  const cleared = await service.updateAgentState(principal, firstAgent.id, {
    status: 'Idle',
    lastTask: 'Approved by Principal',
  });
  assert.equal(cleared.status, 'Idle');
});

test('Offline Status helper resolves latest IndexedDB/cloud sync timestamp and formats online/offline state', () => {
  const auditOnly = resolveLastIndexedDbSyncAt(null, null, [
    {
      id: 'a1',
      timestamp: '2026-11-16T08:00:00.000Z',
      userId: 'u1',
      userName: 'Engr',
      role: 'principal_engineer',
      action: 'SYSTEM',
      entityType: 'database',
      entityId: 'idb',
      summary: 'Init',
    },
    {
      id: 'a2',
      timestamp: '2026-11-16T09:15:30.000Z',
      userId: 'u1',
      userName: 'Engr',
      role: 'principal_engineer',
      action: 'SYNC',
      entityType: 'sync_queue',
      entityId: 'batch',
      summary: 'Synced 2 items',
    },
  ]);
  assert.equal(auditOnly, '2026-11-16T09:15:30.000Z');

  const newerCloud = resolveLastIndexedDbSyncAt(
    '2026-11-16T09:30:00.000Z',
    '2026-11-16T09:20:00.000Z',
    []
  );
  assert.equal(newerCloud, '2026-11-16T09:30:00.000Z');

  const unsynced = formatOfflineStatusDisplay({
    isOnline: false,
    pendingSyncCount: 3,
    lastSyncedAt: null,
  });
  assert.equal(unsynced.connectivityLabel, 'Offline');
  assert.equal(unsynced.tone, 'warn');
  assert.equal(unsynced.lastSyncedShort, 'Not synced');

  const syncedOnline = formatOfflineStatusDisplay({
    isOnline: true,
    pendingSyncCount: 0,
    lastSyncedAt: '2026-11-16T09:30:00.000Z',
  });
  assert.equal(syncedOnline.connectivityLabel, 'Online');
  assert.equal(syncedOnline.tone, 'ok');
  assert.notEqual(syncedOnline.lastSyncedShort, 'Not synced');
});

test('Engineering unit converter handles kN->lbs, m->ft, m3->yd3, MPa->psi, round-trips, and validation', () => {
  assert.equal(ENGINEERING_UNIT_CATEGORIES.length, 6);
  assert.ok(UNIT_CONVERSION_PRESETS.some((p) => p.id === 'kn-lbs'));
  assert.ok(getUnitsForCategory('force').some((u) => u.id === 'kN'));

  const knToLbs = convertEngineeringUnit({ value: 10, fromUnit: 'kN', toUnit: 'lbs' });
  assert.ok(Math.abs(knToLbs.value - 2248.089431) < 1e-4);
  assert.equal(knToLbs.formattedValue, '2,248.09');

  const mToFt = convertEngineeringUnit({ value: 10, fromUnit: 'm', toUnit: 'ft' });
  assert.ok(Math.abs(mToFt.value - 32.80839895) < 1e-5);
  assert.equal(mToFt.formattedValue, '32.8084');

  const m3ToYd3 = convertEngineeringUnit({ value: 10, fromUnit: 'm3', toUnit: 'yd3' });
  assert.ok(Math.abs(m3ToYd3.value - 13.07950619) < 1e-5);
  assert.equal(m3ToYd3.formattedValue, '13.0795');

  const mpaToPsi = convertEngineeringUnit({ value: 28, fromUnit: 'MPa', toUnit: 'psi' });
  assert.ok(Math.abs(mpaToPsi.value - 4061.056656) < 1e-3);

  // Round-trip symmetry
  const backToM3 = convertEngineeringUnit({
    value: m3ToYd3.value,
    fromUnit: 'yd3',
    toUnit: 'm3',
  });
  assert.ok(Math.abs(backToM3.value - 10) < 1e-9);

  // Zero and non-finite formatting
  assert.equal(formatUnitValue(0), '0');
  assert.equal(formatUnitValue(Number.NaN), '—');

  // Validation guards
  assert.throws(
    () => convertEngineeringUnit({ value: Number.NaN, fromUnit: 'kN', toUnit: 'lbs' }),
    /finite number/
  );
  assert.throws(
    () => convertEngineeringUnit({ value: 5, fromUnit: 'kN', toUnit: 'ft' }),
    /Incompatible unit categories/
  );
  assert.throws(
    () => convertEngineeringUnit({ value: 5, fromUnit: 'unknown', toUnit: 'ft' }),
    /Unknown engineering unit/
  );
});

test('Speech dictation helpers concatenate transcripts, parse interim/final results, and map errors', () => {
  assert.equal(appendDictatedTranscript('', 'pier p4 rebar checked'), 'Pier p4 rebar checked');
  assert.equal(
    appendDictatedTranscript('Pier P4 rebar checked.', 'slump test 95mm passed'),
    'Pier P4 rebar checked. Slump test 95mm passed'
  );
  assert.equal(appendDictatedTranscript('Existing note ', '  next   line  '), 'Existing note Next line');
  assert.equal(appendDictatedTranscript('Keep text', '   '), 'Keep text');

  const extracted = extractSpeechResults({
    resultIndex: 0,
    results: {
      length: 2,
      0: { isFinal: true, length: 1, 0: { transcript: 'concrete pour started' } },
      1: { isFinal: false, length: 1, 0: { transcript: 'at north abutment' } },
    },
  });
  assert.equal(extracted.finalTranscript, 'concrete pour started');
  assert.equal(extracted.interimTranscript, 'at north abutment');

  assert.equal(getSpeechRecognitionConstructor({}), null);
  class FakeSpeech {}
  assert.equal(
    getSpeechRecognitionConstructor({ webkitSpeechRecognition: FakeSpeech }),
    FakeSpeech as unknown
  );

  assert.match(mapSpeechErrorMessage('not-allowed'), /permission/i);
  assert.match(mapSpeechErrorMessage('no-speech'), /No speech detected/i);
});

test('PDF Report Exporter generates valid %PDF binaries for Register, Project Summary, and Single Document', async () => {
  assert.equal(toPdfSafeText('KPR — Pier P4 ≥ 10 m³ → ok'), 'KPR - Pier P4 >= 10 m^3 -> ok');
  assert.equal(toPdfSafeText(''), '-');

  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db);
  await service.initialize();
  const snapshot = await service.getSnapshot();
  const firstProj = snapshot.projects[0];
  const firstDoc = snapshot.documents[0];
  const actor = { name: 'Engr. Tariq Mahmood, PE', roleLabel: 'Principal Civil Engineer' };

  const regPdf = generateDocumentRegisterPdf({
    documents: snapshot.documents,
    projects: snapshot.projects,
    projectFilterLabel: 'All Projects',
    typeFilter: 'ALL',
    searchQuery: '',
    actor,
    exportedAtIso: '2026-11-16T10:00:00.000Z',
  });
  assert.equal(regPdf.filename, 'CEP-DOC-REG-2026-11-16.pdf');
  assert.ok(regPdf.pageCount >= 1);
  assert.ok(regPdf.bytes.byteLength > 1000);
  assert.equal(new TextDecoder().decode(regPdf.bytes.slice(0, 5)), '%PDF-');

  const projPdf = generateProjectSummaryPdf({
    snapshot,
    projectId: firstProj.id,
    actor,
    exportedAtIso: '2026-11-16T10:00:00.000Z',
  });
  assert.equal(projPdf.filename, `CEP-PRJ-${firstProj.code}-2026-11-16.pdf`);
  assert.ok(projPdf.pageCount >= 1);
  assert.ok(projPdf.bytes.byteLength > 1500);
  assert.equal(new TextDecoder().decode(projPdf.bytes.slice(0, 5)), '%PDF-');

  const portfolioPdf = generateProjectSummaryPdf({
    snapshot,
    projectId: null,
    actor,
    exportedAtIso: '2026-11-16T10:00:00.000Z',
  });
  assert.equal(portfolioPdf.filename, 'CEP-PORTFOLIO-2026-11-16.pdf');
  assert.equal(new TextDecoder().decode(portfolioPdf.bytes.slice(0, 5)), '%PDF-');

  const singleDocPdf = generateSingleDocumentSummaryPdf({
    document: firstDoc,
    project: snapshot.projects.find((p) => p.id === firstDoc.projectId) ?? null,
    actor,
    exportedAtIso: '2026-11-16T10:00:00.000Z',
  });
  assert.ok(singleDocPdf.filename.endsWith('-Summary.pdf'));
  assert.equal(singleDocPdf.pageCount, 1);
  assert.equal(new TextDecoder().decode(singleDocPdf.bytes.slice(0, 5)), '%PDF-');
});
