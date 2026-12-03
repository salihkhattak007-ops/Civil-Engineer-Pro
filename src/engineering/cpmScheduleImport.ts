import type { TaskPriority, TaskStatus } from '../types/domain';

export type ScheduleImportFormat = 'p6-xer' | 'p6-xml' | 'excel' | 'csv' | 'pdf';

export interface ImportedCpmActivity {
  sourceId: string;
  activityCode: string;
  activityName: string;
  title: string;
  discipline: string;
  durationDays: number;
  startOffsetDays: number;
  dueDate?: string;
  plannedStartDate: string;
  plannedDurationDays: number;
  plannedFinishDate: string;
  actualStartDate: string;
  actualDurationDays: number;
  actualFinishDate: string;
  predecessorSourceIds: string[];
  progress: number;
  status: TaskStatus;
  priority: TaskPriority;
  plannedValue: number;
  actualCost: number;
}

export interface ParsedScheduleImportResult {
  format: ScheduleImportFormat;
  fileName: string;
  activities: ImportedCpmActivity[];
  warnings: string[];
  summary: {
    totalActivities: number;
    linkedRelationships: number;
    totalPlannedValue: number;
    projectStartDate?: string;
    projectFinishDate?: string;
    projectDurationDays: number;
  };
}

export const SCHEDULE_IMPORT_ACCEPTED_EXTENSIONS = '.pdf,.xer,.xml,.xlsx,.xls,.csv,.tsv';

const MS_PER_DAY = 86_400_000;

export function isoToUtcMs(iso: string | undefined): number | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt.getTime();
}

/**
 * Deterministically calculates Finish Date = Start Date + Duration (days).
 * Example: Start = '2026-04-01' + Duration = 10 days => Finish = '2026-04-11'.
 */
export function calculateFinishDateFromStartAndDuration(
  startIso: string | undefined,
  durationDays: number | undefined
): string {
  const startMs = isoToUtcMs(startIso);
  if (startMs === null) return '';
  const days = Math.max(0, Math.round(Number(durationDays ?? 0) || 0));
  return new Date(startMs + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Deterministically calculates Duration (days) between two ISO dates.
 */
export function calculateDurationDaysBetweenDates(
  startIso: string | undefined,
  finishIso: string | undefined,
  minDays = 1
): number | null {
  const sMs = isoToUtcMs(startIso);
  const fMs = isoToUtcMs(finishIso);
  if (sMs === null || fMs === null || fMs < sMs) return null;
  return Math.max(minDays, Math.round((fMs - sMs) / MS_PER_DAY));
}

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Parses dates from ISO (YYYY-MM-DD), slash/dash/dot (DD/MM/YYYY, MM/DD/YYYY, DD-MM-YYYY, DD.MM.YYYY),
 * Primavera P6 named months (15-Mar-26, 15-Mar-2026, 15-Mar-26 A, 15-Mar-26A, 15-Mar-26*, Mar 15, 2026),
 * or Excel serial day numbers (25000..80000).
 */
export function parseFlexibleDateIso(raw: unknown): string | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }

  // Excel serial date (days since 1899-12-30)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 80000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * MS_PER_DAY;
    return new Date(utcMs).toISOString().slice(0, 10);
  }

  let str = String(raw).trim();
  if (!str || /^(-|—|n\/a|none|null|tbd)$/i.test(str)) return undefined;

  // Strip leading weekday name (e.g. "Mon 01-Apr-26" or "Wed, 2026-04-01")
  str = str.replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[,\s]+/i, '').trim();

  // Strip trailing time and Primavera P6 actual/constraint suffixes ("01-Apr-26 A", "01-Apr-26A", "15-May-26*", "2026-04-01 08:00 AM")
  str = str
    .replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?/i, '')
    .replace(/\s*[Aa]\s*\*?$/, '')
    .replace(/\*+$/, '')
    .trim();

  // Numeric string representing an Excel serial date ONLY if 5 digits in 35000..65000
  if (/^\d{5}(?:\.\d+)?$/.test(str)) {
    const serial = Number(str);
    if (serial >= 35000 && serial <= 65000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.round(serial) * MS_PER_DAY;
      return new Date(utcMs).toISOString().slice(0, 10);
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const isoMatch = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:\b|T|\s|$)/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 1970 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD-MMM-YY or DD-MMM-YYYY or DD MMM YYYY (e.g. 15-Mar-26, 01 Apr 2026, 01/Apr/26)
  const namedMatch =
    /^(\d{1,2})[-/\s.](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[A-Za-z]*[-/\s.,]+(\d{2,4})$/i.exec(
      str
    );
  if (namedMatch) {
    const d = Number(namedMatch[1]);
    const m = MONTH_NAME_TO_NUMBER[namedMatch[2].toLowerCase()];
    let y = Number(namedMatch[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    if (m && y >= 1970 && y <= 2100 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // MMM DD, YYYY or MMM-DD-YY (e.g. Apr 01, 2026, Apr-01-26)
  const monthFirstNamed =
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[A-Za-z]*[-/\s.]+(\d{1,2})[,\s-/.]+(\d{2,4})$/i.exec(
      str
    );
  if (monthFirstNamed) {
    const m = MONTH_NAME_TO_NUMBER[monthFirstNamed[1].toLowerCase()];
    const d = Number(monthFirstNamed[2]);
    let y = Number(monthFirstNamed[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    if (m && y >= 1970 && y <= 2100 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY or DD.MM.YYYY or DD-MM-YYYY
  const slashMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(str);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    if (y >= 1970 && y <= 2100) {
      const isDayFirst = a > 12;
      const m = isDayFirst ? b : a;
      const d = isDayFirst ? a : b;
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
  }

  return undefined;
}

/**
 * Returns true if the input string is a date token (never an activity code, activity name, or duration).
 */
export function isDateLikeString(raw: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  if (raw instanceof Date) return !Number.isNaN(raw.getTime());
  if (typeof raw === 'number') return false;
  const s = String(raw).trim();
  if (!s) return false;
  if (/^\d{1,4}$/.test(s)) return false; // pure small integer is not a date string
  return Boolean(parseFlexibleDateIso(s));
}

/**
 * Strictly parses a duration cell into integer days, returning null if the cell is actually
 * a date, percentage, activity code, or currency value.
 */
export function tryParseDurationDays(
  raw: unknown,
  defaultHoursPerDay = 8,
  allowZero = false
): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const minVal = allowZero ? 0 : 1;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || raw > 3650) return null;
    if (!allowZero && raw === 0) return 0;
    return Math.max(minVal, Math.round(raw));
  }

  let str = String(raw).trim();
  if (!str || /^(-|—|n\/a|none|null)$/i.test(str)) return null;

  // Reject percentages (e.g. "50%")
  if (str.includes('%')) return null;

  // Reject date strings (e.g. "2026-04-01", "15-Mar-26", "01/04/2026", "01-Apr-26A")
  if (isDateLikeString(str)) return null;

  // Strip P6 milestone/baseline asterisk suffix like "10d*" or "10.0*"
  str = str.replace(/\*+$/, '').trim();

  // ISO-8601 duration e.g. PT80H0M0S or P10D
  const isoDayMatch = /^P(\d+(?:\.\d+)?)D$/i.exec(str);
  if (isoDayMatch) {
    const val = Math.round(Number(isoDayMatch[1]));
    return val <= 3650 ? Math.max(minVal, val) : null;
  }
  const isoHrMatch = /^PT(\d+(?:\.\d+)?)H(?:\d+M)?(?:\d+(?:\.\d+)?S)?$/i.exec(str);
  if (isoHrMatch) {
    const val = Math.round(Number(isoHrMatch[1]) / defaultHoursPerDay);
    return val <= 3650 ? Math.max(minVal, val) : null;
  }

  // Compound P6 duration e.g. "10d 0h" or "5 days 4 hrs"
  const compoundMatch =
    /^(\d+(?:\.\d+)?)\s*(?:d|day|days)\s+(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)$/i.exec(str);
  if (compoundMatch) {
    const days = Number(compoundMatch[1]) + Number(compoundMatch[2]) / defaultHoursPerDay;
    return days <= 3650 ? Math.max(minVal, Math.round(days)) : null;
  }

  // Hours e.g. "80h", "96 hrs", "40 hours"
  const hrMatch = /^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)$/i.exec(str);
  if (hrMatch) {
    const val = Math.round(Number(hrMatch[1]) / defaultHoursPerDay);
    return val <= 3650 ? Math.max(minVal, val) : null;
  }

  // Weeks e.g. "2w", "3 wks", "4 weeks"
  const wkMatch = /^(\d+(?:\.\d+)?)\s*(?:w|wk|wks|weeks?)$/i.exec(str);
  if (wkMatch) {
    const val = Math.round(Number(wkMatch[1]) * 7);
    return val <= 3650 ? Math.max(minVal, val) : null;
  }

  // Months e.g. "2 mos", "3 months"
  const moMatch = /^(\d+(?:\.\d+)?)\s*(?:mo|mos|month|months)$/i.exec(str);
  if (moMatch) {
    const val = Math.round(Number(moMatch[1]) * 30);
    return val <= 3650 ? Math.max(minVal, val) : null;
  }

  // Days or bare number e.g. "10", "10.0", "10d", "10 days", "10 calendar days", "10 working days"
  const dayMatch =
    /^(\d+(?:\.\d+)?)\s*(?:d|day|days|cal(?:endar)?\s*days?|work(?:ing)?\s*days?)?$/i.exec(str);
  if (dayMatch) {
    const n = Number(dayMatch[1]);
    if (!Number.isFinite(n) || n < 0 || n > 3650) return null;
    if (n === 0) return allowZero ? 0 : 0;
    return Math.max(minVal, Math.round(n));
  }

  return null;
}

function parseDurationDays(raw: unknown, defaultHoursPerDay = 8, allowZero = false): number {
  const parsed = tryParseDurationDays(raw, defaultHoursPerDay, allowZero);
  if (parsed !== null) {
    if (parsed === 0 && !allowZero) return 1;
    return parsed;
  }
  return allowZero ? 0 : 5;
}

/**
 * Checks whether a token looks like a valid short Activity Code (e.g. A1010, P6-1010, T-1, 1.1.2, 1010)
 * and NOT a date, small bare duration integer (1..999), percentage, or multi-word activity name.
 */
export function isLikelyActivityCode(raw: unknown, allowShortBareNumber = false): boolean {
  if (raw === null || raw === undefined) return false;
  const s = String(raw).trim();
  if (!s || s.length > 22) return false;
  if (isDateLikeString(s)) return false;
  if (s.includes('%')) return false;
  // Reject anything that looks like DD-MMM or MMM-DD date fragment
  if (
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(s) &&
    /\d/.test(s)
  ) {
    return false;
  }
  // Must not be a duration with unit suffix like "10d", "14 days", "80h", "2 wks"
  if (/^\d+(?:\.\d+)?\s*(?:d|day|days|h|hr|hrs|hours?|w|wk|wks|weeks?)\*?$/i.test(s)) {
    return false;
  }
  // Must not contain spaces (activity codes are single tokens like A1010, P6-1010, ACT_01, 1.2.1)
  if (/\s/.test(s)) return false;

  // Bare integers: 1..999 are almost always durations/percentages/row numbers unless explicitly allowed
  if (/^\d+$/.test(s)) {
    return allowShortBareNumber ? s.length <= 6 : s.length >= 4 && s.length <= 6;
  }

  // Dotted WBS / activity code like "1.1", "1.2.3" (must not be a decimal duration like "10.0")
  if (/^\d+(?:\.\d+)+$/.test(s)) {
    if (/^\d+\.0+$/.test(s)) return false;
    return true;
  }

  // Alphanumeric code containing at least one letter AND at least one digit (or hyphen/underscore code)
  return /^(?:[A-Za-z]{1,8}[-_.]?\d{1,8}(?:[-_.]?[A-Za-z0-9]{1,8})*|[A-Za-z0-9]{1,6}(?:[-_.][A-Za-z0-9]{1,8})+)$/.test(
    s
  );
}

/**
 * Checks whether a token looks like a descriptive Activity Name (has letters, not a date, not a pure code/number/status).
 */
export function isLikelyActivityName(raw: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  const s = String(raw).trim();
  if (s.length < 2) return false;
  if (isDateLikeString(s)) return false;
  if (tryParseDurationDays(s, 8, true) !== null) return false;
  if (/^\d+(?:\.\d+)?\s*%$/.test(s)) return false;
  if (
    /^(completed|complete|in progress|active|pending|not started|delayed|review|critical|high|medium|low|tk_complete|tk_active|tk_notstart)$/i.test(
      s
    )
  ) {
    return false;
  }
  // Contains at least 2 letters and isn't just a short single-token activity code
  const letterCount = (s.match(/[A-Za-z]/g) ?? []).length;
  if (letterCount < 2) return false;
  if (!/\s/.test(s) && isLikelyActivityCode(s, true) && /\d/.test(s)) return false;
  return true;
}

/**
 * Extracts Activity Code and Activity Name from a combined title or code+name pair.
 * Self-heals when:
 * - rawCode contains a Date (discards date from code)
 * - rawCode contains "CODE + Activity Name" merged together (splits them)
 * - rawCode and rawTitle are swapped (rawCode is Activity Name and rawTitle is Activity Code)
 * - rawCode is actually an Activity Name and rawTitle is a Date or Duration
 */
export function splitActivityCodeAndName(
  rawCode: string | undefined,
  rawTitle: string | undefined,
  fallbackIndex = 1
): { activityCode: string; activityName: string; combinedTitle: string } {
  const defaultCode = `A${1000 + fallbackIndex * 10}`;
  let codeCandidate = (rawCode ?? '').trim();
  let titleCandidate = (rawTitle ?? '').trim();

  // 1. Never allow a date or percentage or duration-with-unit as activityCode
  if (
    codeCandidate &&
    (isDateLikeString(codeCandidate) ||
      codeCandidate.includes('%') ||
      /^\d+(?:\.\d+)?\s*(?:d|day|days|h|hr|hrs|hours?|w|wk|wks|weeks?)\*?$/i.test(codeCandidate))
  ) {
    codeCandidate = '';
  }

  // 2. Never allow a date or pure number/duration/percentage as activityName
  if (
    titleCandidate &&
    (isDateLikeString(titleCandidate) ||
      titleCandidate.includes('%') ||
      tryParseDurationDays(titleCandidate, 8, true) !== null)
  ) {
    titleCandidate = '';
  }

  // 3. Check if codeCandidate contains BOTH a leading code and an activity name (e.g. "A1010 Site Mobilization" or "A1010 100mm Lean Concrete")
  const mergedInCode =
    /^([A-Za-z]{1,8}[-_.]?\d{1,8}(?:[-_.]?[A-Za-z0-9]{1,6})*|\d{1,4}(?:\.\d{1,4})+|\d{3,6})\s*(?:[—–:|-]\s*|\s+)(.+)$/.exec(
      codeCandidate
    );
  if (
    mergedInCode &&
    !isDateLikeString(mergedInCode[1]) &&
    isLikelyActivityName(mergedInCode[2])
  ) {
    const extractedCode = mergedInCode[1].trim();
    const extractedName = mergedInCode[2].trim();
    codeCandidate = extractedCode;
    if (!titleCandidate || titleCandidate === extractedCode) {
      titleCandidate = extractedName;
    } else if (!titleCandidate.toLowerCase().includes(extractedName.toLowerCase())) {
      titleCandidate = `${extractedName} ${titleCandidate}`.trim();
    }
  }

  // 4. Check if codeCandidate is actually an Activity Name (no code format, has letters)
  if (
    codeCandidate &&
    !isLikelyActivityCode(codeCandidate, true) &&
    isLikelyActivityName(codeCandidate)
  ) {
    if (isLikelyActivityCode(titleCandidate, true)) {
      // Swapped columns: rawCode had the Name and rawTitle had the Code
      const tmp = codeCandidate;
      codeCandidate = titleCandidate;
      titleCandidate = tmp;
    } else if (!titleCandidate) {
      titleCandidate = codeCandidate;
      codeCandidate = '';
    }
  }

  // 5. Check if titleCandidate starts with an embedded Activity Code prefix (e.g. "A1010 — Pier Excavation" or "A1010 Pier Excavation")
  const embeddedMatch =
    /^([A-Za-z]{1,8}[-_.]?\d{1,8}(?:[-_.]?[A-Za-z0-9]{1,6})*|\d{1,4}(?:\.\d{1,4})+)\s*(?:[—–:|-]\s*|\s+)(.+)$/.exec(
      titleCandidate
    );
  if (
    embeddedMatch &&
    !isDateLikeString(embeddedMatch[1]) &&
    isLikelyActivityCode(embeddedMatch[1], false) &&
    isLikelyActivityName(embeddedMatch[2])
  ) {
    if (!codeCandidate || codeCandidate.toUpperCase() === embeddedMatch[1].trim().toUpperCase()) {
      codeCandidate = embeddedMatch[1].trim();
      titleCandidate = embeddedMatch[2].trim();
    }
  }

  if (codeCandidate) {
    const escaped = codeCandidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRe = new RegExp(`^${escaped}\\s*(?:[—–:|-]\\s*|\\s+)`, 'i');
    const strippedTitle = titleCandidate.replace(prefixRe, '').trim();
    const finalName = strippedTitle || titleCandidate || `Activity ${codeCandidate}`;
    return {
      activityCode: codeCandidate,
      activityName: finalName,
      combinedTitle: finalName,
    };
  }

  const finalName = titleCandidate || `Activity ${defaultCode}`;
  return {
    activityCode: defaultCode,
    activityName: finalName,
    combinedTitle: finalName,
  };
}

export function computeScheduleEnvelope(activities: ImportedCpmActivity[]): {
  projectStartDate?: string;
  projectFinishDate?: string;
  projectDurationDays: number;
} {
  const startTimes: number[] = [];
  const finishTimes: number[] = [];

  for (const a of activities) {
    const pStart = isoToUtcMs(a.plannedStartDate);
    const pFinish = isoToUtcMs(
      a.plannedFinishDate ||
        calculateFinishDateFromStartAndDuration(a.plannedStartDate, a.plannedDurationDays)
    );
    const aStart = isoToUtcMs(a.actualStartDate);
    const aFinish = isoToUtcMs(
      a.actualFinishDate ||
        (a.actualStartDate && a.actualDurationDays > 0
          ? calculateFinishDateFromStartAndDuration(a.actualStartDate, a.actualDurationDays)
          : '')
    );

    if (pStart !== null) startTimes.push(pStart);
    if (aStart !== null) startTimes.push(aStart);
    if (pFinish !== null) finishTimes.push(pFinish);
    if (aFinish !== null) finishTimes.push(aFinish);
  }

  if (startTimes.length === 0) {
    const maxEndDay = activities.reduce(
      (max, a) =>
        Math.max(max, (a.startOffsetDays || 0) + (a.plannedDurationDays || a.durationDays || 1)),
      0
    );
    return {
      projectDurationDays: maxEndDay,
    };
  }

  const minStartMs = Math.min(...startTimes);
  const maxFinishMs = finishTimes.length > 0 ? Math.max(...finishTimes) : minStartMs;
  return {
    projectStartDate: new Date(minStartMs).toISOString().slice(0, 10),
    projectFinishDate: new Date(maxFinishMs).toISOString().slice(0, 10),
    projectDurationDays: Math.max(1, Math.round((maxFinishMs - minStartMs) / MS_PER_DAY)),
  };
}

function summarizeActivities(
  activities: ImportedCpmActivity[]
): ParsedScheduleImportResult['summary'] {
  const env = computeScheduleEnvelope(activities);
  return {
    totalActivities: activities.length,
    linkedRelationships: activities.reduce((sum, a) => sum + a.predecessorSourceIds.length, 0),
    totalPlannedValue: Math.round(activities.reduce((sum, a) => sum + (a.plannedValue || 0), 0)),
    projectStartDate: env.projectStartDate,
    projectFinishDate: env.projectFinishDate,
    projectDurationDays: env.projectDurationDays,
  };
}

function clampProgress(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const str = String(raw).trim();
  if (isDateLikeString(str)) return 0;
  const hasPct = str.includes('%');
  const cleaned = str.replace(/[%,\s]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return 0;
  // Excel stores percentages like 0.65 when formatted as % without literal '%' in raw mode
  if (!hasPct && n > 0 && n <= 1 && str.includes('.')) {
    return Math.round(n * 100);
  }
  return Math.min(100, Math.max(0, Math.round(n)));
}

function parseCurrencyNumber(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  const str = String(raw).trim();
  if (isDateLikeString(str)) return 0;
  const cleaned = str.replace(/[^0-9.-]/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function parsePredecessorList(raw: unknown): string[] {
  if (raw === null || raw === undefined || raw === '') return [];
  const str = String(raw).trim();
  if (!str || /^(-|none|n\/a|—)$/i.test(str)) return [];
  if (isDateLikeString(str)) return [];
  return Array.from(
    new Set(
      str
        .split(/[,;|\s]+/)
        .map((token) =>
          token
            .trim()
            .replace(/(?:FS|SS|FF|SF)(?:[+-]\d+[dwmh]?)?$/i, '')
            .replace(/^#/, '')
            .trim()
        )
        .filter(
          (token) =>
            token.length > 0 &&
            !/^(none|n\/a|-)$/i.test(token) &&
            !isDateLikeString(token) &&
            !token.includes('%')
        )
    )
  ).slice(0, 10);
}

function inferStatus(rawStatus: unknown, progress: number): TaskStatus {
  const s = String(rawStatus ?? '').trim().toLowerCase();
  if (s === 'tk_complete' || s.includes('complete') || s === 'done' || progress >= 100) {
    return 'Completed';
  }
  if (s.includes('delay') || s.includes('late') || s.includes('behind')) {
    return 'Delayed';
  }
  if (s.includes('review')) {
    return 'Review';
  }
  if (
    s === 'tk_active' ||
    s.includes('progress') ||
    s.includes('active') ||
    s.includes('started') ||
    progress > 0
  ) {
    return 'In Progress';
  }
  return 'Pending';
}

function inferPriority(rawPriority: unknown): TaskPriority {
  const s = String(rawPriority ?? '').trim().toLowerCase();
  if (s.includes('crit') || s === '1' || s === 'top') return 'Critical';
  if (s.includes('high') || s === '2') return 'High';
  if (s.includes('low') || s === '4') return 'Low';
  return 'Medium';
}

function resolvePlannedAndActualSchedule(params: {
  plannedStartIso?: string;
  plannedFinishIso?: string;
  plannedDurationRaw?: number;
  actualStartIso?: string;
  actualFinishIso?: string;
  actualDurationRaw?: number;
  progress: number;
  fallbackBaseDateIso: string;
  fallbackOffsetDays: number;
}): {
  plannedStartDate: string;
  plannedDurationDays: number;
  plannedFinishDate: string;
  actualStartDate: string;
  actualDurationDays: number;
  actualFinishDate: string;
} {
  const plannedStartDate =
    params.plannedStartIso ||
    calculateFinishDateFromStartAndDuration(params.fallbackBaseDateIso, params.fallbackOffsetDays) ||
    '2026-04-01';

  let plannedDurationDays =
    params.plannedDurationRaw && params.plannedDurationRaw > 0 ? params.plannedDurationRaw : 0;
  if (plannedDurationDays <= 0) {
    plannedDurationDays =
      calculateDurationDaysBetweenDates(plannedStartDate, params.plannedFinishIso, 1) ?? 5;
  }

  // Planned Finish is deterministically calculated from Planned Start + Planned Duration
  const plannedFinishDate = calculateFinishDateFromStartAndDuration(
    plannedStartDate,
    plannedDurationDays
  );

  // Actual Start & Actual Duration -> Actual Finish = Actual Start + Actual Duration
  let actualStartDate = params.actualStartIso || '';
  let actualDurationDays =
    params.actualDurationRaw !== undefined && params.actualDurationRaw > 0
      ? params.actualDurationRaw
      : 0;

  if (!actualStartDate && params.progress > 0) {
    actualStartDate = plannedStartDate;
  }

  if (actualStartDate) {
    if (actualDurationDays <= 0 && params.actualFinishIso) {
      actualDurationDays =
        calculateDurationDaysBetweenDates(actualStartDate, params.actualFinishIso, 1) ?? 0;
    }
    if (actualDurationDays <= 0 && params.progress > 0) {
      actualDurationDays = Math.max(1, Math.round((plannedDurationDays * params.progress) / 100));
    }
  } else {
    actualDurationDays = 0;
  }

  const actualFinishDate =
    actualStartDate && actualDurationDays > 0
      ? calculateFinishDateFromStartAndDuration(actualStartDate, actualDurationDays)
      : '';

  return {
    plannedStartDate,
    plannedDurationDays,
    plannedFinishDate,
    actualStartDate,
    actualDurationDays,
    actualFinishDate,
  };
}

/**
 * Parses Oracle Primavera P6 .xer export files.
 * Reads %T TASK, %T TASKPRED, %T PROJWBS, and %T CALENDAR tables with tab-separated %F headers and %R rows.
 */
export function parsePrimaveraP6Xer(
  content: string,
  fileName = 'schedule.xer'
): ParsedScheduleImportResult {
  const warnings: string[] = [];
  const lines = content.split(/\r?\n/);

  let currentTable = '';
  let currentFields: string[] = [];
  const tables: Record<string, Record<string, string>[]> = {};

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    if (rawLine.startsWith('%T\t')) {
      currentTable = rawLine.slice(3).trim().toUpperCase();
      currentFields = [];
      if (!tables[currentTable]) tables[currentTable] = [];
      continue;
    }
    if (rawLine.startsWith('%F\t')) {
      currentFields = rawLine
        .slice(3)
        .split('\t')
        .map((f) => f.trim().toLowerCase());
      continue;
    }
    if (rawLine.startsWith('%R\t') && currentTable && currentFields.length > 0) {
      const values = rawLine.slice(3).split('\t');
      const row: Record<string, string> = {};
      for (let i = 0; i < currentFields.length; i++) {
        row[currentFields[i]] = (values[i] ?? '').trim();
      }
      tables[currentTable].push(row);
    }
  }

  const wbsRows = tables['PROJWBS'] ?? [];
  const wbsById = new Map<string, string>();
  for (const w of wbsRows) {
    if (w['wbs_id'] && w['wbs_name']) {
      wbsById.set(w['wbs_id'], w['wbs_name']);
    }
  }

  const calendarHoursById = new Map<string, number>();
  for (const c of tables['CALENDAR'] ?? []) {
    const calId = c['clndr_id'];
    const dayHr = Number(c['day_hr_cnt'] || 8);
    if (calId && Number.isFinite(dayHr) && dayHr > 0 && dayHr <= 24) {
      calendarHoursById.set(calId, dayHr);
    }
  }

  const taskRows = tables['TASK'] ?? [];
  if (taskRows.length === 0) {
    warnings.push('No %T TASK table entries were found in this Primavera P6 .xer file.');
    return {
      format: 'p6-xer',
      fileName,
      activities: [],
      warnings,
      summary: summarizeActivities([]),
    };
  }

  const taskCodeByInternalId = new Map<string, string>();
  for (const r of taskRows) {
    const internalId = r['task_id'] || r['task_code'];
    const code = r['task_code'] || r['task_id'];
    if (internalId && code) {
      taskCodeByInternalId.set(internalId, code);
    }
  }

  const predsByInternalTaskId = new Map<string, string[]>();
  for (const p of tables['TASKPRED'] ?? []) {
    const succ = p['task_id'];
    const pred = p['pred_task_id'];
    if (!succ || !pred || succ === pred) continue;
    const predCode = taskCodeByInternalId.get(pred) ?? pred;
    const list = predsByInternalTaskId.get(succ) ?? [];
    if (!list.includes(predCode)) list.push(predCode);
    predsByInternalTaskId.set(succ, list);
  }

  const startMsList: number[] = [];
  for (const r of taskRows) {
    const iso = parseFlexibleDateIso(
      r['target_start_date'] || r['early_start_date'] || r['act_start_date']
    );
    const ms = isoToUtcMs(iso);
    if (ms !== null) startMsList.push(ms);
  }
  const minStartMs = startMsList.length > 0 ? Math.min(...startMsList) : Date.UTC(2026, 3, 1);
  const baseDateIso = new Date(minStartMs).toISOString().slice(0, 10);

  const activities: ImportedCpmActivity[] = [];
  let runningOffsetDays = 0;

  for (let i = 0; i < taskRows.length; i++) {
    const r = taskRows[i];
    const internalId = r['task_id'] || `P6-${i + 1}`;
    const sourceId = r['task_code'] || internalId;
    const rawName = r['task_name'] || `P6 Activity ${sourceId}`;
    const { activityCode, activityName } = splitActivityCodeAndName(sourceId, rawName, i + 1);
    const hrsPerDay = calendarHoursById.get(r['clndr_id'] ?? '') ?? 8;

    const hoursRaw = Number(
      r['target_drtn_hr_cnt'] || r['orig_drtn_hr_cnt'] || r['remain_drtn_hr_cnt'] || 0
    );
    const plannedDurationRaw =
      Number.isFinite(hoursRaw) && hoursRaw > 0
        ? Math.max(1, Math.round(hoursRaw / hrsPerDay))
        : 0;

    const actHoursRaw = Number(r['act_drtn_hr_cnt'] || r['act_work_qty'] || 0);
    const actualDurationRaw =
      Number.isFinite(actHoursRaw) && actHoursRaw > 0
        ? Math.max(1, Math.round(actHoursRaw / hrsPerDay))
        : 0;

    const plannedStartIso = parseFlexibleDateIso(
      r['target_start_date'] || r['early_start_date'] || r['act_start_date']
    );
    const plannedFinishIso = parseFlexibleDateIso(
      r['target_end_date'] || r['early_end_date'] || r['act_end_date']
    );
    const actualStartIso = parseFlexibleDateIso(r['act_start_date']);
    const actualFinishIso = parseFlexibleDateIso(r['act_end_date']);
    const progress = clampProgress(r['phys_complete_pct'] || r['drtn_complete_pct'] || 0);

    const resolved = resolvePlannedAndActualSchedule({
      plannedStartIso,
      plannedFinishIso,
      plannedDurationRaw,
      actualStartIso,
      actualFinishIso,
      actualDurationRaw,
      progress,
      fallbackBaseDateIso: baseDateIso,
      fallbackOffsetDays: runningOffsetDays,
    });

    const pStartMs = isoToUtcMs(resolved.plannedStartDate);
    const startOffsetDays =
      pStartMs !== null
        ? Math.max(0, Math.round((pStartMs - minStartMs) / MS_PER_DAY))
        : runningOffsetDays;
    runningOffsetDays = startOffsetDays + resolved.plannedDurationDays;

    const status = inferStatus(r['status_code'], progress);
    const discipline = wbsById.get(r['wbs_id'] ?? '') || 'Primavera P6 Import';
    const plannedValue = parseCurrencyNumber(r['target_cost'] || r['target_work_qty'] || 0);
    const actualCost = parseCurrencyNumber(r['act_reg_cost'] || r['act_cost'] || 0);

    activities.push({
      sourceId: activityCode,
      activityCode,
      activityName,
      title: activityName,
      discipline,
      durationDays: resolved.plannedDurationDays,
      startOffsetDays,
      dueDate: resolved.plannedFinishDate,
      plannedStartDate: resolved.plannedStartDate,
      plannedDurationDays: resolved.plannedDurationDays,
      plannedFinishDate: resolved.plannedFinishDate,
      actualStartDate: resolved.actualStartDate,
      actualDurationDays: resolved.actualDurationDays,
      actualFinishDate: resolved.actualFinishDate,
      predecessorSourceIds: predsByInternalTaskId.get(internalId) ?? [],
      progress,
      status,
      priority: inferPriority(
        r['priority_type'] || (r['total_float_hr_cnt'] === '0' ? 'Critical' : 'Medium')
      ),
      plannedValue,
      actualCost,
    });
  }

  return {
    format: 'p6-xer',
    fileName,
    activities,
    warnings,
    summary: summarizeActivities(activities),
  };
}

function extractXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(block);
  if (!m) return '';
  return m[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
}

/**
 * Parses Primavera P6 XML (<Activity> + <Relationship>) and Microsoft Project XML (<Task> + <PredecessorLink>).
 */
export function parsePrimaveraP6OrMspXml(
  content: string,
  fileName = 'schedule.xml'
): ParsedScheduleImportResult {
  const warnings: string[] = [];
  const activities: ImportedCpmActivity[] = [];

  const p6ActivityMatches = content.match(/<Activity\b[^>]*>[\s\S]*?<\/Activity>/gi) ?? [];
  if (p6ActivityMatches.length > 0) {
    const objIdToCode = new Map<string, string>();
    const rawItems: Array<{
      objId: string;
      activityCode: string;
      activityName: string;
      discipline: string;
      plannedDurationRaw: number;
      plannedStartIso?: string;
      plannedFinishIso?: string;
      actualStartIso?: string;
      actualFinishIso?: string;
      actualDurationRaw: number;
      progress: number;
      status: TaskStatus;
      plannedValue: number;
      actualCost: number;
    }> = [];

    for (let i = 0; i < p6ActivityMatches.length; i++) {
      const blk = p6ActivityMatches[i];
      const objId = extractXmlTag(blk, 'ObjectId') || String(i + 1);
      const rawCode = extractXmlTag(blk, 'Id') || `ACT-${i + 1}`;
      const rawName = extractXmlTag(blk, 'Name') || `Activity ${rawCode}`;
      const { activityCode, activityName } = splitActivityCodeAndName(rawCode, rawName, i + 1);
      objIdToCode.set(objId, activityCode);

      const plannedDurHrs = Number(
        extractXmlTag(blk, 'PlannedDuration') ||
          extractXmlTag(blk, 'OriginalDuration') ||
          extractXmlTag(blk, 'AtCompletionDuration') ||
          0
      );
      const plannedDurationRaw =
        Number.isFinite(plannedDurHrs) && plannedDurHrs > 0
          ? Math.max(1, Math.round(plannedDurHrs / 8))
          : 0;
      const actualDurHrs = Number(extractXmlTag(blk, 'ActualDuration') || 0);
      const actualDurationRaw =
        Number.isFinite(actualDurHrs) && actualDurHrs > 0
          ? Math.max(1, Math.round(actualDurHrs / 8))
          : 0;

      const plannedStartIso = parseFlexibleDateIso(
        extractXmlTag(blk, 'PlannedStartDate') || extractXmlTag(blk, 'StartDate')
      );
      const plannedFinishIso = parseFlexibleDateIso(
        extractXmlTag(blk, 'PlannedFinishDate') || extractXmlTag(blk, 'FinishDate')
      );
      const actualStartIso = parseFlexibleDateIso(extractXmlTag(blk, 'ActualStartDate'));
      const actualFinishIso = parseFlexibleDateIso(extractXmlTag(blk, 'ActualFinishDate'));

      const progress = clampProgress(
        extractXmlTag(blk, 'PercentComplete') || extractXmlTag(blk, 'PhysicalPercentComplete')
      );
      const status = inferStatus(extractXmlTag(blk, 'Status'), progress);

      rawItems.push({
        objId,
        activityCode,
        activityName,
        discipline: extractXmlTag(blk, 'WBSName') || 'Primavera P6 XML',
        plannedDurationRaw,
        plannedStartIso,
        plannedFinishIso,
        actualStartIso,
        actualFinishIso,
        actualDurationRaw,
        progress,
        status,
        plannedValue: parseCurrencyNumber(extractXmlTag(blk, 'PlannedTotalCost')),
        actualCost: parseCurrencyNumber(extractXmlTag(blk, 'ActualTotalCost')),
      });
    }

    const relMatches = content.match(/<Relationship\b[^>]*>[\s\S]*?<\/Relationship>/gi) ?? [];
    const predsByObjId = new Map<string, string[]>();
    for (const rel of relMatches) {
      const predObj =
        extractXmlTag(rel, 'PredecessorActivityObjectId') ||
        extractXmlTag(rel, 'PredecessorObjectId');
      const succObj =
        extractXmlTag(rel, 'SuccessorActivityObjectId') || extractXmlTag(rel, 'SuccessorObjectId');
      if (!predObj || !succObj || predObj === succObj) continue;
      const predCode = objIdToCode.get(predObj) ?? predObj;
      const list = predsByObjId.get(succObj) ?? [];
      if (!list.includes(predCode)) list.push(predCode);
      predsByObjId.set(succObj, list);
    }

    const startTimes = rawItems
      .map((x) => isoToUtcMs(x.plannedStartIso))
      .filter((v): v is number => v !== null);
    const minStart = startTimes.length > 0 ? Math.min(...startTimes) : Date.UTC(2026, 3, 1);
    const baseDateIso = new Date(minStart).toISOString().slice(0, 10);
    let runningOffset = 0;

    for (const item of rawItems) {
      const resolved = resolvePlannedAndActualSchedule({
        plannedStartIso: item.plannedStartIso,
        plannedFinishIso: item.plannedFinishIso,
        plannedDurationRaw: item.plannedDurationRaw,
        actualStartIso: item.actualStartIso,
        actualFinishIso: item.actualFinishIso,
        actualDurationRaw: item.actualDurationRaw,
        progress: item.progress,
        fallbackBaseDateIso: baseDateIso,
        fallbackOffsetDays: runningOffset,
      });

      const ms = isoToUtcMs(resolved.plannedStartDate);
      const startOffsetDays =
        ms !== null ? Math.max(0, Math.round((ms - minStart) / MS_PER_DAY)) : runningOffset;
      runningOffset = startOffsetDays + resolved.plannedDurationDays;

      activities.push({
        sourceId: item.activityCode,
        activityCode: item.activityCode,
        activityName: item.activityName,
        title: item.activityName,
        discipline: item.discipline,
        durationDays: resolved.plannedDurationDays,
        startOffsetDays,
        dueDate: resolved.plannedFinishDate,
        plannedStartDate: resolved.plannedStartDate,
        plannedDurationDays: resolved.plannedDurationDays,
        plannedFinishDate: resolved.plannedFinishDate,
        actualStartDate: resolved.actualStartDate,
        actualDurationDays: resolved.actualDurationDays,
        actualFinishDate: resolved.actualFinishDate,
        predecessorSourceIds: predsByObjId.get(item.objId) ?? [],
        progress: item.progress,
        status: item.status,
        priority: 'High',
        plannedValue: item.plannedValue,
        actualCost: item.actualCost,
      });
    }

    return {
      format: 'p6-xml',
      fileName,
      activities,
      warnings,
      summary: summarizeActivities(activities),
    };
  }

  // Fallback: Microsoft Project XML (<Task> + <PredecessorLink>)
  const taskMatches = content.match(/<Task\b[^>]*>[\s\S]*?<\/Task>/gi) ?? [];
  const rawTasks: Array<{
    uid: string;
    code: string;
    name: string;
    plannedDurationRaw: number;
    plannedStartIso?: string;
    plannedFinishIso?: string;
    actualStartIso?: string;
    actualFinishIso?: string;
    actualDurationRaw: number;
    progress: number;
    preds: string[];
    plannedValue: number;
    actualCost: number;
  }> = [];

  for (const blk of taskMatches) {
    const uid = extractXmlTag(blk, 'UID');
    const name = extractXmlTag(blk, 'Name');
    const isSummary = extractXmlTag(blk, 'Summary') === '1';
    if (!name || uid === '0' || isSummary) continue;

    const wbs = extractXmlTag(blk, 'WBS') || uid || `T-${rawTasks.length + 1}`;
    const predBlocks = blk.match(/<PredecessorLink\b[^>]*>[\s\S]*?<\/PredecessorLink>/gi) ?? [];
    const preds = predBlocks
      .map((pb) => extractXmlTag(pb, 'PredecessorUID'))
      .filter((p) => p.length > 0 && p !== uid);

    const durTag = extractXmlTag(blk, 'Duration');
    const actDurTag = extractXmlTag(blk, 'ActualDuration');

    rawTasks.push({
      uid: uid || wbs,
      code: wbs,
      name,
      plannedDurationRaw: durTag ? parseDurationDays(durTag) : 0,
      plannedStartIso: parseFlexibleDateIso(extractXmlTag(blk, 'Start')),
      plannedFinishIso: parseFlexibleDateIso(extractXmlTag(blk, 'Finish')),
      actualStartIso: parseFlexibleDateIso(extractXmlTag(blk, 'ActualStart')),
      actualFinishIso: parseFlexibleDateIso(extractXmlTag(blk, 'ActualFinish')),
      actualDurationRaw: actDurTag ? parseDurationDays(actDurTag, 8, true) : 0,
      progress: clampProgress(extractXmlTag(blk, 'PercentComplete')),
      preds,
      plannedValue: parseCurrencyNumber(extractXmlTag(blk, 'Cost')),
      actualCost: parseCurrencyNumber(extractXmlTag(blk, 'ActualCost')),
    });
  }

  const startTimes = rawTasks
    .map((t) => isoToUtcMs(t.plannedStartIso))
    .filter((v): v is number => v !== null);
  const minStart = startTimes.length > 0 ? Math.min(...startTimes) : Date.UTC(2026, 3, 1);
  const baseDateIso = new Date(minStart).toISOString().slice(0, 10);
  let runningOffset = 0;

  for (let i = 0; i < rawTasks.length; i++) {
    const t = rawTasks[i];
    const { activityCode, activityName } = splitActivityCodeAndName(t.uid, t.name, i + 1);
    const resolved = resolvePlannedAndActualSchedule({
      plannedStartIso: t.plannedStartIso,
      plannedFinishIso: t.plannedFinishIso,
      plannedDurationRaw: t.plannedDurationRaw,
      actualStartIso: t.actualStartIso,
      actualFinishIso: t.actualFinishIso,
      actualDurationRaw: t.actualDurationRaw,
      progress: t.progress,
      fallbackBaseDateIso: baseDateIso,
      fallbackOffsetDays: runningOffset,
    });

    const ms = isoToUtcMs(resolved.plannedStartDate);
    const startOffsetDays =
      ms !== null ? Math.max(0, Math.round((ms - minStart) / MS_PER_DAY)) : runningOffset;
    runningOffset = startOffsetDays + resolved.plannedDurationDays;

    activities.push({
      sourceId: t.uid,
      activityCode,
      activityName,
      title: activityName,
      discipline: 'Schedule XML Import',
      durationDays: resolved.plannedDurationDays,
      startOffsetDays,
      dueDate: resolved.plannedFinishDate,
      plannedStartDate: resolved.plannedStartDate,
      plannedDurationDays: resolved.plannedDurationDays,
      plannedFinishDate: resolved.plannedFinishDate,
      actualStartDate: resolved.actualStartDate,
      actualDurationDays: resolved.actualDurationDays,
      actualFinishDate: resolved.actualFinishDate,
      predecessorSourceIds: t.preds,
      progress: t.progress,
      status: inferStatus('', t.progress),
      priority: 'Medium',
      plannedValue: t.plannedValue,
      actualCost: t.actualCost,
    });
  }

  if (activities.length === 0) {
    warnings.push(
      'No Primavera P6 <Activity> or MS Project <Task> nodes were detected in this XML file.'
    );
  }

  return {
    format: 'p6-xml',
    fileName,
    activities,
    warnings,
    summary: summarizeActivities(activities),
  };
}

interface ColumnMap {
  idIdx: number;
  titleIdx: number;
  disciplineIdx: number;
  plannedStartIdx: number;
  plannedDurationIdx: number;
  plannedFinishIdx: number;
  actualStartIdx: number;
  actualDurationIdx: number;
  actualFinishIdx: number;
  predecessorsIdx: number;
  progressIdx: number;
  plannedValueIdx: number;
  actualCostIdx: number;
  priorityIdx: number;
  statusIdx: number;
  durationIsHours?: boolean;
}

function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .trim()
    .toLowerCase()
    // Strip Primavera P6 (*) calculated field markers and unit parentheticals like (d), (days), (%), (hrs)
    .replace(/\(\*\)/g, ' ')
    .replace(/\((?:d|days?|h|hrs?|hours?|%|pkr|usd)\)/gi, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Priority-ordered header column matcher with typo tolerance (handles "planed start", "planed duration",
 * "pland finish", "activty code", "activty name", Primavera P6 headers like "(*)Start", "BL Project Start",
 * "task_code", "target_drtn_hr_cnt", and 2-line combined headers).
 */
function detectColumnMap(headerRow: unknown[]): ColumnMap | null {
  const headers = headerRow.map(normalizeHeader);
  const usedCols = new Set<number>();

  // Priority-first search: tests pattern[0] across all columns before falling back to pattern[1]
  const findCol = (patterns: RegExp[], exclude?: RegExp): number => {
    for (const re of patterns) {
      for (let idx = 0; idx < headers.length; idx++) {
        if (usedCols.has(idx)) continue;
        const h = headers[idx];
        if (!h) continue;
        if (exclude && exclude.test(h)) continue;
        if (re.test(h)) {
          usedCols.add(idx);
          return idx;
        }
      }
    }
    return -1;
  };

  // 1. Match explicit Activity Code / ID first (prioritizing Activity Code/ID over generic S.No / #)
  const idIdx = findCol(
    [
      /^(?:act(?:iv+i?t+y)?|task|item|work)\s*(?:id|code|no\.?|number|#)$/,
      /\b(?:act(?:iv+i?t+y)?|task)\s*(?:id|code)\b/,
      /^(?:id|code|wbs\s*code)$/,
      /^(?:sr\.?\s*no\.?|s\.?\s*no\.?|#)$/,
    ],
    /name|title|desc|start|finish|dur|status|type|percent|complete|%/
  );

  // 2. Match Activity Name / Title / Description
  const titleIdx = findCol(
    [
      /^(?:act(?:iv+i?t+y)?|task|work|item)\s*(?:name|title|desc(?:ription)?)$/,
      /\b(?:act(?:iv+i?t+y)?|task)\s*(?:name|title|desc(?:ription)?)\b/,
      /^(?:title|description|description of work|work description|name|work item|scope|particulars)$/,
      /^(?:act(?:iv+i?t+y)?|task)$/,
    ],
    /^(?:id|code)$|\b(?:id|code|start|finish|end|dur|duration|days|date|cost|pct|percent|status|type|complete)\b|%/
  );

  // 3. Match Planned Start, Planned Duration, Planned Finish (including typos: "planed", "pland", "finsh", reversed "Start (Planned)", and P6 "BL Project Start", "(*)Start")
  const plannedStartIdx = findCol(
    [
      /\b(?:plan(?:n?ed|d)?|pln|p\.?|early|baseline|bl\d*|bl\s*project|target|orig(?:inal)?|sched(?:uled)?|current)\s*(?:start|begin)(?:\s*date)?\b/,
      /\b(?:start|begin)(?:\s*date)?\s*\(?(?:plan(?:n?ed|d)?|baseline|target|early)\)?\b/,
      /^start(?:\s*date)?$/,
      /\bstart\s*date\b/,
      /^start$/,
    ],
    /\b(?:actual|act)\b/
  );

  const plannedDurationIdx = findCol(
    [
      /\b(?:plan(?:n?ed|d)?|pln|p\.?|orig(?:inal)?|baseline|bl\d*|bl\s*project|target|at\s*completion|early|sched(?:uled)?|total)\s*(?:dur(?:ation)?|drtn|days?)(?:\s*hr\s*cnt)?\b/,
      /\b(?:dur(?:ation)?|drtn|days?)\s*\(?(?:plan(?:n?ed|d)?|orig(?:inal)?|baseline|target)\)?\b/,
      /^(?:dur(?:ation)?(?:\s*days?)?|days?|no\.?\s*of\s*days?)$/,
      /\b(?:rem(?:aining)?)\s*(?:dur(?:ation)?|drtn|days?)\b/,
      /\b(?:dur(?:ation)?|days?)\b/,
    ],
    /\b(?:actual|act|start|finish|end|float|slack|variance|lag|delay)\b/
  );

  const durationIsHours =
    plannedDurationIdx >= 0 && /\b(?:hr|hrs|hour|hours)\b/.test(headers[plannedDurationIdx]);

  const plannedFinishIdx = findCol(
    [
      /\b(?:plan(?:n?ed|d)?|pln|p\.?|early|baseline|bl\d*|bl\s*project|target|orig(?:inal)?|sched(?:uled)?|current)\s*(?:fin(?:i?sh)?|end|comp(?:letion)?)(?:\s*date)?\b/,
      /\b(?:fin(?:i?sh)?|end|comp(?:letion)?)(?:\s*date)?\s*\(?(?:plan(?:n?ed|d)?|baseline|target|early)\)?\b/,
      /^(?:fin(?:i?sh)?|end|due|comp(?:letion)?)(?:\s*date)?$/,
      /\b(?:fin(?:i?sh)?|end)\s*date\b/,
      /^fin(?:i?sh)?$/,
    ],
    /\b(?:actual|act)\b/
  );

  // 4. Match Actual Start, Actual Duration, Actual Finish (including "Start (Actual)" and duplicate Start/Duration/Finish columns)
  let actualStartIdx = findCol([
    /\b(?:actual|act\.?|a\.?)\s*(?:start|begin)(?:\s*date)?\b/,
    /\b(?:start|begin)(?:\s*date)?\s*\(?(?:actual|act\.?)\)?\b/,
  ]);
  if (actualStartIdx === -1 && plannedStartIdx >= 0) {
    actualStartIdx = findCol([/^start(?:\s*date)?$/]);
  }

  let actualDurationIdx = findCol(
    [
      /\b(?:actual|act\.?|a\.?)\s*(?:dur(?:ation)?|drtn|days?)(?:\s*hr\s*cnt)?\b/,
      /\b(?:dur(?:ation)?|drtn|days?)\s*\(?(?:actual|act\.?)\)?\b/,
    ],
    /\b(?:start|finish|end|cost|float|slack|variance|lag|delay)\b/
  );
  if (actualDurationIdx === -1 && plannedDurationIdx >= 0) {
    actualDurationIdx = findCol(
      [/^(?:dur(?:ation)?(?:\s*days?)?|days?)$/],
      /\b(?:rem(?:aining)?|float|slack|variance|lag|delay|start|finish|end|cost)\b/
    );
  }

  let actualFinishIdx = findCol([
    /\b(?:actual|act\.?|a\.?)\s*(?:fin(?:i?sh)?|end|comp(?:letion)?)(?:\s*date)?\b/,
    /\b(?:fin(?:i?sh)?|end|comp(?:letion)?)(?:\s*date)?\s*\(?(?:actual|act\.?)\)?\b/,
  ]);
  if (actualFinishIdx === -1 && plannedFinishIdx >= 0) {
    actualFinishIdx = findCol([/^(?:fin(?:i?sh)?|end)(?:\s*date)?$/]);
  }

  // 5. Match Percentage, Predecessors, Discipline, Costs, Priority, Status
  const progressIdx = findCol([
    /\b(?:progress|per\s*cent(?:age)?|percnt|pct|complete\s*pct|phys\s*complete\s*pct|drtn\s*complete\s*pct)\b/,
    /%\s*(?:complete|comp|prog)?|\bcomplete\b|^%$/,
  ]);

  const predecessorsIdx = findCol([
    /\b(?:pred(?:ecessor)?s?|depend(?:enc(?:y|ies)|s\s*on)?|link(?:ed)?)\b/,
  ]);

  const disciplineIdx = findCol([
    /^(?:discipline|wbs|wbs\s*name|wbs\s*id|category|trade|department|phase|section|boq\s*section)$/,
  ]);

  const plannedValueIdx = findCol(
    [
      /\b(?:plan(?:n?ed|d)?\s*(?:value|cost)|budget(?:ed)?(?:\s*cost)?|baseline\s*cost|target\s*cost|total\s*cost)\b/,
      /^(?:pv|cost|amount|budget)$/,
    ],
    /\b(?:actual|act)\b/
  );

  const actualCostIdx = findCol([
    /\b(?:actual|act\.?)\s*(?:cost|reg\s*cost|value|amount|spent)\b|^ac$/,
  ]);

  const priorityIdx = findCol([/\b(?:priority|criticality)\b/]);
  const statusIdx = findCol([/^(?:status|state|activity\s*status|status\s*code)$/]);

  // Require at least titleIdx (or idIdx + 2 schedule columns) and at least 2 matched columns overall
  const matchedScheduleCols = [
    idIdx,
    titleIdx,
    plannedStartIdx,
    plannedDurationIdx,
    plannedFinishIdx,
    actualStartIdx,
    actualDurationIdx,
    actualFinishIdx,
    predecessorsIdx,
    progressIdx,
  ].filter((idx) => idx !== -1).length;

  if (matchedScheduleCols < 2) return null;
  if (titleIdx === -1 && idIdx === -1) return null;

  return {
    idIdx,
    titleIdx,
    disciplineIdx,
    plannedStartIdx,
    plannedDurationIdx,
    plannedFinishIdx,
    actualStartIdx,
    actualDurationIdx,
    actualFinishIdx,
    predecessorsIdx,
    progressIdx,
    plannedValueIdx,
    actualCostIdx,
    priorityIdx,
    statusIdx,
    durationIsHours,
  };
}

/**
 * Infers column mapping directly from data rows when a spreadsheet has no header row
 * or has non-standard headers. Examines cell contents across sample rows to distinguish
 * Activity Code, Activity Name, Planned Start, Planned Duration, Planned Finish, Actual Start,
 * Actual Duration, Actual Finish, and Percentage.
 */
function inferColumnMapFromDataRows(
  rows: (string | number | boolean | null | undefined)[][]
): ColumnMap {
  const sampleRows = rows.slice(0, 12);
  const maxCols = sampleRows.reduce((m, r) => Math.max(m, r.length), 0);

  const colStats = Array.from({ length: maxCols }, (_, colIdx) => {
    let codeCount = 0;
    let nameCount = 0;
    let dateCount = 0;
    let durCount = 0;
    let pctCount = 0;
    let nonEmpty = 0;

    for (const row of sampleRows) {
      const raw = row[colIdx];
      const str = String(raw ?? '').trim();
      if (!str) continue;
      nonEmpty++;
      if (isDateLikeString(raw) || (typeof raw === 'number' && raw > 25000 && raw < 80000)) {
        dateCount++;
      } else if (str.includes('%')) {
        pctCount++;
      } else if (isLikelyActivityCode(str, false)) {
        codeCount++;
      } else if (tryParseDurationDays(raw, 8, true) !== null) {
        durCount++;
      } else if (isLikelyActivityName(str)) {
        nameCount++;
      }
    }

    return { colIdx, codeCount, nameCount, dateCount, durCount, pctCount, nonEmpty };
  });

  const used = new Set<number>();
  let idIdx = -1;
  let titleIdx = -1;

  // Pick Activity Code column (usually col 0 or 1 with highest codeCount)
  for (const s of colStats) {
    if (s.nonEmpty > 0 && s.codeCount >= Math.ceil(s.nonEmpty * 0.5) && s.dateCount === 0) {
      idIdx = s.colIdx;
      used.add(idIdx);
      break;
    }
  }

  // Pick Activity Name column (column with highest nameCount)
  let bestNameScore = 0;
  for (const s of colStats) {
    if (used.has(s.colIdx)) continue;
    if (s.nameCount > bestNameScore && s.dateCount === 0) {
      bestNameScore = s.nameCount;
      titleIdx = s.colIdx;
    }
  }
  if (titleIdx !== -1) used.add(titleIdx);

  // Collect Date columns and Duration/Number columns ONLY after titleIdx (columns before titleIdx are S.No / ID)
  const minScheduleColIdx = titleIdx !== -1 ? titleIdx + 1 : idIdx !== -1 ? idIdx + 1 : 0;

  const dateCols = colStats
    .filter(
      (s) =>
        !used.has(s.colIdx) &&
        s.colIdx >= minScheduleColIdx &&
        s.nonEmpty > 0 &&
        s.dateCount >= Math.ceil(s.nonEmpty * 0.4)
    )
    .map((s) => s.colIdx);
  dateCols.forEach((c) => used.add(c));

  let progressIdx = -1;
  for (const s of colStats) {
    if (!used.has(s.colIdx) && s.colIdx >= minScheduleColIdx && s.pctCount > 0) {
      progressIdx = s.colIdx;
      used.add(progressIdx);
      break;
    }
  }

  const durCols = colStats
    .filter(
      (s) =>
        !used.has(s.colIdx) &&
        s.colIdx >= minScheduleColIdx &&
        s.nonEmpty > 0 &&
        s.durCount >= Math.ceil(s.nonEmpty * 0.4)
    )
    .map((s) => s.colIdx);

  let plannedStartIdx = -1;
  let plannedDurationIdx = -1;
  let plannedFinishIdx = -1;
  let actualStartIdx = -1;
  let actualDurationIdx = -1;
  let actualFinishIdx = -1;

  // Helper to check if dateColB equals dateColA + durCol across sample rows
  const doesSecondDateMatchPlannedFinish = (
    dateColA: number,
    durCol: number,
    dateColB: number
  ): boolean => {
    let matches = 0;
    let checked = 0;
    for (const r of sampleRows) {
      const isoA = parseFlexibleDateIso(r[dateColA]);
      const isoB = parseFlexibleDateIso(r[dateColB]);
      const dur = tryParseDurationDays(r[durCol], 8, false);
      if (isoA && isoB && dur !== null && dur > 0) {
        checked++;
        const span = calculateDurationDaysBetweenDates(isoA, isoB, 0);
        if (span !== null && Math.abs(span - dur) <= 2) {
          matches++;
        }
      }
    }
    return checked > 0 && matches >= Math.ceil(checked * 0.5);
  };

  if (dateCols.length >= 1) {
    plannedStartIdx = dateCols[0];
    const durBeforeSecondDate = durCols.find(
      (dCol) => dCol > plannedStartIdx && (dateCols[1] === undefined || dCol < dateCols[1])
    );

    if (durBeforeSecondDate !== undefined) {
      plannedDurationIdx = durBeforeSecondDate;
      if (dateCols.length >= 3) {
        const durBetween2And3 = durCols.find(
          (dCol) => dCol > dateCols[1] && dCol < dateCols[2]
        );
        if (
          durBetween2And3 !== undefined &&
          !doesSecondDateMatchPlannedFinish(plannedStartIdx, plannedDurationIdx, dateCols[1])
        ) {
          // Pattern: Planned Start | Planned Dur | Actual Start | Actual Dur | Actual Finish
          actualStartIdx = dateCols[1];
          actualDurationIdx = durBetween2And3;
          actualFinishIdx = dateCols[2];
        } else {
          // Pattern: Planned Start | Planned Dur | Planned Finish | Actual Start | [Actual Dur] | [Actual Finish]
          plannedFinishIdx = dateCols[1];
          actualStartIdx = dateCols[2];
          if (dateCols.length >= 4) actualFinishIdx = dateCols[3];
        }
      } else if (dateCols.length === 2) {
        const durAfterSecondDate = durCols.find((dCol) => dCol > dateCols[1]);
        if (
          durAfterSecondDate !== undefined &&
          !doesSecondDateMatchPlannedFinish(plannedStartIdx, plannedDurationIdx, dateCols[1])
        ) {
          actualStartIdx = dateCols[1];
          actualDurationIdx = durAfterSecondDate;
        } else {
          plannedFinishIdx = dateCols[1];
        }
      }
      const remainingDur = durCols.find(
        (dCol) => dCol !== plannedDurationIdx && actualStartIdx !== -1 && dCol > actualStartIdx
      );
      if (remainingDur !== undefined && actualDurationIdx === -1) {
        actualDurationIdx = remainingDur;
      }
    } else {
      if (dateCols.length >= 2) plannedFinishIdx = dateCols[1];
      if (dateCols.length >= 3) actualStartIdx = dateCols[2];
      if (dateCols.length >= 4) actualFinishIdx = dateCols[3];
      if (durCols.length >= 1) plannedDurationIdx = durCols[0];
      if (durCols.length >= 2) actualDurationIdx = durCols[1];
    }
  } else if (durCols.length >= 1) {
    plannedDurationIdx = durCols[0];
    if (durCols.length >= 2 && progressIdx === -1) {
      progressIdx = durCols[durCols.length - 1];
    }
  }

  if (progressIdx === -1 && durCols.length > 1) {
    const unusedDur = durCols.filter(
      (c) => c !== plannedDurationIdx && c !== actualDurationIdx
    );
    if (unusedDur.length > 0) {
      progressIdx = unusedDur[unusedDur.length - 1];
    }
  }

  if (titleIdx === -1) {
    titleIdx = idIdx === 0 ? 1 : 0;
  }

  return {
    idIdx,
    titleIdx,
    disciplineIdx: -1,
    plannedStartIdx,
    plannedDurationIdx,
    plannedFinishIdx,
    actualStartIdx,
    actualDurationIdx,
    actualFinishIdx,
    predecessorsIdx: -1,
    progressIdx,
    plannedValueIdx: -1,
    actualCostIdx: -1,
    priorityIdx: -1,
    statusIdx: -1,
  };
}

/**
 * Self-healing row extractor: extracts Activity Code, Activity Name, Planned Start, Planned Duration,
 * Planned Finish, Actual Start, Actual Duration, Actual Finish, Predecessors, and Percentage from a row.
 * Validates EVERY mapped field on the row; if any cell has the wrong data type (e.g. a date or name in
 * Activity Code, or a date in Duration), it recovers all fields by content signature.
 */
function extractValidatedRowFields(
  row: (string | number | boolean | null | undefined)[],
  colMap: ColumnMap,
  rowIndex: number,
  defaultDiscipline: string
): {
  sourceId: string;
  activityCode: string;
  activityName: string;
  discipline: string;
  plannedStartIso?: string;
  plannedFinishIso?: string;
  plannedDurationRaw: number;
  actualStartIso?: string;
  actualFinishIso?: string;
  actualDurationRaw: number;
  predecessors: string[];
  progress: number;
  status: TaskStatus;
  priority: TaskPriority;
  plannedValue: number;
  actualCost: number;
} | null {
  const nonEmptyCells = row
    .map((c) => String(c ?? '').trim())
    .filter((c) => c.length > 0);
  if (nonEmptyCells.length === 0) return null;

  // Skip repeated header rows or total/summary rows inside the table body
  if (detectColumnMap(row) !== null) return null;

  const rawIdCell = colMap.idIdx >= 0 ? String(row[colMap.idIdx] ?? '').trim() : '';
  const rawTitleCell = colMap.titleIdx >= 0 ? String(row[colMap.titleIdx] ?? '').trim() : '';

  const plannedDurCellRaw =
    colMap.plannedDurationIdx >= 0 ? row[colMap.plannedDurationIdx] : undefined;
  const plannedStartCellRaw =
    colMap.plannedStartIdx >= 0 ? row[colMap.plannedStartIdx] : undefined;

  const durScale = colMap.durationIsHours ? 8 : 1;
  const rawDurParsed =
    plannedDurCellRaw !== undefined
      ? tryParseDurationDays(plannedDurCellRaw, 8, false)
      : null;

  const rowHasAnyDateCell = row.some(
    (c) => isDateLikeString(c) || (typeof c === 'number' && c > 25000 && c < 80000)
  );

  // Trigger content-aware recovery if ANY mapped column has a type mismatch:
  // - titleCell is not a valid activity name (e.g. empty, date, duration, percentage, or short code while idCell is a name)
  // - idCell is a date or a multi-word activity name
  // - plannedDuration cell is non-empty but fails duration parsing (e.g. it's a date or text)
  // - plannedStart cell fails date parsing even though the row has date cells
  const rowIsShifted =
    !isLikelyActivityName(rawTitleCell) ||
    isDateLikeString(rawIdCell) ||
    (rawIdCell.length > 0 &&
      !isLikelyActivityCode(rawIdCell, true) &&
      isLikelyActivityName(rawIdCell)) ||
    (plannedDurCellRaw !== undefined &&
      String(plannedDurCellRaw).trim() !== '' &&
      rawDurParsed === null) ||
    (rowHasAnyDateCell &&
      colMap.plannedStartIdx >= 0 &&
      !parseFlexibleDateIso(plannedStartCellRaw));

  let activityCode: string;
  let activityName: string;
  let plannedStartIso =
    colMap.plannedStartIdx >= 0 ? parseFlexibleDateIso(plannedStartCellRaw) : undefined;
  let plannedFinishIso =
    colMap.plannedFinishIdx >= 0 ? parseFlexibleDateIso(row[colMap.plannedFinishIdx]) : undefined;
  let plannedDurationRaw =
    rawDurParsed !== null && rawDurParsed > 0
      ? Math.max(1, Math.round(rawDurParsed / durScale))
      : 0;
  let actualStartIso =
    colMap.actualStartIdx >= 0 ? parseFlexibleDateIso(row[colMap.actualStartIdx]) : undefined;
  let actualFinishIso =
    colMap.actualFinishIdx >= 0 ? parseFlexibleDateIso(row[colMap.actualFinishIdx]) : undefined;
  const rawActDurParsed =
    colMap.actualDurationIdx >= 0
      ? tryParseDurationDays(row[colMap.actualDurationIdx], 8, true)
      : null;
  let actualDurationRaw =
    rawActDurParsed !== null && rawActDurParsed > 0
      ? Math.max(1, Math.round(rawActDurParsed / durScale))
      : 0;
  let progress =
    colMap.progressIdx >= 0 && !isDateLikeString(row[colMap.progressIdx])
      ? clampProgress(row[colMap.progressIdx])
      : 0;
  const predecessors =
    colMap.predecessorsIdx >= 0 ? parsePredecessorList(row[colMap.predecessorsIdx]) : [];

  if (!rowIsShifted) {
    const split = splitActivityCodeAndName(rawIdCell, rawTitleCell, rowIndex + 1);
    activityCode = split.activityCode;
    activityName = split.activityName;
  } else {
    // Content-aware cell scan across the row to recover from column shift
    let foundCode = '';
    let foundName = '';
    let foundNameColIdx = -1;
    const dateTokens: Array<{ idx: number; iso: string }> = [];
    const allNumTokens: Array<{ idx: number; val: number; hasUnit: boolean }> = [];
    let foundPct: number | null = null;

    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      const str = String(cell ?? '').trim();
      if (!str) continue;

      // 1. Date token?
      const dateIso =
        isDateLikeString(cell) || (typeof cell === 'number' && cell > 25000 && cell < 80000)
          ? parseFlexibleDateIso(cell)
          : undefined;
      if (dateIso) {
        dateTokens.push({ idx: c, iso: dateIso });
        continue;
      }

      // 2. Explicit percentage token (e.g. "45%")?
      if (/^\d+(?:\.\d+)?\s*%$/.test(str)) {
        if (foundPct === null) foundPct = clampProgress(str);
        continue;
      }

      // 3. Merged "CODE + Activity Name" in a single cell?
      const mergedMatch =
        /^([A-Za-z]{1,8}[-_.]?\d{1,8}(?:[-_.]?[A-Za-z0-9]{1,6})*|\d{1,4}(?:\.\d{1,4})+|\d{3,6})\s*(?:[—–:|-]\s*|\s+)(.+)$/.exec(
          str
        );
      if (
        mergedMatch &&
        !foundCode &&
        !foundName &&
        !isDateLikeString(mergedMatch[1]) &&
        isLikelyActivityName(mergedMatch[2])
      ) {
        foundCode = mergedMatch[1].trim();
        foundName = mergedMatch[2].trim();
        foundNameColIdx = c;
        continue;
      }

      // 4. Short Activity Code (must appear BEFORE the Activity Name, and not be a small bare duration integer 1..999)?
      if (
        !foundCode &&
        !foundName &&
        dateTokens.length === 0 &&
        isLikelyActivityCode(str, false)
      ) {
        foundCode = str;
        continue;
      }

      // 5. Duration / integer token?
      const durVal = tryParseDurationDays(cell, 8, true);
      if (durVal !== null) {
        if (!foundCode && !foundName && c === 0 && /^\d{4,6}$/.test(str)) {
          foundCode = str;
          continue;
        }
        const hasUnit = /[A-Za-z]/.test(str);
        allNumTokens.push({ idx: c, val: durVal, hasUnit });
        continue;
      }

      // 6. Descriptive Activity Name?
      if (!foundName && isLikelyActivityName(str)) {
        foundName = str;
        foundNameColIdx = c;
      }
    }

    if (!foundName) return null;
    const split = splitActivityCodeAndName(foundCode, foundName, rowIndex + 1);
    activityCode = split.activityCode;
    activityName = split.activityName;

    // Ignore any bare integer tokens located to the left of Activity Name (which are S.No / row numbers)
    const numTokens = allNumTokens.filter((n) => n.idx > foundNameColIdx);

    // Assign dates and durations based on relative token positions
    if (dateTokens.length >= 1) {
      plannedStartIso = dateTokens[0].iso;
      const durAfterStart = numTokens.find(
        (n) =>
          n.idx > dateTokens[0].idx &&
          (dateTokens[1] === undefined || n.idx < dateTokens[1].idx) &&
          n.val > 0
      );

      if (durAfterStart) {
        plannedDurationRaw = Math.max(1, durAfterStart.val);
        if (dateTokens.length >= 3) {
          const durBetween2And3 = numTokens.find(
            (n) => n.idx > dateTokens[1].idx && n.idx < dateTokens[2].idx && n.val > 0
          );
          const span01 = calculateDurationDaysBetweenDates(
            plannedStartIso,
            dateTokens[1].iso,
            0
          );
          const secondIsPlannedFinish =
            span01 !== null && Math.abs(span01 - plannedDurationRaw) <= 2;

          if (durBetween2And3 && !secondIsPlannedFinish) {
            // Pattern: Planned Start | Planned Dur | Actual Start | Actual Dur | Actual Finish
            actualStartIso = dateTokens[1].iso;
            actualDurationRaw = durBetween2And3.val;
            actualFinishIso = dateTokens[2].iso;
          } else {
            // Pattern: Planned Start | Planned Dur | Planned Finish | Actual Start | [Actual Dur] | [Actual Finish]
            plannedFinishIso = dateTokens[1].iso;
            actualStartIso = dateTokens[2].iso;
            if (dateTokens.length >= 4) actualFinishIso = dateTokens[3].iso;
          }
        } else if (dateTokens.length === 2) {
          const durAfterSecond = numTokens.find((n) => n.idx > dateTokens[1].idx);
          const span01 = calculateDurationDaysBetweenDates(
            plannedStartIso,
            dateTokens[1].iso,
            0
          );
          const secondIsPlannedFinish =
            span01 !== null && Math.abs(span01 - plannedDurationRaw) <= 2;

          if (durAfterSecond && !secondIsPlannedFinish) {
            actualStartIso = dateTokens[1].iso;
            actualDurationRaw = durAfterSecond.val;
          } else {
            plannedFinishIso = dateTokens[1].iso;
          }
        }
        if (actualStartIso && actualDurationRaw === 0) {
          const actBaseIdx = dateTokens.find((d) => d.iso === actualStartIso)?.idx ?? 999;
          const actDurToken = numTokens.find(
            (n) => n !== durAfterStart && n.idx > actBaseIdx
          );
          if (actDurToken) actualDurationRaw = actDurToken.val;
        }
      } else {
        if (dateTokens.length >= 2) plannedFinishIso = dateTokens[1].iso;
        if (dateTokens.length >= 3) actualStartIso = dateTokens[2].iso;
        if (dateTokens.length >= 4) actualFinishIso = dateTokens[3].iso;

        // Prefer non-zero duration before first date, or duration matching (Planned Finish - Planned Start)
        const expectedSpan = calculateDurationDaysBetweenDates(
          plannedStartIso,
          plannedFinishIso,
          1
        );
        const positiveNums = numTokens.filter((n) => n.val > 0);
        if (positiveNums.length > 0) {
          const matchingToken =
            expectedSpan !== null
              ? positiveNums.find((n) => Math.abs(n.val - expectedSpan) <= 2) ?? positiveNums[0]
              : positiveNums[0];
          plannedDurationRaw = Math.max(1, matchingToken.val);
          const secondDur = positiveNums.find((n) => n !== matchingToken && n.idx > dateTokens[0].idx);
          if (secondDur && actualStartIso) {
            actualDurationRaw = secondDur.val;
          }
        } else if (expectedSpan !== null) {
          plannedDurationRaw = expectedSpan;
        }
      }
    } else if (numTokens.length >= 1) {
      const firstPos = numTokens.find((n) => n.val > 0);
      if (firstPos) plannedDurationRaw = Math.max(1, firstPos.val);
    }

    if (foundPct !== null) {
      progress = foundPct;
    } else if (numTokens.length >= 2) {
      const lastToken = numTokens[numTokens.length - 1];
      if (
        !lastToken.hasUnit &&
        lastToken.val >= 0 &&
        lastToken.val <= 100 &&
        lastToken.val !== plannedDurationRaw &&
        lastToken.val !== actualDurationRaw
      ) {
        progress = lastToken.val;
      }
    }
  }

  // Final guard: reject non-activity summary/header lines
  if (
    !activityName ||
    /^(total|subtotal|summary|grand total|activity name|task name|description)$/i.test(
      activityName.trim()
    ) ||
    isDateLikeString(activityName)
  ) {
    return null;
  }

  const discipline =
    colMap.disciplineIdx >= 0 &&
    String(row[colMap.disciplineIdx] ?? '').trim() &&
    !isDateLikeString(row[colMap.disciplineIdx])
      ? String(row[colMap.disciplineIdx]).trim()
      : defaultDiscipline;

  const status = inferStatus(colMap.statusIdx >= 0 ? row[colMap.statusIdx] : '', progress);
  const priority = inferPriority(colMap.priorityIdx >= 0 ? row[colMap.priorityIdx] : '');
  const plannedValue =
    colMap.plannedValueIdx >= 0 ? parseCurrencyNumber(row[colMap.plannedValueIdx]) : 0;
  const actualCost =
    colMap.actualCostIdx >= 0 ? parseCurrencyNumber(row[colMap.actualCostIdx]) : 0;

  return {
    sourceId: activityCode,
    activityCode,
    activityName,
    discipline,
    plannedStartIso,
    plannedFinishIso,
    plannedDurationRaw,
    actualStartIso,
    actualFinishIso,
    actualDurationRaw,
    predecessors,
    progress,
    status,
    priority,
    plannedValue,
    actualCost,
  };
}

/**
 * Checks whether a row is purely a 2nd-line header continuation (e.g. ["ID", "Name", "Start", "Duration", "Finish"])
 * containing only short header words and zero dates, zero activity codes, and zero numbers.
 */
function isHeaderContinuationRow(row: (string | number | boolean | null | undefined)[]): boolean {
  const cells = row.map((c) => String(c ?? '').trim()).filter(Boolean);
  if (cells.length < 2) return false;
  for (const cell of cells) {
    if (isDateLikeString(cell)) return false;
    if (/^\d+(?:\.\d+)?%?$/.test(cell)) return false;
    if (isLikelyActivityCode(cell, false)) return false;
  }
  return cells.some((c) =>
    /^(?:id|code|name|title|start|finish|end|dur(?:ation)?|days?|complete|%|\(d\)|\(%\))$/i.test(
      c.trim()
    )
  );
}

/**
 * Parses tabular rows extracted from Excel (.xlsx / .xls) or CSV / TSV spreadsheets.
 */
export function parseTabularScheduleRows(
  rows: (string | number | boolean | null | undefined)[][],
  fileName = 'schedule.xlsx',
  format: 'excel' | 'csv' = 'excel'
): ParsedScheduleImportResult {
  const warnings: string[] = [];
  const nonEmptyRows = rows.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim().length > 0)
  );

  if (nonEmptyRows.length === 0) {
    warnings.push('The selected spreadsheet is empty.');
    return {
      format,
      fileName,
      activities: [],
      warnings,
      summary: summarizeActivities([]),
    };
  }

  let headerRowIdx = -1;
  let colMap: ColumnMap | null = null;

  // 1. Check single-row headers and 2-row merged headers (only when row[i+1] is a true header continuation)
  for (let i = 0; i < Math.min(12, nonEmptyRows.length); i++) {
    const singleCandidate = detectColumnMap(nonEmptyRows[i]);

    let combinedCandidate: ColumnMap | null = null;
    if (i + 1 < nonEmptyRows.length && isHeaderContinuationRow(nonEmptyRows[i + 1])) {
      const topRow = nonEmptyRows[i];
      const nextRow = nonEmptyRows[i + 1];
      const maxLen = Math.max(topRow.length, nextRow.length);

      // Carry Excel merged horizontal group labels ("Planned" / "Baseline" / "Target" / "Actual") across empty cells above Start/Duration/Finish
      let activeGroup = '';
      const mergedHeader = Array.from({ length: maxLen }, (_, c) => {
        const topText = String(topRow[c] ?? '').trim();
        const subText = String(nextRow[c] ?? '').trim();
        if (topText) {
          if (/^(?:plan(?:n?ed|d)?|baseline|target|early|actual|act\.?)$/i.test(topText)) {
            activeGroup = topText;
          } else {
            activeGroup = '';
          }
          return `${topText} ${subText}`.trim();
        }
        if (
          activeGroup &&
          /^(?:start|begin|dur(?:ation)?|days?|fin(?:i?sh)?|end)(?:\s*date)?$/i.test(subText)
        ) {
          return `${activeGroup} ${subText}`.trim();
        }
        return subText;
      });
      combinedCandidate = detectColumnMap(mergedHeader);
    }

    const countMapped = (m: ColumnMap | null) =>
      m
        ? [
            m.idIdx,
            m.titleIdx,
            m.plannedStartIdx,
            m.plannedDurationIdx,
            m.plannedFinishIdx,
            m.actualStartIdx,
            m.actualDurationIdx,
            m.actualFinishIdx,
            m.progressIdx,
          ].filter((v) => v !== -1).length
        : 0;

    if (combinedCandidate && countMapped(combinedCandidate) > countMapped(singleCandidate)) {
      headerRowIdx = i + 1;
      colMap = combinedCandidate;
      break;
    }
    if (singleCandidate) {
      headerRowIdx = i;
      colMap = singleCandidate;
      break;
    }
  }

  if (!colMap) {
    warnings.push(
      'No standard schedule header row detected — inferred columns automatically from cell data types (Activity Code, Activity Name, Dates, Durations, % Complete).'
    );
    headerRowIdx = -1;
    colMap = inferColumnMapFromDataRows(nonEmptyRows);
  }

  const dataRows = nonEmptyRows.slice(headerRowIdx + 1);
  const defaultDiscipline = format === 'excel' ? 'Excel Schedule' : 'CSV Schedule';
  const intermediate: Array<NonNullable<ReturnType<typeof extractValidatedRowFields>>> = [];

  for (let i = 0; i < dataRows.length; i++) {
    const extracted = extractValidatedRowFields(
      dataRows[i],
      colMap,
      intermediate.length,
      defaultDiscipline
    );
    if (extracted) {
      intermediate.push(extracted);
    }
  }

  const startMsValues = intermediate
    .map((x) => isoToUtcMs(x.plannedStartIso))
    .filter((v): v is number => v !== null);
  const minStartMs = startMsValues.length > 0 ? Math.min(...startMsValues) : Date.UTC(2026, 3, 1);
  const baseDateIso = new Date(minStartMs).toISOString().slice(0, 10);
  let runningOffset = 0;

  const activities: ImportedCpmActivity[] = intermediate.map((item) => {
    const resolved = resolvePlannedAndActualSchedule({
      plannedStartIso: item.plannedStartIso,
      plannedFinishIso: item.plannedFinishIso,
      plannedDurationRaw: item.plannedDurationRaw,
      actualStartIso: item.actualStartIso,
      actualFinishIso: item.actualFinishIso,
      actualDurationRaw: item.actualDurationRaw,
      progress: item.progress,
      fallbackBaseDateIso: baseDateIso,
      fallbackOffsetDays: runningOffset,
    });

    const ms = isoToUtcMs(resolved.plannedStartDate);
    const startOffsetDays =
      ms !== null ? Math.max(0, Math.round((ms - minStartMs) / MS_PER_DAY)) : runningOffset;
    runningOffset = startOffsetDays + resolved.plannedDurationDays;

    return {
      sourceId: item.sourceId,
      activityCode: item.activityCode,
      activityName: item.activityName,
      title: item.activityName,
      discipline: item.discipline,
      durationDays: resolved.plannedDurationDays,
      startOffsetDays,
      dueDate: resolved.plannedFinishDate,
      plannedStartDate: resolved.plannedStartDate,
      plannedDurationDays: resolved.plannedDurationDays,
      plannedFinishDate: resolved.plannedFinishDate,
      actualStartDate: resolved.actualStartDate,
      actualDurationDays: resolved.actualDurationDays,
      actualFinishDate: resolved.actualFinishDate,
      predecessorSourceIds: item.predecessors,
      progress: item.progress,
      status: item.status,
      priority: item.priority,
      plannedValue: item.plannedValue,
      actualCost: item.actualCost,
    };
  });

  if (activities.length === 0) {
    warnings.push('No valid schedule activity rows could be extracted from the spreadsheet.');
  }

  return {
    format,
    fileName,
    activities,
    warnings,
    summary: summarizeActivities(activities),
  };
}

/**
 * RFC-4180 CSV / TSV parser that feeds into parseTabularScheduleRows.
 */
export function parseCsvText(
  csvText: string,
  fileName = 'schedule.csv'
): ParsedScheduleImportResult {
  const firstNonEmpty = csvText.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  const delimiter =
    firstNonEmpty.includes('\t') && !firstNonEmpty.includes(',') ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return parseTabularScheduleRows(rows, fileName, 'csv');
}

/**
 * Parses a single PDF schedule line into structured tokens (Activity Code, Activity Name,
 * Planned Start/Duration/Finish, Actual Start/Duration/Finish, Predecessors, and Percentage).
 */
function parsePdfScheduleLineTokens(
  rawLine: string,
  fallbackIndex: number
): {
  sourceId: string;
  activityCode: string;
  activityName: string;
  plannedDurationRaw: number;
  actualDurationRaw: number;
  plannedStartIso?: string;
  plannedFinishIso?: string;
  actualStartIso?: string;
  actualFinishIso?: string;
  predecessors: string[];
  progress: number;
} | null {
  const line = rawLine.replace(/\|/g, '  ').trim();

  // Skip lines that are clearly table header rows
  const splitForHeaderCheck = line
    .split(/\t|\s{2,}/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (splitForHeaderCheck.length >= 2 && detectColumnMap(splitForHeaderCheck) !== null) {
    return null;
  }

  // Extract percentage token first (e.g. "100%", "45.5%")
  const pctMatch = /\b(\d{1,3}(?:\.\d+)?)\s*%/.exec(line);
  let progress = pctMatch ? clampProgress(pctMatch[1]) : 0;
  let working = line.replace(/\b\d{1,3}(?:\.\d+)?\s*%/g, '  ');

  // Extract explicit Predecessor annotation e.g. "Pred: A1010, A1020"
  const predNoteMatch =
    /(?:pred(?:ecessor)?s?[:\s]+)([A-Za-z0-9_.-]+(?:\s*[,;]\s*[A-Za-z0-9_.-]+)*)/i.exec(working);
  const explicitPreds = predNoteMatch ? parsePredecessorList(predNoteMatch[1]) : [];
  if (predNoteMatch) {
    working = working.replace(predNoteMatch[0], '  ');
  }

  // Match all date tokens in left-to-right order (including P6 suffixes like "01-Apr-26 A", "01-Apr-26A", or "15-May-26*")
  const dateRegex =
    /\b(?:\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}[-\s./](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[A-Za-z]*[-\s.,/]+\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[A-Za-z]*[-\s./]+\d{1,2}[,\s-/.]+\d{2,4})(?:\s*[Aa]\b)?\*?/gi;
  const dateMatches: Array<{
    text: string;
    iso: string;
    index: number;
    end: number;
    hasActualFlag: boolean;
  }> = [];
  let dm: RegExpExecArray | null;
  while ((dm = dateRegex.exec(working)) !== null) {
    const iso = parseFlexibleDateIso(dm[0]);
    if (iso) {
      dateMatches.push({
        text: dm[0],
        iso,
        index: dm.index,
        end: dm.index + dm[0].length,
        hasActualFlag: /[Aa]\*?\s*$/.test(dm[0].trim()),
      });
    }
  }

  // Also check explicit unit duration tokens (e.g. "10d", "14 days", "80h", "2 wks")
  const explicitDurMatches = Array.from(
    working.matchAll(/\b(\d{1,4}(?:\.\d+)?)\s*(?:days?|d|hrs?|hours?|h|wks?|weeks?)\b\*?/gi)
  ).filter((m) => {
    const mIdx = m.index ?? 0;
    return !dateMatches.some((d) => mIdx >= d.index && mIdx < d.end);
  });

  if (dateMatches.length === 0 && explicitDurMatches.length === 0 && !pctMatch) {
    return null;
  }

  // Determine where the left-side text (Activity Code + Activity Name) ends
  const firstDateIdx = dateMatches.length > 0 ? dateMatches[0].index : working.length;
  const firstExplicitDurIdx =
    explicitDurMatches.length > 0 ? (explicitDurMatches[0].index ?? working.length) : working.length;
  const textBoundary = Math.min(firstDateIdx, firstExplicitDurIdx);

  // Check if there are bare numeric duration columns immediately before the first date (e.g. "A1010  Site Works  10  0  01-Apr-26  11-Apr-26")
  const prefixBeforeDates = working.slice(0, textBoundary).trimEnd();
  const trailingBareDurationsMatch =
    /^(.+?[A-Za-z)\]])\s+(\d{1,4}(?:\.\d+)?)\*?(?:\s+(\d{1,4}(?:\.\d+)?)\*?)?$/.exec(
      prefixBeforeDates
    );

  const bareDurationsBeforeFirstDate: number[] = [];
  let cleanLeftText = prefixBeforeDates;
  if (trailingBareDurationsMatch && dateMatches.length > 0) {
    cleanLeftText = trailingBareDurationsMatch[1].trim();
    const d1 = Number(trailingBareDurationsMatch[2]);
    if (d1 >= 0 && d1 <= 3650) bareDurationsBeforeFirstDate.push(Math.round(d1));
    if (trailingBareDurationsMatch[3] !== undefined) {
      const d2 = Number(trailingBareDurationsMatch[3]);
      if (d2 >= 0 && d2 <= 3650) bareDurationsBeforeFirstDate.push(Math.round(d2));
    }
  }

  // Strip any remaining dates or explicit durations from cleanLeftText
  cleanLeftText = cleanLeftText
    .replace(dateRegex, ' ')
    .replace(/\b\d{1,4}(?:\.\d+)?\s*(?:days?|d|hrs?|hours?|h|wks?|weeks?)\b\*?/gi, ' ')
    .replace(/[|–—-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip optional leading S.No serial integer (e.g. "1 A1010 Site Mobilization" or "1. Site Mobilization")
  cleanLeftText = cleanLeftText.replace(/^\d{1,3}[.)]?\s+(?=[A-Za-z]|\d{4,6}\b)/, '').trim();

  // Extract leading Activity Code from cleanLeftText
  let rawCode = '';
  let rawTitle = cleanLeftText;
  const codePrefixMatch =
    /^([A-Za-z]{1,8}[-_.]?\d{1,8}(?:[-_.]?[A-Za-z0-9]{1,8})*|[A-Za-z0-9]{1,6}(?:[-_.][A-Za-z0-9]{1,8})+|\d{1,6}(?:\.\d{1,4})+|\d{4,6})[.):\s—–-]+(.+)$/.exec(
      cleanLeftText
    );
  if (codePrefixMatch && !isDateLikeString(codePrefixMatch[1])) {
    rawCode = codePrefixMatch[1].trim();
    rawTitle = codePrefixMatch[2].trim();
  }

  // If rawTitle still has no valid activity name letters, skip this line
  if (!isLikelyActivityName(rawTitle)) {
    return null;
  }

  const { activityCode, activityName } = splitActivityCodeAndName(
    rawCode,
    rawTitle,
    fallbackIndex
  );

  // Inspect bare numbers located between or after date tokens (e.g. "2026-04-01  10  2026-04-11")
  const bareNumsBetween1And2: number[] = [];
  const bareNumsAfter2: number[] = [];
  const bareNumsAfter3: number[] = [];
  const bareNumsAfter4: number[] = [];

  if (dateMatches.length >= 1) {
    const segAfter1 = working
      .slice(dateMatches[0].end, dateMatches[1] ? dateMatches[1].index : working.length)
      .trim();
    for (const tok of segAfter1.split(/\s+/)) {
      const v = tryParseDurationDays(tok, 8, true);
      if (v !== null) bareNumsBetween1And2.push(v);
    }
  }
  if (dateMatches.length >= 2) {
    const segAfter2 = working
      .slice(dateMatches[1].end, dateMatches[2] ? dateMatches[2].index : working.length)
      .trim();
    for (const tok of segAfter2.split(/\s+/)) {
      const v = tryParseDurationDays(tok, 8, true);
      if (v !== null) bareNumsAfter2.push(v);
    }
  }
  if (dateMatches.length >= 3) {
    const segAfter3 = working
      .slice(dateMatches[2].end, dateMatches[3] ? dateMatches[3].index : working.length)
      .trim();
    for (const tok of segAfter3.split(/\s+/)) {
      const v = tryParseDurationDays(tok, 8, true);
      if (v !== null) bareNumsAfter3.push(v);
    }
  }
  if (dateMatches.length >= 4) {
    const segAfter4 = working.slice(dateMatches[3].end).trim();
    for (const tok of segAfter4.split(/\s+/)) {
      const v = tryParseDurationDays(tok, 8, true);
      if (v !== null) bareNumsAfter4.push(v);
    }
  }

  let plannedStartIso: string | undefined;
  let plannedFinishIso: string | undefined;
  let actualStartIso: string | undefined;
  let actualFinishIso: string | undefined;
  let plannedDurationRaw = 0;
  let actualDurationRaw = 0;

  if (explicitDurMatches.length > 0) {
    plannedDurationRaw = parseDurationDays(explicitDurMatches[0][0]);
    if (explicitDurMatches.length > 1) {
      actualDurationRaw = parseDurationDays(explicitDurMatches[1][0], 8, true);
    }
  }

  if (dateMatches.length >= 1) {
    plannedStartIso = dateMatches[0].iso;

    if (bareNumsBetween1And2.length > 0) {
      // Pattern has Planned Duration right after Planned Start
      if (plannedDurationRaw <= 0) {
        const pos = bareNumsBetween1And2.find((n) => n > 0) ?? bareNumsBetween1And2[0];
        plannedDurationRaw = Math.max(1, pos);
      }
      if (dateMatches.length >= 3) {
        const span01 = calculateDurationDaysBetweenDates(
          plannedStartIso,
          dateMatches[1].iso,
          0
        );
        const secondIsPlannedFinish =
          span01 !== null && Math.abs(span01 - plannedDurationRaw) <= 2;

        if (bareNumsAfter2.length > 0 && !secondIsPlannedFinish) {
          // Pattern: Planned Start | Planned Dur | Actual Start | Actual Dur | Actual Finish
          actualStartIso = dateMatches[1].iso;
          if (actualDurationRaw <= 0) actualDurationRaw = bareNumsAfter2[0];
          actualFinishIso = dateMatches[2].iso;
        } else {
          // Pattern: Planned Start | Planned Dur | Planned Finish | Actual Start | [Actual Dur] | [Actual Finish]
          plannedFinishIso = dateMatches[1].iso;
          actualStartIso = dateMatches[2].iso;
          if (dateMatches.length >= 4) actualFinishIso = dateMatches[3].iso;
          if (actualDurationRaw <= 0 && bareNumsAfter3.length > 0) {
            actualDurationRaw = bareNumsAfter3[0];
          }
        }
      } else if (dateMatches.length === 2) {
        const span01 = calculateDurationDaysBetweenDates(
          plannedStartIso,
          dateMatches[1].iso,
          0
        );
        const secondIsPlannedFinish =
          span01 !== null && Math.abs(span01 - plannedDurationRaw) <= 2;

        if (bareNumsAfter2.length > 0 && !secondIsPlannedFinish) {
          actualStartIso = dateMatches[1].iso;
          if (actualDurationRaw <= 0) actualDurationRaw = bareNumsAfter2[0];
        } else {
          plannedFinishIso = dateMatches[1].iso;
          if (!pctMatch && bareNumsAfter2.length > 0 && bareNumsAfter2[0] <= 100) {
            progress = bareNumsAfter2[0];
          }
        }
      }
    } else {
      // Pattern: [Orig Dur] | [Rem Dur] | Planned Start | Planned Finish | [Actual Start] | [Actual Finish]
      if (dateMatches.length >= 2) plannedFinishIso = dateMatches[1].iso;
      if (dateMatches.length >= 3) actualStartIso = dateMatches[2].iso;
      if (dateMatches.length >= 4) actualFinishIso = dateMatches[3].iso;

      if (plannedDurationRaw <= 0) {
        const spanDays = calculateDurationDaysBetweenDates(plannedStartIso, plannedFinishIso, 1);
        const positiveBefore = bareDurationsBeforeFirstDate.filter((n) => n > 0);
        if (positiveBefore.length > 0) {
          const bestBefore =
            spanDays !== null
              ? positiveBefore.find((c) => Math.abs(c - spanDays) <= 2) ?? positiveBefore[0]
              : positiveBefore[0];
          plannedDurationRaw = bestBefore;
        } else if (spanDays !== null) {
          plannedDurationRaw = spanDays;
        } else if (bareNumsAfter2.length > 0 && bareNumsAfter2[0] > 0) {
          plannedDurationRaw = bareNumsAfter2[0];
        }
      }

      // If P6 printed "01-May-26 A" (with 'A' actual suffix), populate actualStartIso and actualDurationRaw
      if (!actualStartIso && dateMatches[0].hasActualFlag) {
        actualStartIso = dateMatches[0].iso;
        if (dateMatches.length >= 2 && dateMatches[1].hasActualFlag) {
          actualFinishIso = dateMatches[1].iso;
          actualDurationRaw =
            calculateDurationDaysBetweenDates(actualStartIso, actualFinishIso, 1) ??
            plannedDurationRaw;
          if (!pctMatch) progress = 100;
        }
      }

      if (actualDurationRaw <= 0 && actualStartIso) {
        if (bareNumsAfter3.length > 0) {
          actualDurationRaw = bareNumsAfter3[0];
        } else if (bareNumsAfter4.length > 0) {
          actualDurationRaw = bareNumsAfter4[0];
        } else if (actualFinishIso) {
          actualDurationRaw =
            calculateDurationDaysBetweenDates(actualStartIso, actualFinishIso, 1) ?? 0;
        }
      }
    }

    if (!pctMatch && bareNumsAfter4.length > 0) {
      const last = bareNumsAfter4[bareNumsAfter4.length - 1];
      if (last >= 0 && last <= 100 && last !== actualDurationRaw) {
        progress = last;
      }
    }
  } else if (plannedDurationRaw <= 0 && bareDurationsBeforeFirstDate.length > 0) {
    const pos = bareDurationsBeforeFirstDate.find((n) => n > 0) ?? bareDurationsBeforeFirstDate[0];
    plannedDurationRaw = Math.max(1, pos);
  }

  // Extract trailing predecessor code tokens if not explicitly labeled "Pred:"
  const predecessors = [...explicitPreds];
  if (predecessors.length === 0) {
    const tailStart =
      dateMatches.length > 0
        ? dateMatches[dateMatches.length - 1].end
        : explicitDurMatches.length > 0
        ? (explicitDurMatches[explicitDurMatches.length - 1].index ?? 0) +
          explicitDurMatches[explicitDurMatches.length - 1][0].length
        : working.length;
    const tailTokens = working
      .slice(tailStart)
      .trim()
      .split(/[,;\s]+/)
      .filter(Boolean);
    for (const tok of tailTokens) {
      const cleanTok = tok.replace(/(?:FS|SS|FF|SF)(?:[+-]\d+[dwmh]?)?$/i, '');
      if (
        isLikelyActivityCode(cleanTok, false) &&
        /[A-Za-z]/.test(cleanTok) &&
        /\d/.test(cleanTok) &&
        cleanTok !== activityCode
      ) {
        predecessors.push(cleanTok);
      }
    }
  }

  return {
    sourceId: activityCode,
    activityCode,
    activityName,
    plannedDurationRaw,
    actualDurationRaw,
    plannedStartIso,
    plannedFinishIso,
    actualStartIso,
    actualFinishIso,
    predecessors,
    progress,
  };
}

/**
 * Parses text lines extracted from a PDF schedule printout (Primavera P6, MS Project, or Excel PDF export).
 */
export function parsePdfScheduleLines(
  lines: string[],
  fileName = 'schedule.pdf'
): ParsedScheduleImportResult {
  const warnings: string[] = [];
  const cleanedLines = lines
    .map((l) => l.replace(/\u00a0/g, ' ').trim())
    .filter((l) => l.length > 2);

  if (cleanedLines.length === 0) {
    warnings.push(
      'No selectable text was found in this PDF. If it is a scanned image PDF, export the schedule as P6 (.xer/.xml), Excel (.xlsx/.csv), or a text-based PDF.'
    );
    return {
      format: 'pdf',
      fileName,
      activities: [],
      warnings,
      summary: summarizeActivities([]),
    };
  }

  // Primary PDF Strategy: Token-sequence PDF schedule line parser (immune to variable word spacing or empty PDF cells)
  const noiseLineRe =
    /^(page\s+\d+|printed\s+on|project\s+id|data\s+date|activity\s+id\s+activity|activity\s+code\s+activity|classic\s+schedule|run\s+date|copyright|©)/i;

  const extracted: Array<NonNullable<ReturnType<typeof parsePdfScheduleLineTokens>>> = [];

  for (const line of cleanedLines) {
    if (noiseLineRe.test(line)) continue;
    const item = parsePdfScheduleLineTokens(line, extracted.length + 1);
    if (item) {
      extracted.push(item);
    }
  }

  if (extracted.length > 0) {
    const startMsList = extracted
      .map((e) => isoToUtcMs(e.plannedStartIso))
      .filter((v): v is number => v !== null);
    const minStart = startMsList.length > 0 ? Math.min(...startMsList) : Date.UTC(2026, 3, 1);
    const baseDateIso = new Date(minStart).toISOString().slice(0, 10);
    let runningOffset = 0;

    const activities: ImportedCpmActivity[] = extracted.map((item) => {
      const resolved = resolvePlannedAndActualSchedule({
        plannedStartIso: item.plannedStartIso,
        plannedFinishIso: item.plannedFinishIso,
        plannedDurationRaw: item.plannedDurationRaw,
        actualStartIso: item.actualStartIso,
        actualFinishIso: item.actualFinishIso,
        actualDurationRaw: item.actualDurationRaw,
        progress: item.progress,
        fallbackBaseDateIso: baseDateIso,
        fallbackOffsetDays: runningOffset,
      });

      const ms = isoToUtcMs(resolved.plannedStartDate);
      const startOffsetDays =
        ms !== null ? Math.max(0, Math.round((ms - minStart) / MS_PER_DAY)) : runningOffset;
      runningOffset = startOffsetDays + resolved.plannedDurationDays;

      return {
        sourceId: item.sourceId,
        activityCode: item.activityCode,
        activityName: item.activityName,
        title: item.activityName,
        discipline: 'PDF Schedule Import',
        durationDays: resolved.plannedDurationDays,
        startOffsetDays,
        dueDate: resolved.plannedFinishDate,
        plannedStartDate: resolved.plannedStartDate,
        plannedDurationDays: resolved.plannedDurationDays,
        plannedFinishDate: resolved.plannedFinishDate,
        actualStartDate: resolved.actualStartDate,
        actualDurationDays: resolved.actualDurationDays,
        actualFinishDate: resolved.actualFinishDate,
        predecessorSourceIds: item.predecessors,
        progress: item.progress,
        status: inferStatus('', item.progress),
        priority: 'High',
        plannedValue: 0,
        actualCost: 0,
      };
    });

    return {
      format: 'pdf',
      fileName,
      activities,
      warnings,
      summary: summarizeActivities(activities),
    };
  }

  // Fallback PDF Strategy: Tabular column split when lines contain only bare numbers without dates or units
  const splitRows = cleanedLines.map((line) =>
    line.includes('|')
      ? line
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean)
      : line
          .split(/\t|\s{2,}/)
          .map((c) => c.trim())
          .filter(Boolean)
  );
  const headerIdx = splitRows.findIndex((r) => r.length >= 2 && detectColumnMap(r) !== null);
  if (headerIdx !== -1) {
    const parsed = parseTabularScheduleRows(splitRows.slice(headerIdx), fileName, 'csv');
    if (parsed.activities.length > 0) {
      return {
        ...parsed,
        format: 'pdf',
        activities: parsed.activities.map((a) => ({
          ...a,
          discipline: a.discipline === 'CSV Schedule' ? 'PDF Schedule Import' : a.discipline,
        })),
      };
    }
  }

  warnings.push(
    'Could not detect structured schedule activities in this PDF. Ensure each activity line contains an activity name plus duration (e.g. "12d") or schedule dates.'
  );

  return {
    format: 'pdf',
    fileName,
    activities: [],
    warnings,
    summary: summarizeActivities([]),
  };
}

export function buildSampleExcelCsvTemplate(): string {
  return [
    'Activity Code,Activity Name,Discipline,Start,Duration,Finish,Predecessors,% Complete,Planned Value,Actual Cost,Priority',
    'A1010,Site Mobilization & Survey Control,Surveying & GIS,2026-04-01,7,2026-04-08,,100,4500000,4200000,High',
    'A1020,Excavation & Dewatering Works,Geotechnical Engineering,2026-04-08,14,2026-04-22,A1010,75,12000000,9800000,Critical',
    'A1030,Bored Cast-in-Situ Pile Foundations,Structural Engineering,2026-04-22,21,2026-05-13,A1020,40,38000000,16500000,Critical',
    'A1040,Utility Relocation & Traffic Diversion,Roads & Highways,2026-04-08,10,2026-04-18,A1010,100,6500000,6100000,Medium',
    'A1050,Pile Cap & Pier Column Reinforcement,Structural Engineering,2026-05-13,18,2026-05-31,"A1030,A1040",0,29000000,0,Critical',
  ].join('\n');
}

export function buildSamplePrimaveraP6Xer(): string {
  return [
    'ERMHDR\t20.12\t2026-04-01\tProject\tadmin\tCivil Engineer Pro\tUSD',
    '%T\tPROJWBS',
    '%F\twbs_id\twbs_name',
    '%R\t100\tSubstructure Works',
    '%R\t200\tSuperstructure Works',
    '%T\tTASK',
    '%F\ttask_id\twbs_id\ttask_code\ttask_name\tstatus_code\ttarget_drtn_hr_cnt\tact_drtn_hr_cnt\tphys_complete_pct\ttarget_start_date\ttarget_end_date\tact_start_date\tact_end_date\ttarget_cost\tact_reg_cost',
    '%R\t1001\t100\tP6-1010\tAbutment Excavation & Lean Concrete\tTK_Complete\t80\t80\t100\t2026-04-01 08:00\t2026-04-11 17:00\t2026-04-01 08:00\t2026-04-11 17:00\t8500000\t8100000',
    '%R\t1002\t100\tP6-1020\tPier Foundation Raft Pouring\tTK_Active\t120\t64\t50\t2026-04-11 08:00\t2026-04-26 17:00\t2026-04-12 08:00\t2026-04-20 17:00\t24000000\t12500000',
    '%R\t1003\t200\tP6-1030\tPrecast PSC Girder Launching\tTK_NotStart\t160\t0\t0\t2026-04-26 08:00\t2026-05-16 17:00\t\t\t42000000\t0',
    '%T\tTASKPRED',
    '%F\ttask_pred_id\ttask_id\tpred_task_id\tpred_type',
    '%R\t1\t1002\t1001\tPR_FS',
    '%R\t2\t1003\t1002\tPR_FS',
    '%E',
  ].join('\n');
}
