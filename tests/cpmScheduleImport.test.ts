import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import { solveCpmAndEvm } from '../src/engineering/construction';
import {
  buildSampleExcelCsvTemplate,
  buildSamplePrimaveraP6Xer,
  calculateFinishDateFromStartAndDuration,
  parseCsvText,
  parseFlexibleDateIso,
  parsePdfScheduleLines,
  parsePrimaveraP6OrMspXml,
  parsePrimaveraP6Xer,
  parseTabularScheduleRows,
  splitActivityCodeAndName,
  tryParseDurationDays,
} from '../src/engineering/cpmScheduleImport';
import { WorkspaceService } from '../src/services/workspaceService';

test('calculateFinishDateFromStartAndDuration computes finish date from start date + duration days', () => {
  assert.equal(calculateFinishDateFromStartAndDuration('2026-04-01', 10), '2026-04-11');
  assert.equal(calculateFinishDateFromStartAndDuration('2026-04-11', 15), '2026-04-26');
  assert.equal(calculateFinishDateFromStartAndDuration('2026-05-01', 0), '2026-05-01');
  assert.equal(calculateFinishDateFromStartAndDuration('', 10), '');
});

test('tryParseDurationDays and splitActivityCodeAndName never confuse dates, codes, and names', () => {
  // Dates and codes must never be parsed as durations
  assert.equal(tryParseDurationDays('2026-04-01'), null);
  assert.equal(tryParseDurationDays('15-Mar-26'), null);
  assert.equal(tryParseDurationDays('01/04/2026'), null);
  assert.equal(tryParseDurationDays('50%'), null);
  assert.equal(tryParseDurationDays('A1010'), null);
  assert.equal(tryParseDurationDays(46113), null); // Excel serial date
  assert.equal(tryParseDurationDays('12'), 12);
  assert.equal(tryParseDurationDays('12d'), 12);
  assert.equal(tryParseDurationDays('12 Days'), 12);
  assert.equal(tryParseDurationDays('80h'), 10);

  // If rawCode is a date and rawTitle is a merged code + name, self-heal
  const fromDateInCode = splitActivityCodeAndName('2026-04-01', 'A1010 Site Excavation', 1);
  assert.equal(fromDateInCode.activityCode, 'A1010');
  assert.equal(fromDateInCode.activityName, 'Site Excavation');

  // If rawCode has the Activity Name and rawTitle has the Activity Code (swapped), self-heal
  const swapped = splitActivityCodeAndName('Foundation Concreting Works', 'A1020', 2);
  assert.equal(swapped.activityCode, 'A1020');
  assert.equal(swapped.activityName, 'Foundation Concreting Works');

  // If rawCode has merged "Code + Name" and rawTitle has a Date (shifted row), self-heal
  const merged = splitActivityCodeAndName('A1030 Pier Cap Formwork', '2026-04-15', 3);
  assert.equal(merged.activityCode, 'A1030');
  assert.equal(merged.activityName, 'Pier Cap Formwork');
});

test('parsePrimaveraP6Xer extracts WBS, planned & actual dates/durations, and project schedule envelope', () => {
  const result = parsePrimaveraP6Xer(buildSamplePrimaveraP6Xer(), 'bridge-baseline.xer');
  assert.equal(result.format, 'p6-xer');
  assert.equal(result.activities.length, 3);
  assert.equal(result.summary.linkedRelationships, 2);
  assert.equal(result.summary.projectStartDate, '2026-04-01');
  assert.equal(result.summary.projectFinishDate, '2026-05-16');
  assert.equal(result.summary.projectDurationDays, 45);

  assert.equal(result.activities[0].sourceId, 'P6-1010');
  assert.equal(result.activities[0].activityCode, 'P6-1010');
  assert.equal(result.activities[0].activityName, 'Abutment Excavation & Lean Concrete');
  assert.equal(result.activities[0].plannedStartDate, '2026-04-01');
  assert.equal(result.activities[0].plannedDurationDays, 10); // 80h / 8
  assert.equal(result.activities[0].plannedFinishDate, '2026-04-11'); // 2026-04-01 + 10d
  assert.equal(result.activities[0].actualStartDate, '2026-04-01');
  assert.equal(result.activities[0].actualDurationDays, 10);
  assert.equal(result.activities[0].actualFinishDate, '2026-04-11'); // 2026-04-01 + 10d
  assert.equal(result.activities[0].discipline, 'Substructure Works');
  assert.equal(result.activities[0].progress, 100);
  assert.equal(result.activities[0].status, 'Completed');

  assert.deepEqual(result.activities[1].predecessorSourceIds, ['P6-1010']);
  assert.equal(result.activities[1].plannedStartDate, '2026-04-11');
  assert.equal(result.activities[1].plannedDurationDays, 15); // 120h / 8
  assert.equal(result.activities[1].plannedFinishDate, '2026-04-26'); // 2026-04-11 + 15d
  assert.equal(result.activities[1].actualStartDate, '2026-04-12');
  assert.equal(result.activities[1].actualDurationDays, 8); // 64h / 8
  assert.equal(result.activities[1].actualFinishDate, '2026-04-20'); // 2026-04-12 + 8d
  assert.equal(result.activities[1].progress, 50);

  assert.deepEqual(result.activities[2].predecessorSourceIds, ['P6-1020']);
  assert.equal(result.activities[2].discipline, 'Superstructure Works');
  assert.equal(result.activities[2].plannedStartDate, '2026-04-26');
  assert.equal(result.activities[2].plannedDurationDays, 20);
  assert.equal(result.activities[2].plannedFinishDate, '2026-05-16');
});

test('parsePrimaveraP6OrMspXml parses both Primavera P6 XML and MS Project XML schedules with planned/actual finish calculation', () => {
  const p6Xml = `
    <APIBusinessObjects>
      <Activity>
        <ObjectId>501</ObjectId>
        <Id>A10</Id>
        <Name>Site Clearing</Name>
        <PlannedDuration>40</PlannedDuration>
        <PlannedStartDate>2026-06-01T08:00:00</PlannedStartDate>
        <PlannedFinishDate>2026-06-06T17:00:00</PlannedFinishDate>
        <ActualStartDate>2026-06-01T08:00:00</ActualStartDate>
        <ActualDuration>40</ActualDuration>
        <PercentComplete>100</PercentComplete>
      </Activity>
      <Activity>
        <ObjectId>502</ObjectId>
        <Id>A20</Id>
        <Name>Concrete Footings</Name>
        <PlannedDuration>96</PlannedDuration>
        <PlannedStartDate>2026-06-06T08:00:00</PlannedStartDate>
        <PlannedFinishDate>2026-06-18T17:00:00</PlannedFinishDate>
        <ActualStartDate>2026-06-07T08:00:00</ActualStartDate>
        <ActualDuration>24</ActualDuration>
        <PercentComplete>25</PercentComplete>
      </Activity>
      <Relationship>
        <PredecessorActivityObjectId>501</PredecessorActivityObjectId>
        <SuccessorActivityObjectId>502</SuccessorActivityObjectId>
      </Relationship>
    </APIBusinessObjects>
  `;
  const parsedP6 = parsePrimaveraP6OrMspXml(p6Xml, 'p6-export.xml');
  assert.equal(parsedP6.activities.length, 2);
  assert.equal(parsedP6.activities[0].activityCode, 'A10');
  assert.equal(parsedP6.activities[0].activityName, 'Site Clearing');
  assert.equal(parsedP6.activities[0].plannedDurationDays, 5);
  assert.equal(parsedP6.activities[0].plannedFinishDate, '2026-06-06');
  assert.equal(parsedP6.activities[0].actualStartDate, '2026-06-01');
  assert.equal(parsedP6.activities[0].actualDurationDays, 5);
  assert.equal(parsedP6.activities[0].actualFinishDate, '2026-06-06');
  assert.equal(parsedP6.activities[1].plannedDurationDays, 12);
  assert.equal(parsedP6.activities[1].plannedFinishDate, '2026-06-18');
  assert.equal(parsedP6.activities[1].actualStartDate, '2026-06-07');
  assert.equal(parsedP6.activities[1].actualDurationDays, 3);
  assert.equal(parsedP6.activities[1].actualFinishDate, '2026-06-10');
  assert.deepEqual(parsedP6.activities[1].predecessorSourceIds, ['A10']);
  assert.equal(parsedP6.summary.projectStartDate, '2026-06-01');
  assert.equal(parsedP6.summary.projectFinishDate, '2026-06-18');
  assert.equal(parsedP6.summary.projectDurationDays, 17);

  const mspXml = `
    <Project>
      <Tasks>
        <Task><UID>0</UID><Name>Summary</Name><Summary>1</Summary></Task>
        <Task><UID>1</UID><WBS>M10</WBS><Name>Survey Layout</Name><Start>2026-07-01T08:00:00</Start><Duration>PT48H0M0S</Duration><ActualStart>2026-07-01T08:00:00</ActualStart><ActualDuration>PT48H0M0S</ActualDuration><PercentComplete>100</PercentComplete></Task>
        <Task><UID>2</UID><WBS>M20</WBS><Name>Trench Excavation</Name><Start>2026-07-07T08:00:00</Start><Duration>PT80H0M0S</Duration><PercentComplete>0</PercentComplete><PredecessorLink><PredecessorUID>1</PredecessorUID></PredecessorLink></Task>
      </Tasks>
    </Project>
  `;
  const parsedMsp = parsePrimaveraP6OrMspXml(mspXml, 'msp.xml');
  assert.equal(parsedMsp.activities.length, 2);
  assert.equal(parsedMsp.activities[0].activityCode, '1');
  assert.equal(parsedMsp.activities[0].plannedDurationDays, 6);
  assert.equal(parsedMsp.activities[0].plannedFinishDate, '2026-07-07');
  assert.equal(parsedMsp.activities[1].plannedDurationDays, 10);
  assert.equal(parsedMsp.activities[1].plannedFinishDate, '2026-07-17');
  assert.deepEqual(parsedMsp.activities[1].predecessorSourceIds, ['1']);
});

test('parseCsvText and parseTabularScheduleRows handle standard, typo-spelled, 2-line headers, and shifted rows', () => {
  const csvResult = parseCsvText(buildSampleExcelCsvTemplate(), 'master-schedule.csv');
  assert.equal(csvResult.format, 'csv');
  assert.equal(csvResult.activities.length, 5);
  assert.equal(csvResult.activities[0].activityCode, 'A1010');
  assert.equal(csvResult.activities[0].activityName, 'Site Mobilization & Survey Control');
  assert.equal(csvResult.activities[0].plannedStartDate, '2026-04-01');
  assert.equal(csvResult.activities[0].plannedDurationDays, 7);
  assert.equal(csvResult.activities[0].plannedFinishDate, '2026-04-08');
  assert.equal(csvResult.activities[2].plannedStartDate, '2026-04-22');
  assert.equal(csvResult.activities[2].plannedDurationDays, 21);
  assert.equal(csvResult.activities[2].plannedFinishDate, '2026-05-13');
  assert.deepEqual(csvResult.activities[4].predecessorSourceIds, ['A1030', 'A1040']);
  assert.equal(csvResult.activities[1].plannedValue, 12_000_000);
  assert.equal(csvResult.summary.projectStartDate, '2026-04-01');
  assert.equal(csvResult.summary.projectFinishDate, '2026-05-31');
  assert.equal(csvResult.summary.projectDurationDays, 60);

  // User spelling variations: "Planed Start", "Planed Duration", "Pland Finish", "Percentage"
  const userTypoRows = [
    ['Activity Code', 'Activity Name', 'Planed Start', 'Planed Duration', 'Pland Finish', 'Actual Start', 'Actual Duration', 'Actual Finish', 'Percentage'],
    ['A100', 'Earthwork Excavation', '2026-05-01', 12, '2026-05-13', '2026-05-02', 6, '2026-05-08', '50%'],
    ['A200', 'Granular Subbase Laying', '2026-05-13', 15, '2026-05-28', '2026-05-14', 5, '2026-05-19', '33%'],
  ];
  const typoResult = parseTabularScheduleRows(userTypoRows, 'user-schedule.xlsx', 'excel');
  assert.equal(typoResult.activities.length, 2);
  assert.equal(typoResult.activities[0].activityCode, 'A100');
  assert.equal(typoResult.activities[0].activityName, 'Earthwork Excavation');
  assert.equal(typoResult.activities[0].plannedStartDate, '2026-05-01');
  assert.equal(typoResult.activities[0].plannedDurationDays, 12);
  assert.equal(typoResult.activities[0].plannedFinishDate, '2026-05-13');
  assert.equal(typoResult.activities[0].actualStartDate, '2026-05-02');
  assert.equal(typoResult.activities[0].actualDurationDays, 6);
  assert.equal(typoResult.activities[0].actualFinishDate, '2026-05-08');
  assert.equal(typoResult.activities[0].progress, 50);

  // 2-line merged header (Primavera P6 / Excel merged group style where "Planned" and "Actual" span subcolumns)
  const twoLineHeaderRows = [
    ['Activity', 'Activity', 'Planned', '', '', 'Actual', '', '', '%'],
    ['ID', 'Name', 'Start', 'Duration', 'Finish', 'Start', 'Duration', 'Finish', 'Complete'],
    ['T-1', 'Mobilization', '2026-04-01', '10d', '2026-04-11', '2026-04-02', '6d', '2026-04-08', '60%'],
  ];
  const twoLineResult = parseTabularScheduleRows(twoLineHeaderRows, 'p6-two-line.xlsx', 'excel');
  assert.equal(twoLineResult.activities.length, 1);
  assert.equal(twoLineResult.activities[0].activityCode, 'T-1');
  assert.equal(twoLineResult.activities[0].activityName, 'Mobilization');
  assert.equal(twoLineResult.activities[0].plannedStartDate, '2026-04-01');
  assert.equal(twoLineResult.activities[0].plannedDurationDays, 10);
  assert.equal(twoLineResult.activities[0].plannedFinishDate, '2026-04-11');
  assert.equal(twoLineResult.activities[0].actualStartDate, '2026-04-02');
  assert.equal(twoLineResult.activities[0].actualDurationDays, 6);
  assert.equal(twoLineResult.activities[0].actualFinishDate, '2026-04-08');
  assert.equal(twoLineResult.activities[0].progress, 60);

  // Primavera P6 Excel export with (*) markers, S.No column, Remaining Duration = 0, Total Float, and attached 'A' actual date suffix
  const p6ExcelRows = [
    ['S.No', 'Activity ID', 'Activity Name', '(*)Original Duration(d)', 'Remaining Duration(d)', 'Total Float(d)', '(*)Start', '(*)Finish', 'Actual Start', 'Actual Duration(d)', '(*)Activity % Complete(%)'],
    [1, 'P6-100', 'Site Survey & Setting Out', 8, 0, 0, '01-Apr-26A', '09-Apr-26A', '01-Apr-26A', 8, 100],
    [2, 'P6-200', 'Bored Pile Excavation', 15, 6, 0, '09-Apr-26A', '24-Apr-26', '10-Apr-26A', 9, 60],
  ];
  const p6ExcelResult = parseTabularScheduleRows(p6ExcelRows, 'p6-export.xlsx', 'excel');
  assert.equal(p6ExcelResult.activities.length, 2);
  assert.equal(p6ExcelResult.activities[0].activityCode, 'P6-100');
  assert.equal(p6ExcelResult.activities[0].activityName, 'Site Survey & Setting Out');
  assert.equal(p6ExcelResult.activities[0].plannedStartDate, '2026-04-01');
  assert.equal(p6ExcelResult.activities[0].plannedDurationDays, 8);
  assert.equal(p6ExcelResult.activities[0].plannedFinishDate, '2026-04-09');
  assert.equal(p6ExcelResult.activities[0].actualStartDate, '2026-04-01');
  assert.equal(p6ExcelResult.activities[0].actualDurationDays, 8);
  assert.equal(p6ExcelResult.activities[0].actualFinishDate, '2026-04-09');
  assert.equal(p6ExcelResult.activities[0].progress, 100);

  assert.equal(p6ExcelResult.activities[1].activityCode, 'P6-200');
  assert.equal(p6ExcelResult.activities[1].activityName, 'Bored Pile Excavation');
  assert.equal(p6ExcelResult.activities[1].plannedStartDate, '2026-04-09');
  assert.equal(p6ExcelResult.activities[1].plannedDurationDays, 15);
  assert.equal(p6ExcelResult.activities[1].plannedFinishDate, '2026-04-24');
  assert.equal(p6ExcelResult.activities[1].actualStartDate, '2026-04-10');
  assert.equal(p6ExcelResult.activities[1].actualDurationDays, 9);
  assert.equal(p6ExcelResult.activities[1].actualFinishDate, '2026-04-19');
  assert.equal(p6ExcelResult.activities[1].progress, 60);

  // Headerless table with leading S.No, Planned Start, Planned Dur, Planned Finish, and bare Percentage
  const headerlessRows = [
    [1, 'A1010', 'Substructure Excavation', '2026-04-01', 10, '2026-04-11', 80],
    [2, 'A1020', 'Reinforcement Cage Fixing', '2026-04-11', 12, '2026-04-23', 25],
  ];
  const headerlessResult = parseTabularScheduleRows(headerlessRows, 'headerless.xlsx', 'excel');
  assert.equal(headerlessResult.activities.length, 2);
  assert.equal(headerlessResult.activities[0].activityCode, 'A1010');
  assert.equal(headerlessResult.activities[0].activityName, 'Substructure Excavation');
  assert.equal(headerlessResult.activities[0].plannedStartDate, '2026-04-01');
  assert.equal(headerlessResult.activities[0].plannedDurationDays, 10);
  assert.equal(headerlessResult.activities[0].plannedFinishDate, '2026-04-11');
  assert.equal(headerlessResult.activities[0].progress, 80);

  assert.equal(parseFlexibleDateIso('15-Mar-26 A'), '2026-03-15');
  assert.equal(parseFlexibleDateIso('15-Mar-26A'), '2026-03-15');
  assert.equal(parseFlexibleDateIso('Mon 01-Apr-26*'), '2026-04-01');
});

test('parsePdfScheduleLines extracts P6 PDF schedules even when code+name merge, wide word spacing, or bare durations are used', () => {
  const tabularPdfLines = [
    'Activity ID  Activity Name  Planned Start  Duration  Predecessors  % Complete',
    'A1010  Geotechnical Investigation  2026-05-01  8d  -  100%',
    'A1020  Foundation Piling Works  2026-05-09  20d  A1010  40%',
    'A1030  Deck Slab Pouring  2026-05-29  14d  A1020  0%',
  ];
  const tabularResult = parsePdfScheduleLines(tabularPdfLines, 'p6-printout.pdf');
  assert.equal(tabularResult.format, 'pdf');
  assert.equal(tabularResult.activities.length, 3);
  assert.equal(tabularResult.activities[0].activityCode, 'A1010');
  assert.equal(tabularResult.activities[0].plannedStartDate, '2026-05-01');
  assert.equal(tabularResult.activities[0].plannedFinishDate, '2026-05-09');
  assert.deepEqual(tabularResult.activities[1].predecessorSourceIds, ['A1010']);
  assert.equal(tabularResult.activities[2].durationDays, 14);
  assert.equal(tabularResult.activities[2].plannedFinishDate, '2026-06-12');

  // PDF where Activity Name has wide multi-space gaps between words AND empty Actual cells on row 2
  const wideSpacePdfLines = [
    'Activity Code  Activity Name  Planed Start  Planed Duration  Pland Finish  Actual Start  Actual Duration  Actual Finish  Percentage',
    '1  A1010  Site   Clearing   &   Grading  2026-04-01  10  2026-04-11  2026-04-01  10  2026-04-11  100%',
    '2  A1020  Abutment   Pile   Boring  2026-04-11  18  2026-04-29  2026-04-12  9  2026-04-21  50%',
    '3  A1030  Pier   Column   Concreting  2026-04-29  14  2026-05-13  0%',
  ];
  const shiftedPdfResult = parsePdfScheduleLines(wideSpacePdfLines, 'shifted-p6.pdf');
  assert.equal(shiftedPdfResult.activities.length, 3);
  assert.equal(shiftedPdfResult.activities[0].activityCode, 'A1010');
  assert.equal(shiftedPdfResult.activities[0].activityName, 'Site Clearing & Grading');
  assert.equal(shiftedPdfResult.activities[0].plannedStartDate, '2026-04-01');
  assert.equal(shiftedPdfResult.activities[0].plannedDurationDays, 10);
  assert.equal(shiftedPdfResult.activities[0].plannedFinishDate, '2026-04-11');
  assert.equal(shiftedPdfResult.activities[0].actualStartDate, '2026-04-01');
  assert.equal(shiftedPdfResult.activities[0].actualDurationDays, 10);
  assert.equal(shiftedPdfResult.activities[0].actualFinishDate, '2026-04-11');
  assert.equal(shiftedPdfResult.activities[0].progress, 100);

  assert.equal(shiftedPdfResult.activities[1].activityCode, 'A1020');
  assert.equal(shiftedPdfResult.activities[1].activityName, 'Abutment Pile Boring');
  assert.equal(shiftedPdfResult.activities[1].plannedStartDate, '2026-04-11');
  assert.equal(shiftedPdfResult.activities[1].plannedDurationDays, 18);
  assert.equal(shiftedPdfResult.activities[1].plannedFinishDate, '2026-04-29');
  assert.equal(shiftedPdfResult.activities[1].actualStartDate, '2026-04-12');
  assert.equal(shiftedPdfResult.activities[1].actualDurationDays, 9);
  assert.equal(shiftedPdfResult.activities[1].actualFinishDate, '2026-04-21');
  assert.equal(shiftedPdfResult.activities[1].progress, 50);

  assert.equal(shiftedPdfResult.activities[2].activityCode, 'A1030');
  assert.equal(shiftedPdfResult.activities[2].activityName, 'Pier Column Concreting');
  assert.equal(shiftedPdfResult.activities[2].plannedStartDate, '2026-04-29');
  assert.equal(shiftedPdfResult.activities[2].plannedDurationDays, 14);
  assert.equal(shiftedPdfResult.activities[2].plannedFinishDate, '2026-05-13');
  assert.equal(shiftedPdfResult.activities[2].actualStartDate, '');
  assert.equal(shiftedPdfResult.activities[2].actualDurationDays, 0);
  assert.equal(shiftedPdfResult.activities[2].actualFinishDate, '');
  assert.equal(shiftedPdfResult.activities[2].progress, 0);

  // Classic P6 PDF lines with Original Duration + Remaining Duration (6  0) before dates and attached "A" actual date suffix
  const classicP6Lines = [
    'Page 1 of 1',
    'A201 Site Clearing & Grubbing 6 0 01-May-26A 07-May-26A 100%',
    'A202 Bridge Pier Concreting 18d Pred: A201 25%',
  ];
  const classicResult = parsePdfScheduleLines(classicP6Lines, 'schedule-report.pdf');
  assert.equal(classicResult.activities.length, 2);
  assert.equal(classicResult.activities[0].activityCode, 'A201');
  assert.equal(classicResult.activities[0].activityName, 'Site Clearing & Grubbing');
  assert.equal(classicResult.activities[0].plannedStartDate, '2026-05-01');
  assert.equal(classicResult.activities[0].plannedDurationDays, 6);
  assert.equal(classicResult.activities[0].plannedFinishDate, '2026-05-07');
  assert.equal(classicResult.activities[0].actualStartDate, '2026-05-01');
  assert.equal(classicResult.activities[0].actualDurationDays, 6);
  assert.equal(classicResult.activities[0].actualFinishDate, '2026-05-07');
  assert.deepEqual(classicResult.activities[1].predecessorSourceIds, ['A201']);

  const scannedEmpty = parsePdfScheduleLines([], 'scanned.pdf');
  assert.equal(scannedEmpty.activities.length, 0);
  assert.ok(scannedEmpty.warnings.length > 0);
});

test('WorkspaceService.importTasksBatch persists planned/actual dates and syncs project start & completion dates', async () => {
  const db = new InMemoryStorageAdapter();
  const service = new WorkspaceService(db);
  const snap = await service.initialize();
  const principal = snap.users.find((u) => u.role === 'principal_engineer')!;
  const viewer = snap.users.find((u) => u.role === 'viewer')!;
  const project = snap.projects[0];

  const p6Parsed = parsePrimaveraP6Xer(buildSamplePrimaveraP6Xer(), 'bridge.xer');

  // Viewer cannot import schedule tasks
  await assert.rejects(
    () => service.importTasksBatch(viewer, project.id, p6Parsed.activities),
    /Permission denied/
  );

  // Replace existing project schedule with imported P6 chain (10d -> 15d -> 20d = 45d critical path)
  const imported = await service.importTasksBatch(principal, project.id, p6Parsed.activities, {
    replaceExisting: true,
    sourceLabel: 'Primavera P6 (.xer) — bridge.xer',
    syncProjectDates: true,
  });
  assert.equal(imported.length, 3);
  assert.equal(imported[0].activityCode, 'P6-1010');
  assert.equal(imported[0].plannedStartDate, '2026-04-01');
  assert.equal(imported[0].plannedDurationDays, 10);
  assert.equal(imported[0].plannedFinishDate, '2026-04-11');
  assert.equal(imported[0].actualStartDate, '2026-04-01');
  assert.equal(imported[0].actualDurationDays, 10);
  assert.equal(imported[0].actualFinishDate, '2026-04-11');
  assert.deepEqual(imported[0].predecessorIds, []);
  assert.deepEqual(imported[1].predecessorIds, [imported[0].id]);
  assert.deepEqual(imported[2].predecessorIds, [imported[1].id]);

  // Verify project start and finish dates were automatically updated from the imported file schedule
  const updatedSnap = await service.getSnapshot();
  const updatedProject = updatedSnap.projects.find((p) => p.id === project.id)!;
  assert.equal(updatedProject.startDate, '2026-04-01');
  assert.equal(updatedProject.completionDate, '2026-05-16');

  const solved = solveCpmAndEvm(imported);
  assert.equal(solved.projectDurationDays, 45);
  assert.equal(solved.criticalPathIds.length, 3);
  assert.equal(solved.hasCycle, false);
});
