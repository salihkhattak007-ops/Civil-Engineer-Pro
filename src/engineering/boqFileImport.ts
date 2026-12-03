/**
 * CIVIL ENGINEER PRO — BOQ File Import Engine (PDF, Excel, CSV/TSV)
 *
 * Pure deterministic parser converting Excel worksheets, CSV/TSV tables,
 * and positioned PDF text lines into structured Bill of Quantities items.
 */

export type BoqImportFormat = 'excel' | 'csv' | 'pdf';

export interface ImportedBoqItem {
  itemNo: string;
  category: string;
  chapter: string;
  description: string;
  unit: string;
  quantity: number;
  rate: number;
  amount: number;
  isNSI: boolean;
  mrsCode: string;
  remarks: string;
}

export interface ParsedBoqImportResult {
  format: BoqImportFormat;
  fileName: string;
  sheetName?: string;
  items: ImportedBoqItem[];
  warnings: string[];
  summary: {
    totalItems: number;
    scheduleItems: number;
    nsiItems: number;
    estimatedRawTotal: number;
    chaptersDetected: number;
  };
}

export const BOQ_IMPORT_ACCEPTED_EXTENSIONS = '.pdf,.xlsx,.xls,.csv,.tsv';

const UNIT_PATTERN =
  /^(?:100\s*(?:cft|sft|m3|m³|m2|m²|ft3|ft³|ft2|ft²)|m3|m³|m2|m²|cum|cu\.?\s*m|sqm|sq\.?\s*m|cft|cu\.?\s*ft|sft|sq\.?\s*ft|rft|r\.?\s*ft|rm|r\.?\s*m|lm|l\.?\s*m|m|mtr|mtrs|meter|meters|metre|metres|ft|feet|in|inch|km|kg|kgs|ton|tons|tonne|tonnes|mt|m\.?t\.?|qtl|cwt|no|nos|no\.|nos\.|each|ea|pcs|pc|unit|units|set|sets|pair|pairs|ls|l\.?s\.?|lump\s*sum|job|item|bag|bags|ltr|ltrs|lit|litre|litres|gal|drum|drums|day|days|hr|hrs|hour|hours|month|months|yd3|yd³|yd2|yd²|cy|sy|lf|sf|cf|point|points|pts|roll|rolls|sheet|sheets|bundle|bundles|trip|trips|load|loads)$/i;

const UNIT_CANONICAL_MAP: Record<string, string> = {
  m3: 'm³',
  cum: 'm³',
  'cu.m': 'm³',
  'cu m': 'm³',
  m2: 'm²',
  sqm: 'm²',
  'sq.m': 'm²',
  'sq m': 'm²',
  cft: 'CFT',
  'cu.ft': 'CFT',
  'cu ft': 'CFT',
  sft: 'SFT',
  'sq.ft': 'SFT',
  'sq ft': 'SFT',
  rft: 'RFT',
  'r.ft': 'RFT',
  rm: 'm',
  'r.m': 'm',
  lm: 'm',
  'l.m': 'm',
  mtr: 'm',
  mtrs: 'm',
  meter: 'm',
  meters: 'm',
  metre: 'm',
  metres: 'm',
  kg: 'kg',
  kgs: 'kg',
  mt: 'MT',
  'm.t.': 'MT',
  ton: 'Ton',
  tons: 'Ton',
  tonne: 'Ton',
  tonnes: 'Ton',
  no: 'No.',
  'no.': 'No.',
  nos: 'Nos.',
  'nos.': 'Nos.',
  each: 'Each',
  ea: 'Each',
  ls: 'L.S.',
  'l.s.': 'L.S.',
  'lump sum': 'L.S.',
};

const SUMMARY_ROW_REGEX =
  /^(?:sub[\s-]*total|subtotal|grand[\s-]*total|total\b|net\s+total|page\s+total|carried\s+forward|brought\s+forward|c\/f|b\/f|summary\b|amount\s+in\s+words|gst\b|pst\b|vat\b|tax\b|contingency|contingencies|bill\s+total|section\s+total|chapter\s+total)/i;

const CHAPTER_ROW_REGEX =
  /^(?:chapter|bill|section|part|division|schedule|head|sub[\s-]*head|trade)\s*(?:no\.?\s*)?[a-z0-9.\-ivx]+/i;

function isChapterHeading(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned || /bill\s+of\s+quantit/i.test(cleaned)) return false;
  return CHAPTER_ROW_REGEX.test(cleaned);
}

function normalizeWhitespace(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

export function normalizeBoqUnit(raw: string): string {
  const cleaned = normalizeWhitespace(raw);
  if (!cleaned) return 'No.';
  const key = cleaned.toLowerCase().replace(/\s+/g, ' ');
  return UNIT_CANONICAL_MAP[key] ?? cleaned;
}

export function parseBoqNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const raw = normalizeWhitespace(value);
  if (!raw || raw === '-' || raw === '—' || raw === '–' || /^n\/a$/i.test(raw)) {
    return null;
  }
  // Reject strings that look like dates (2026-04-01 or 01/04/2026)
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(raw) || /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(raw)) {
    return null;
  }
  // Strip leading/trailing currency tokens (PKR, Rs., USD, $, EUR, GBP, /-)
  const cleaned = raw
    .replace(/^(?:pkr|rs\.?|usd|eur|gbp|aed|sar|\$|€|£)\s*/i, '')
    .replace(/\s*(?:pkr|rs\.?|usd|\/-)\s*$/i, '')
    .replace(/,/g, '')
    .trim();

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function isLikelyUnitToken(raw: string): boolean {
  const cleaned = normalizeWhitespace(raw);
  if (!cleaned || cleaned.length > 18) return false;
  return UNIT_PATTERN.test(cleaned);
}

function isLikelyItemNo(raw: string): boolean {
  const cleaned = normalizeWhitespace(raw);
  if (!cleaned || cleaned.length > 24) return false;
  if (SUMMARY_ROW_REGEX.test(cleaned)) return false;
  // Matches: 1, 1.01, 2.3.4, A-1, B.02, 06-050, ITM-10, 1a, 4(a)
  return /^(?:[A-Za-z]{1,5}[-./]?)?\d+(?:[.\-/]\d+)*(?:[A-Za-z]|\([a-z0-9]+\))?$/.test(cleaned);
}

function inferCategoryFromChapter(chapter: string, description: string): string {
  const combined = `${chapter} ${description}`.toLowerCase();
  if (chapter) {
    const cleaned = chapter
      .replace(/^(?:chapter|bill|section|part|division)\s*(?:no\.?\s*)?[a-z0-9.\-ivx]+\s*[:\-—–]?\s*/i, '')
      .trim();
    if (cleaned.length >= 3 && cleaned.length <= 48) {
      return cleaned;
    }
  }
  if (/excavat|earthwork|backfill|embankment|subgrade|compaction|grading/.test(combined)) {
    return 'Earthwork';
  }
  if (/concrete|rcc|pcc|cement|slab|beam|column|footing|foundation|grout|formwork|shuttering/.test(combined)) {
    return 'Concrete';
  }
  if (/rebar|steel|reinforc|bar\s+bending|structural\s+steel|truss|girder/.test(combined)) {
    return 'Reinforcement & Steel';
  }
  if (/brick|block|masonry|plaster|tile|flooring|paint|finish|door|window|glaz/.test(combined)) {
    return 'Masonry & Finishes';
  }
  if (/asphalt|bitumen|pavement|base\s+course|road|kerb|culvert|highway/.test(combined)) {
    return 'Roads & Pavements';
  }
  if (/pipe|plumb|water|sewer|drain|valve|pump|manhole|hvac|electrical|cable|conduit/.test(combined)) {
    return 'MEP & Utilities';
  }
  return 'General Works';
}

function buildSummary(items: ImportedBoqItem[]) {
  const chapters = new Set<string>();
  let scheduleItems = 0;
  let nsiItems = 0;
  let estimatedRawTotal = 0;

  for (const item of items) {
    if (item.chapter) chapters.add(item.chapter);
    if (item.isNSI) nsiItems += 1;
    else scheduleItems += 1;
    estimatedRawTotal += item.amount;
  }

  return {
    totalItems: items.length,
    scheduleItems,
    nsiItems,
    estimatedRawTotal: Math.round(estimatedRawTotal * 100) / 100,
    chaptersDetected: chapters.size,
  };
}

interface ColumnMap {
  itemNo: number;
  category: number;
  mrsCode: number;
  description: number;
  unit: number;
  quantity: number;
  rate: number;
  amount: number;
  remarks: number;
}

function scoreHeaderCell(header: string): keyof ColumnMap | null {
  const h = header.toLowerCase().replace(/[^a-z0-9%./\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!h || h.length > 36) return null;
  if (/bill\s+of\s+quantit/.test(h)) return null;

  if (
    /^(?:sr\.?\s*no\.?|s\.?\s*no\.?|item\s*no\.?|item\s*#|item\s*id|boq\s*(?:no|ref|code)|ref\.?\s*no\.?|line\s*no\.?|no\.?)$/.test(
      h
    )
  ) {
    return 'itemNo';
  }
  if (/(?:mrs|csr|sor|schedule|rate)\s*(?:code|ref|no|item)/.test(h) || /^code$/.test(h)) {
    return 'mrsCode';
  }
  if (/^(?:chapter|category|section|bill|bill\s*no\.?|trade|division|sub[\s-]*head|discipline)(?:\s*\/\s*(?:chapter|category|section))?$/.test(h)) {
    return 'category';
  }
  if (
    /(?:description|particulars|item\s+of\s+work|scope\s+of\s+work|work\s+item|activity|specification|details)/.test(
      h
    )
  ) {
    return 'description';
  }
  if (/^(?:unit|units|uom|u\.o\.m\.?|measure|unit\s+of\s+measure)$/.test(h)) {
    return 'unit';
  }
  if (/^(?:qty\.?|quantity|quantities|est\.?\s*qty\.?|boq\s*qty\.?|takeoff|volume|estimated\s+quantity)$/.test(h)) {
    return 'quantity';
  }
  if (/^(?:rate|unit\s*rate|composite\s*rate|price|unit\s*price|rate\s*\(.*\))$/.test(h) || /\brate\b/.test(h)) {
    if (!/source|status|approval/.test(h)) return 'rate';
  }
  if (/(?:amount|total\s*cost|total\s*price|total\s*amount|line\s*total|extended|cost)/.test(h)) {
    return 'amount';
  }
  if (/(?:remark|note|comment|reference|ref)/.test(h)) {
    return 'remarks';
  }
  return null;
}

function detectHeaderRow(
  rows: (string | number | boolean | null | undefined)[][]
): { headerRowIndex: number; colMap: ColumnMap } | null {
  const scanLimit = Math.min(rows.length, 30);
  let best: { headerRowIndex: number; score: number; colMap: ColumnMap } | null = null;

  for (let r = 0; r < scanLimit; r++) {
    const row = rows[r] ?? [];
    const nextRow = rows[r + 1] ?? [];
    const colMap: ColumnMap = {
      itemNo: -1,
      category: -1,
      mrsCode: -1,
      description: -1,
      unit: -1,
      quantity: -1,
      rate: -1,
      amount: -1,
      remarks: -1,
    };
    let score = 0;
    let directHits = 0;

    const maxCols = Math.max(row.length, nextRow.length);
    for (let c = 0; c < maxCols; c++) {
      const cellText = normalizeWhitespace(row[c]);
      let role = scoreHeaderCell(cellText);
      if (role) {
        directHits += 1;
      } else if (cellText && nextRow.length > c) {
        // Only merge 2-line Excel headers when row[c] itself has text (prevents blank title rows from stealing headerRowIndex)
        const nextCell = normalizeWhitespace(nextRow[c]);
        if (nextCell) {
          const combined = normalizeWhitespace(`${cellText} ${nextCell}`);
          if (combined.length <= 36) {
            role = scoreHeaderCell(combined);
          }
        }
      }
      if (role && colMap[role] === -1) {
        colMap[role] = c;
        score += role === 'description' || role === 'quantity' || role === 'rate' ? 2 : 1;
      }
    }

    const hasCore =
      directHits >= 2 &&
      colMap.description !== -1 &&
      (colMap.quantity !== -1 || colMap.rate !== -1 || colMap.unit !== -1);

    if (hasCore && (!best || score > best.score)) {
      best = { headerRowIndex: r, score, colMap };
    }
  }

  return best ? { headerRowIndex: best.headerRowIndex, colMap: best.colMap } : null;
}

function buildImportedItem(params: {
  index: number;
  itemNo: string;
  chapter: string;
  category: string;
  mrsCode: string;
  description: string;
  unit: string;
  quantity: number;
  rate: number;
  amount: number | null;
  remarks: string;
}): ImportedBoqItem {
  const quantity = Number.isFinite(params.quantity) && params.quantity >= 0 ? params.quantity : 0;
  let rate = Number.isFinite(params.rate) && params.rate >= 0 ? params.rate : 0;
  if (rate === 0 && params.amount !== null && params.amount > 0 && quantity > 0) {
    rate = Math.round((params.amount / quantity) * 100) / 100;
  }
  const computedAmount = Math.round(quantity * rate * 100) / 100;
  const rawCode = normalizeWhitespace(params.mrsCode);
  const explicitScheduleCode = rawCode.length > 0 && !/^nsi/i.test(rawCode);
  const isNSI = !explicitScheduleCode;
  const mrsCode = rawCode || `NSI-IMP-${String(params.index + 1).padStart(2, '0')}`;
  const chapter = normalizeWhitespace(params.chapter) || 'Chapter 00 — General';
  const category =
    normalizeWhitespace(params.category) || inferCategoryFromChapter(chapter, params.description);

  return {
    itemNo: normalizeWhitespace(params.itemNo) || `${params.index + 1}.01`,
    category,
    chapter,
    description: normalizeWhitespace(params.description),
    unit: normalizeBoqUnit(params.unit),
    quantity: Math.round(quantity * 1000) / 1000,
    rate: Math.round(rate * 100) / 100,
    amount: computedAmount,
    isNSI,
    mrsCode,
    remarks: normalizeWhitespace(params.remarks),
  };
}

/**
 * Parses 2D tabular rows from Excel (.xlsx/.xls) or CSV/TSV into BOQ items.
 */
export function parseBoqTabularRows(
  rows: (string | number | boolean | null | undefined)[][],
  fileName: string,
  format: 'excel' | 'csv',
  sheetName?: string
): ParsedBoqImportResult {
  const warnings: string[] = [];
  const items: ImportedBoqItem[] = [];

  if (!rows || rows.length === 0) {
    return {
      format,
      fileName,
      sheetName,
      items: [],
      warnings: ['No rows were found in the uploaded file.'],
      summary: buildSummary([]),
    };
  }

  const detected = detectHeaderRow(rows);
  let colMap: ColumnMap;
  let startRow = 0;

  if (detected) {
    colMap = detected.colMap;
    startRow = detected.headerRowIndex + 1;
    // Skip secondary sub-header row if it contains unit/currency annotations like "(PKR)" or "(m³)"
    const nextRow = rows[startRow] ?? [];
    const nextJoined = nextRow.map(normalizeWhitespace).filter(Boolean).join(' ');
    if (
      nextJoined &&
      /^(?:nos?\.?|pkr|rs\.?|usd|\(?qty\)?|\(?rate\)?|\(?amount\)?|\(?unit\)?|\(?description\)?|\s|\(|\)|-|—)+$/i.test(
        nextJoined
      )
    ) {
      startRow += 1;
    }
  } else {
    // Heuristic fallback: assume [ItemNo, Description, Unit, Qty, Rate, Amount]
    warnings.push(
      'Standard BOQ column headers were not explicitly matched; applied positional column detection (Item No, Description, Unit, Qty, Rate, Amount).'
    );
    colMap = {
      itemNo: 0,
      category: -1,
      mrsCode: -1,
      description: 1,
      unit: 2,
      quantity: 3,
      rate: 4,
      amount: 5,
      remarks: 6,
    };
  }

  let activeChapter = 'Chapter 00 — General';

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const nonEmptyCells = row.map(normalizeWhitespace).filter(Boolean);
    if (nonEmptyCells.length === 0) continue;

    const joinedRow = nonEmptyCells.join(' ');
    if (SUMMARY_ROW_REGEX.test(joinedRow)) continue;

    const rawItemNo = colMap.itemNo >= 0 ? normalizeWhitespace(row[colMap.itemNo]) : '';
    const rawCategory = colMap.category >= 0 ? normalizeWhitespace(row[colMap.category]) : '';
    const rawMrsCode = colMap.mrsCode >= 0 ? normalizeWhitespace(row[colMap.mrsCode]) : '';
    const rawDescription = colMap.description >= 0 ? normalizeWhitespace(row[colMap.description]) : '';
    const rawUnit = colMap.unit >= 0 ? normalizeWhitespace(row[colMap.unit]) : '';
    const parsedQty = colMap.quantity >= 0 ? parseBoqNumber(row[colMap.quantity]) : null;
    const parsedRate = colMap.rate >= 0 ? parseBoqNumber(row[colMap.rate]) : null;
    const parsedAmount = colMap.amount >= 0 ? parseBoqNumber(row[colMap.amount]) : null;
    const rawRemarks = colMap.remarks >= 0 ? normalizeWhitespace(row[colMap.remarks]) : '';

    // Detect repeated header rows across printed sheets
    if (
      scoreHeaderCell(rawDescription) === 'description' &&
      (scoreHeaderCell(rawUnit) === 'unit' || scoreHeaderCell(rawItemNo) === 'itemNo')
    ) {
      continue;
    }

    // Detect chapter/section heading rows (text present, no numeric qty/rate/amount)
    const hasNumericMeasure =
      parsedQty !== null || parsedRate !== null || parsedAmount !== null;
    if (!hasNumericMeasure) {
      const headingCandidate = rawDescription || rawCategory || joinedRow;
      if (
        isChapterHeading(headingCandidate) ||
        (nonEmptyCells.length <= 2 &&
          headingCandidate.length >= 4 &&
          headingCandidate.length <= 90 &&
          !/bill\s+of\s+quantit/i.test(headingCandidate) &&
          !rawUnit)
      ) {
        if (isChapterHeading(joinedRow)) {
          activeChapter = joinedRow;
        } else if (headingCandidate.length >= 4 && !/bill\s+of\s+quantit/i.test(headingCandidate)) {
          activeChapter = headingCandidate;
        }
        continue;
      }
      // Continuation line of the previous item's description (wrapped Excel rows)
      if (rawDescription && !rawItemNo && items.length > 0) {
        const prev = items[items.length - 1];
        prev.description = `${prev.description} ${rawDescription}`.trim();
      }
      continue;
    }

    if (!rawDescription) {
      // Fallback: pick longest non-numeric text cell as description
      const fallbackDesc = nonEmptyCells
        .filter((cell) => cell !== rawItemNo && !isLikelyUnitToken(cell) && parseBoqNumber(cell) === null)
        .sort((a, b) => b.length - a.length)[0];
      if (!fallbackDesc || SUMMARY_ROW_REGEX.test(fallbackDesc)) continue;
      items.push(
        buildImportedItem({
          index: items.length,
          itemNo: rawItemNo || `${items.length + 1}.01`,
          chapter: rawCategory || activeChapter,
          category: rawCategory,
          mrsCode: rawMrsCode,
          description: fallbackDesc,
          unit: rawUnit || 'No.',
          quantity: parsedQty ?? 0,
          rate: parsedRate ?? 0,
          amount: parsedAmount,
          remarks: rawRemarks,
        })
      );
      continue;
    }

    if (SUMMARY_ROW_REGEX.test(rawDescription)) continue;

    items.push(
      buildImportedItem({
        index: items.length,
        itemNo: rawItemNo || `${items.length + 1}.01`,
        chapter: rawCategory || activeChapter,
        category: rawCategory,
        mrsCode: rawMrsCode,
        description: rawDescription,
        unit: rawUnit || 'No.',
        quantity: parsedQty ?? 0,
        rate: parsedRate ?? 0,
        amount: parsedAmount,
        remarks: rawRemarks,
      })
    );
  }

  if (items.length === 0) {
    warnings.push(
      'No valid BOQ line items were extracted. Ensure columns include Description, Unit, Quantity, and Rate.'
    );
  }

  return {
    format,
    fileName,
    sheetName,
    items,
    warnings,
    summary: buildSummary(items),
  };
}

/**
 * RFC-4180 compliant CSV/TSV parser feeding into parseBoqTabularRows.
 */
export function parseBoqCsvText(text: string, fileName: string): ParsedBoqImportResult {
  const cleanText = text.replace(/^\uFEFF/, '');
  const firstLine = cleanText.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    firstLine.split('\t').length > firstLine.split(',').length && firstLine.includes('\t')
      ? '\t'
      : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return parseBoqTabularRows(rows, fileName, 'csv');
}

function tryParsePdfSingleLine(
  line: string,
  activeChapter: string,
  index: number
): ImportedBoqItem | null {
  const trimmed = line.trim();
  if (!trimmed || SUMMARY_ROW_REGEX.test(trimmed)) return null;

  // Pattern A: column-separated PDF line (split on 2+ spaces or tabs)
  const cols = trimmed.split(/\t|\s{2,}/).map((c) => c.trim()).filter(Boolean);
  if (cols.length >= 4) {
    // Look from right-to-left for [Unit, Qty, Rate, (Amount)]
    let unitIdx = -1;
    for (let i = cols.length - 1; i >= 1; i--) {
      if (isLikelyUnitToken(cols[i])) {
        const trailingNums = cols
          .slice(i + 1)
          .map((tok) => parseBoqNumber(tok))
          .filter((n): n is number => n !== null);
        if (trailingNums.length >= 1) {
          unitIdx = i;
          break;
        }
      }
    }

    if (unitIdx >= 1) {
      const trailingNums = cols
        .slice(unitIdx + 1)
        .map((tok) => parseBoqNumber(tok))
        .filter((n): n is number => n !== null);

      const qty = trailingNums[0] ?? 0;
      const rate = trailingNums.length >= 2 ? trailingNums[1] : 0;
      const amount = trailingNums.length >= 3 ? trailingNums[2] : null;

      let itemNo = '';
      let mrsCode = '';
      let descParts = cols.slice(0, unitIdx);

      if (descParts.length >= 2 && isLikelyItemNo(descParts[0])) {
        itemNo = descParts[0];
        descParts = descParts.slice(1);
        // Optional second code column (e.g. MRS Code "06-050")
        if (
          descParts.length >= 2 &&
          /^(?:[A-Z]{2,5}[-/])?\d{1,3}[-/]\d{1,4}[A-Z]?$/i.test(descParts[0])
        ) {
          mrsCode = descParts[0];
          descParts = descParts.slice(1);
        }
      }

      const description = descParts.join(' ').trim();
      if (description.length >= 3 && !SUMMARY_ROW_REGEX.test(description)) {
        return buildImportedItem({
          index,
          itemNo: itemNo || `${index + 1}.01`,
          chapter: activeChapter,
          category: '',
          mrsCode,
          description,
          unit: cols[unitIdx],
          quantity: qty,
          rate,
          amount,
          remarks: '',
        });
      }
    }
  }

  // Pattern B: single-space PDF line ending in "<unit> <qty> <rate> [amount]"
  const inlineMatch =
    /^([A-Za-z0-9.\-/()]{1,18})?\s+(.{4,}?)\s+(100\s*(?:cft|sft|m3|m³|m2|m²)|m3|m³|m2|m²|cum|sqm|cft|sft|rft|rm|lm|mtrs?|m|ft|km|kgs?|tonnes?|tons?|mt|nos?\.?|each|ea|pcs?|sets?|l\.?s\.?|lump\s*sum|job|bags?|ltrs?|days?|hrs?)\s+([0-9][0-9,]*(?:\.\d+)?)\s+(?:(?:pkr|rs\.?|\$)\s*)?([0-9][0-9,]*(?:\.\d+)?)(?:\s+(?:(?:pkr|rs\.?|\$)\s*)?([0-9][0-9,]*(?:\.\d+)?))?$/i.exec(
      trimmed
    );

  if (inlineMatch) {
    const maybeNo = inlineMatch[1]?.trim() ?? '';
    const descPart = inlineMatch[2].trim();
    const unitPart = inlineMatch[3].trim();
    const qty = parseBoqNumber(inlineMatch[4]) ?? 0;
    const rate = parseBoqNumber(inlineMatch[5]) ?? 0;
    const amount = inlineMatch[6] ? parseBoqNumber(inlineMatch[6]) : null;

    const itemNo = isLikelyItemNo(maybeNo) ? maybeNo : `${index + 1}.01`;
    const description = isLikelyItemNo(maybeNo) ? descPart : `${maybeNo} ${descPart}`.trim();

    if (description.length >= 3 && !SUMMARY_ROW_REGEX.test(description)) {
      return buildImportedItem({
        index,
        itemNo,
        chapter: activeChapter,
        category: '',
        mrsCode: '',
        description,
        unit: unitPart,
        quantity: qty,
        rate,
        amount,
        remarks: '',
      });
    }
  }

  return null;
}

/**
 * Parses positioned PDF text lines into BOQ line items.
 * Supports columnar PDF tables, inline BOQ lines, chapter headers, and wrapped descriptions.
 */
export function parseBoqPdfLines(lines: string[], fileName: string): ParsedBoqImportResult {
  const warnings: string[] = [];
  const cleanLines = lines.map((l) => l.trim()).filter(Boolean);

  if (cleanLines.length === 0) {
    return {
      format: 'pdf',
      fileName,
      items: [],
      warnings: [
        'No extractable text was found in this PDF. Scanned image-only PDFs require OCR or an Excel/CSV export.',
      ],
      summary: buildSummary([]),
    };
  }

  // Try both structured columnar parsing and line-by-line PDF parsing (which handles wrapped multi-line descriptions),
  // and return whichever extracts more valid BOQ items.
  let tabularCandidate: ParsedBoqImportResult | null = null;
  const splitRows = cleanLines.map((line) => line.split(/\t|\s{2,}/).map((c) => c.trim()));
  const headerDetected = detectHeaderRow(splitRows);
  if (headerDetected) {
    const attempt = parseBoqTabularRows(splitRows, fileName, 'excel');
    if (attempt.items.length > 0) {
      tabularCandidate = {
        ...attempt,
        format: 'pdf',
      };
    }
  }

  // Line-by-line civil BOQ PDF extraction with multi-line description merging
  const items: ImportedBoqItem[] = [];
  let activeChapter = 'Chapter 00 — General';
  let pendingPrefix = '';

  for (const line of cleanLines) {
    // Skip page footers/headers and column header lines
    if (
      /^page\s+\d+(?:\s+of\s+\d+)?$/i.test(line) ||
      /^(?:item\s*no|sr\.?\s*no|s\.?\s*no)\b.*\b(?:description|particulars)\b.*\b(?:unit|qty|rate|amount)\b/i.test(
        line
      )
    ) {
      pendingPrefix = '';
      continue;
    }

    if (SUMMARY_ROW_REGEX.test(line)) {
      pendingPrefix = '';
      continue;
    }

    if (isChapterHeading(line) && !tryParsePdfSingleLine(line, activeChapter, items.length)) {
      activeChapter = line;
      pendingPrefix = '';
      continue;
    }

    const directItem = tryParsePdfSingleLine(line, activeChapter, items.length);
    if (directItem) {
      if (pendingPrefix) {
        // Merge buffered description prefix if the line itself lacked an item number or had short text
        const combinedLine = `${pendingPrefix}  ${line}`;
        const merged = tryParsePdfSingleLine(combinedLine, activeChapter, items.length);
        items.push(merged ?? directItem);
        pendingPrefix = '';
      } else {
        items.push(directItem);
      }
      continue;
    }

    // Try combining buffered prefix + current line (for wrapped PDF BOQ descriptions)
    if (pendingPrefix) {
      const combined = tryParsePdfSingleLine(`${pendingPrefix} ${line}`, activeChapter, items.length);
      if (combined) {
        items.push(combined);
        pendingPrefix = '';
        continue;
      }
      // If current line starts a new item number, flush old buffer and start new buffer
      const firstToken = line.split(/\s+/)[0] ?? '';
      if (isLikelyItemNo(firstToken) && line.length > firstToken.length + 3) {
        pendingPrefix = line;
      } else if (pendingPrefix.length < 260) {
        pendingPrefix = `${pendingPrefix} ${line}`;
      }
    } else {
      const firstToken = line.split(/\s+/)[0] ?? '';
      if (isLikelyItemNo(firstToken) && line.length > firstToken.length + 3) {
        pendingPrefix = line;
      } else if (items.length > 0 && line.length >= 4 && !/^\d[\d,.\s]+$/.test(line)) {
        // Trailing wrapped description line for the previous item
        const prev = items[items.length - 1];
        if (prev.description.length < 240) {
          prev.description = `${prev.description} ${line}`.trim();
        }
      }
    }
  }

  if (tabularCandidate && tabularCandidate.items.length > items.length) {
    return tabularCandidate;
  }

  if (items.length === 0) {
    warnings.push(
      'No BOQ rows could be detected in this PDF. Verify that each line includes Item No, Description, Unit, Quantity, and Rate.'
    );
  }

  return {
    format: 'pdf',
    fileName,
    items,
    warnings,
    summary: buildSummary(items),
  };
}

export function buildSampleBoqCsvTemplate(): string {
  return [
    'Item No,Category,MRS Code,Description,Unit,Quantity,Rate,Remarks',
    '1.01,Earthwork,01-010,"Excavation in foundation trenches in ordinary soil up to 1.5m depth",m³,420,680,Foundation excavation',
    '2.01,Concrete,06-020,"Lean concrete 1:4:8 (PCC) under foundations including compaction",m³,65,14800,Blinding concrete',
    '2.02,Concrete,06-050,"Reinforced cement concrete M25 (1:1.5:3) in footings and plinth beams",m³,185,26500,Batching plant mix',
    '3.01,Reinforcement & Steel,NSI-STL-01,"Supply, cut, bend and fix deformed steel reinforcement Grade 60",MT,24.5,295000,ASTM A615 Grade 60',
    '4.01,Masonry & Finishes,NSI-FIN-02,"First class burnt clay brick masonry in 1:4 cement sand mortar",m³,140,18900,Superstructure walls',
  ].join('\n');
}
