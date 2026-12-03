import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  parseCsvText,
  parsePdfScheduleLines,
  parsePrimaveraP6OrMspXml,
  parsePrimaveraP6Xer,
  parseTabularScheduleRows,
  type ParsedScheduleImportResult,
} from '../engineering/cpmScheduleImport';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
}

async function extractPdfLines(buffer: ArrayBuffer): Promise<string[]> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const allLines: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const items = content.items as PdfTextItemLike[];

    // Group positioned PDF text runs by Y-coordinate (tolerance 3.5pt) and sort left-to-right
    const lineBuckets: Array<{
      y: number;
      runs: Array<{ x: number; width: number; text: string }>;
    }> = [];

    for (const item of items) {
      const text = (item.str ?? '').trim();
      if (!text) continue;
      const x = item.transform?.[4] ?? 0;
      const y = item.transform?.[5] ?? 0;
      const width =
        typeof item.width === 'number' && item.width > 0 ? item.width : text.length * 4.2;
      const bucket = lineBuckets.find((b) => Math.abs(b.y - y) <= 3.5);
      if (bucket) {
        bucket.runs.push({ x, width, text });
      } else {
        lineBuckets.push({ y, runs: [{ x, width, text }] });
      }
    }

    // PDF coordinates originate at bottom-left, so higher Y = higher on page
    lineBuckets.sort((a, b) => b.y - a.y);

    for (const bucket of lineBuckets) {
      bucket.runs.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEnd: number | null = null;
      for (const run of bucket.runs) {
        if (prevEnd !== null) {
          const gap = run.x - prevEnd;
          // Insert double space for distinct column gaps (> 5pt) so tabular parser splits columns accurately
          line += gap > 5 ? '  ' : ' ';
        }
        line += run.text;
        prevEnd = run.x + run.width;
      }
      if (line.trim()) {
        allLines.push(line.trim());
      }
    }
  }

  return allLines;
}

export async function parseScheduleFile(file: File): Promise<ParsedScheduleImportResult> {
  const fileName = file.name || 'schedule';
  const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';

  if (ext === 'xer') {
    const text = await file.text();
    return parsePrimaveraP6Xer(text, fileName);
  }

  if (ext === 'xml') {
    const text = await file.text();
    return parsePrimaveraP6OrMspXml(text, fileName);
  }

  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const text = await file.text();
    if (text.includes('%T\tTASK') || text.startsWith('ERMHDR')) {
      return parsePrimaveraP6Xer(text, fileName);
    }
    return parseCsvText(text, fileName);
  }

  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    if (workbook.SheetNames.length === 0) {
      return {
        format: 'excel',
        fileName,
        activities: [],
        warnings: ['No worksheets were found inside this Excel workbook.'],
        summary: {
          totalActivities: 0,
          linkedRelationships: 0,
          totalPlannedValue: 0,
          projectDurationDays: 0,
        },
      };
    }

    // Prioritize schedule-named sheets (e.g. P6 "TASK", "Activities", "Schedule", "CPM")
    const orderedSheets = [...workbook.SheetNames].sort((a, b) => {
      const score = (name: string) =>
        /^(task|tasks|activities|activity|schedule|cpm|gantt|plan)$/i.test(name.trim())
          ? 2
          : /(task|activit|sched|cpm|plan)/i.test(name)
          ? 1
          : 0;
      return score(b) - score(a);
    });

    let bestResult: ParsedScheduleImportResult | null = null;
    for (const sheetName of orderedSheets) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const rawRows = XLSX.utils.sheet_to_json<
        (string | number | boolean | Date | null | undefined)[]
      >(sheet, {
        header: 1,
        raw: true,
        defval: '',
      });
      // Normalize any native Date cells into YYYY-MM-DD strings
      const rows: (string | number | boolean | null | undefined)[][] = rawRows.map((r) =>
        r.map((cell) =>
          cell instanceof Date
            ? !Number.isNaN(cell.getTime())
              ? cell.toISOString().slice(0, 10)
              : ''
            : cell
        )
      );
      const candidate = parseTabularScheduleRows(rows, fileName, 'excel');
      if (!bestResult || candidate.activities.length > bestResult.activities.length) {
        bestResult = candidate;
      }
      if (candidate.activities.length > 0 && candidate.warnings.length === 0) {
        break;
      }
    }

    return (
      bestResult ?? {
        format: 'excel',
        fileName,
        activities: [],
        warnings: ['No valid schedule activities were found in the Excel workbook.'],
        summary: {
          totalActivities: 0,
          linkedRelationships: 0,
          totalPlannedValue: 0,
          projectDurationDays: 0,
        },
      }
    );
  }

  if (ext === 'pdf') {
    const buffer = await file.arrayBuffer();
    const lines = await extractPdfLines(buffer);
    return parsePdfScheduleLines(lines, fileName);
  }

  throw new Error(
    `Unsupported schedule file type '.${ext || 'unknown'}'. Upload Primavera P6 (.xer, .xml), Excel (.xlsx, .xls, .csv), or PDF (.pdf).`
  );
}
