import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  parseBoqCsvText,
  parseBoqPdfLines,
  parseBoqTabularRows,
  type ParsedBoqImportResult,
} from '../engineering/boqFileImport';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
}

async function extractPdfLinesForBoq(buffer: ArrayBuffer): Promise<string[]> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const allLines: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const items = content.items as PdfTextItemLike[];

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

    lineBuckets.sort((a, b) => b.y - a.y);

    for (const bucket of lineBuckets) {
      bucket.runs.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEnd: number | null = null;
      for (const run of bucket.runs) {
        if (prevEnd !== null) {
          const gap = run.x - prevEnd;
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

export async function parseBoqFile(file: File): Promise<ParsedBoqImportResult> {
  const fileName = file.name || 'boq';
  const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';

  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const text = await file.text();
    return parseBoqCsvText(text, fileName);
  }

  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
    if (workbook.SheetNames.length === 0) {
      return {
        format: 'excel',
        fileName,
        items: [],
        warnings: ['No worksheets were found inside this Excel workbook.'],
        summary: {
          totalItems: 0,
          scheduleItems: 0,
          nsiItems: 0,
          estimatedRawTotal: 0,
          chaptersDetected: 0,
        },
      };
    }

    // Prioritize BOQ-named sheets first
    const orderedSheets = [...workbook.SheetNames].sort((a, b) => {
      const score = (name: string) =>
        /^(boq|bill of quantities|quantities|items|schedule|abstract)$/i.test(name.trim())
          ? 2
          : /(boq|quantit|bill|estimate|cost|civil|struct|item)/i.test(name)
          ? 1
          : 0;
      return score(b) - score(a);
    });

    let bestResult: ParsedBoqImportResult | null = null;
    for (const sheetName of orderedSheets) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json<
        (string | number | boolean | null | undefined)[]
      >(sheet, {
        header: 1,
        raw: true,
        defval: '',
      });
      const candidate = parseBoqTabularRows(rows, fileName, 'excel', sheetName);
      if (!bestResult || candidate.items.length > bestResult.items.length) {
        bestResult = candidate;
      }
      if (candidate.items.length > 0 && candidate.warnings.length === 0) {
        break;
      }
    }

    return (
      bestResult ?? {
        format: 'excel',
        fileName,
        items: [],
        warnings: ['No valid BOQ line items were found in this Excel workbook.'],
        summary: {
          totalItems: 0,
          scheduleItems: 0,
          nsiItems: 0,
          estimatedRawTotal: 0,
          chaptersDetected: 0,
        },
      }
    );
  }

  if (ext === 'pdf') {
    const buffer = await file.arrayBuffer();
    const lines = await extractPdfLinesForBoq(buffer);
    return parseBoqPdfLines(lines, fileName);
  }

  throw new Error(
    `Unsupported BOQ file type '.${ext || 'unknown'}'. Upload Excel (.xlsx, .xls, .csv) or PDF (.pdf).`
  );
}
