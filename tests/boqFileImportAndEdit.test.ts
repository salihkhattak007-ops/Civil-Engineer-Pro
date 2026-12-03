import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSampleBoqCsvTemplate,
  normalizeBoqUnit,
  parseBoqCsvText,
  parseBoqNumber,
  parseBoqPdfLines,
  parseBoqTabularRows,
} from '../src/engineering/boqFileImport';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import { seedInitialWorkspace } from '../src/db/seed';
import { WorkspaceService } from '../src/services/workspaceService';

test('parseBoqNumber and normalizeBoqUnit handle currency prefixes, commas, dates, and civil units', () => {
  assert.equal(parseBoqNumber('PKR 24,500.50'), 24500.5);
  assert.equal(parseBoqNumber('Rs. 1,200/-'), 1200);
  assert.equal(parseBoqNumber('2026-04-15'), null);
  assert.equal(parseBoqNumber('—'), null);
  assert.equal(normalizeBoqUnit('cum'), 'm³');
  assert.equal(normalizeBoqUnit('Sq.M'), 'm²');
  assert.equal(normalizeBoqUnit('cft'), 'CFT');
  assert.equal(normalizeBoqUnit('l.s.'), 'L.S.');
});

test('parseBoqCsvText parses sample CSV template with MRS and NSI detection', () => {
  const res = parseBoqCsvText(buildSampleBoqCsvTemplate(), 'civil-boq-template.csv');
  assert.equal(res.format, 'csv');
  assert.equal(res.warnings.length, 0);
  assert.equal(res.items.length, 5);

  assert.equal(res.items[0].itemNo, '1.01');
  assert.equal(res.items[0].mrsCode, '01-010');
  assert.equal(res.items[0].isNSI, false);
  assert.equal(res.items[0].unit, 'm³');
  assert.equal(res.items[0].quantity, 420);
  assert.equal(res.items[0].rate, 680);

  assert.equal(res.items[3].itemNo, '3.01');
  assert.equal(res.items[3].isNSI, true);
  assert.equal(res.items[3].mrsCode, 'NSI-STL-01');
  assert.equal(res.items[3].unit, 'MT');
  assert.equal(res.items[3].quantity, 24.5);
});

test('parseBoqTabularRows handles Excel chapter headers, derived rates, and skips subtotals', () => {
  const rows: (string | number | null)[][] = [
    ['PROJECT BILL OF QUANTITIES — BRIDGE SUBSTRUCTURE', null, null, null, null, null],
    ['Item No', 'Description of Work', 'Unit', 'Qty', 'Unit Rate', 'Amount'],
    ['Bill No. 1 — Earthwork & Excavation', '', '', '', '', ''],
    ['1.01', 'Excavation in hard soil for pier foundation', 'cum', '350', 'PKR 820', '287,000'],
    ['1.02', 'Compacted granular backfill behind abutments', 'm3', 200, '', 240000],
    ['', 'Sub-Total Bill No. 1', '', '', '', '527,000'],
    ['Chapter 6: Concrete Works', '', '', '', '', ''],
    ['2.01', 'RCC M30 concrete in pier shafts', 'm³', 120, 28500, 3420000],
    ['', 'Grand Total Carried Forward', '', '', '', '3,947,000'],
  ];

  const res = parseBoqTabularRows(rows, 'bridge-boq.xlsx', 'excel', 'BOQ');
  assert.equal(res.items.length, 3);
  assert.equal(res.sheetName, 'BOQ');
  assert.equal(res.items[0].chapter, 'Bill No. 1 — Earthwork & Excavation');
  assert.equal(res.items[0].unit, 'm³');
  assert.equal(res.items[0].rate, 820);
  // Derived rate from amount / qty when rate is blank
  assert.equal(res.items[1].rate, 1200);
  assert.equal(res.items[1].amount, 240000);
  assert.equal(res.items[2].chapter, 'Chapter 6: Concrete Works');
  assert.equal(res.items[2].category, 'Concrete Works');
});

test('parseBoqPdfLines extracts columnar and wrapped multi-line PDF BOQ rows while skipping totals', () => {
  const pdfLines = [
    'BILL OF QUANTITIES — ROAD REHABILITATION',
    'Item No  Description  Unit  Qty  Rate  Amount',
    'Section A — Earthwork',
    '1.01  Clearing and grubbing of roadway corridor  sqm  2,500  145.00  362,500.00',
    '1.02  Subgrade preparation and compaction to 95% AASHTO',
    'including watering and rolling  m2  1,800  210.00  378,000.00',
    'Sub-Total Section A  740,500.00',
    'Section B — Pavement',
    '2.01  Asphaltic concrete wearing course 50mm thick  m³  310  32,500  10,075,000',
    'Page 1 of 1',
    'Grand Total  10,815,500.00',
  ];

  const res = parseBoqPdfLines(pdfLines, 'road-boq.pdf');
  assert.equal(res.format, 'pdf');
  assert.equal(res.items.length, 3);
  assert.equal(res.items[0].itemNo, '1.01');
  assert.equal(res.items[0].unit, 'm²');
  assert.equal(res.items[0].quantity, 2500);
  assert.equal(res.items[0].rate, 145);

  assert.equal(res.items[1].itemNo, '1.02');
  assert.ok(res.items[1].description.includes('Subgrade preparation'));
  assert.ok(res.items[1].description.includes('watering and rolling'));
  assert.equal(res.items[1].quantity, 1800);
  assert.equal(res.items[1].rate, 210);

  assert.equal(res.items[2].itemNo, '2.01');
  assert.equal(res.items[2].quantity, 310);
  assert.equal(res.items[2].rate, 32500);
});

test('WorkspaceService.importBoqItemsBatch and updateBoqItem persist imported items fail-closed and allow in-place editing', async () => {
  const db = new InMemoryStorageAdapter();
  await seedInitialWorkspace(db);
  const service = new WorkspaceService(db);
  const snap = await service.getSnapshot();
  const actor = snap.users[0];
  const project = snap.projects[0];

  const parsed = parseBoqCsvText(buildSampleBoqCsvTemplate(), 'sample.csv');
  const imported = await service.importBoqItemsBatch(actor, {
    projectId: project.id,
    sourceLabel: 'Excel Workbook — sample.xlsx',
    items: parsed.items.slice(0, 2),
  });

  assert.equal(imported.length, 2);
  // Fail-closed: imported rates start Draft & locked until verified
  assert.equal(imported[0].rateApprovalStatus, 'Draft');
  assert.equal(imported[0].isRateLocked, true);
  assert.equal(imported[0].eligibleForCertification, false);
  assert.equal(imported[0].amount, 0);

  // Edit the imported item in place without deleting it
  const edited = await service.updateBoqItem(actor, imported[0].id, {
    itemNo: '1.01-REV',
    description: 'Corrected foundation trench excavation in ordinary soil',
    unit: 'm³',
    quantity: 480,
    rate: 710,
    remarks: 'Corrected typo in takeoff quantity',
  });

  assert.equal(edited.id, imported[0].id);
  assert.equal(edited.itemNo, '1.01-REV');
  assert.equal(edited.description, 'Corrected foundation trench excavation in ordinary soil');
  assert.equal(edited.quantity, 480);
  assert.equal(edited.rate, 710);
  assert.equal(edited.remarks, 'Corrected typo in takeoff quantity');
  assert.equal(edited.version, 2);

  const afterSnap = await service.getSnapshot();
  const matching = afterSnap.boqItems.filter((b) => b.id === imported[0].id);
  assert.equal(matching.length, 1);
  assert.equal(matching[0].quantity, 480);
});
