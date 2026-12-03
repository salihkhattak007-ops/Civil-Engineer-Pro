import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildSampleExcelCsvTemplate,
  buildSamplePrimaveraP6Xer,
  calculateFinishDateFromStartAndDuration,
  computeScheduleEnvelope,
  SCHEDULE_IMPORT_ACCEPTED_EXTENSIONS,
  type ImportedCpmActivity,
  type ParsedScheduleImportResult,
  type ScheduleImportFormat,
} from '../../engineering/cpmScheduleImport';
import { parseScheduleFile } from '../../services/cpmScheduleFileReader';
import { CommandButton, StatusPill } from '../../components/ui/TechnicalPrimitives';

function formatBadgeLabel(format: ScheduleImportFormat): string {
  switch (format) {
    case 'p6-xer':
      return 'Primavera P6 (.xer)';
    case 'p6-xml':
      return 'P6 / MS Project (.xml)';
    case 'excel':
      return 'Excel Workbook';
    case 'csv':
      return 'CSV / TSV Spreadsheet';
    case 'pdf':
      return 'PDF Schedule';
  }
}

function downloadTextAsset(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function CpmScheduleImportPanel({
  existingTaskCount,
  importing,
  onCancel,
  onImport,
}: {
  existingTaskCount: number;
  importing: boolean;
  onCancel: () => void;
  onImport: (
    activities: ImportedCpmActivity[],
    options: { replaceExisting: boolean; syncProjectDates: boolean; sourceLabel: string }
  ) => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedScheduleImportResult | null>(null);
  const [activities, setActivities] = useState<ImportedCpmActivity[]>([]);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [syncProjectDates, setSyncProjectDates] = useState(true);

  const envelope = useMemo(() => computeScheduleEnvelope(activities), [activities]);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setParsing(true);
    setParseError(null);
    try {
      const result = await parseScheduleFile(file);
      setParsed(result);
      setActivities(result.activities);
    } catch (err) {
      setParsed(null);
      setActivities([]);
      setParseError(err instanceof Error ? err.message : 'Unable to parse schedule file.');
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveRow = (index: number) => {
    setActivities((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateRow = (index: number, patch: Partial<ImportedCpmActivity>) => {
    setActivities((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const next = { ...item, ...patch };
        if (patch.activityCode !== undefined) {
          next.sourceId = patch.activityCode;
        }
        if (patch.activityName !== undefined) {
          next.title = patch.activityName;
        }
        const pDur = Math.max(1, Math.trunc(Number(next.plannedDurationDays) || 1));
        next.plannedDurationDays = pDur;
        next.durationDays = pDur;
        next.plannedFinishDate =
          calculateFinishDateFromStartAndDuration(next.plannedStartDate, pDur) ||
          next.plannedFinishDate;
        next.dueDate = next.plannedFinishDate;

        return next;
      })
    );
  };

  const handleConfirmImport = async () => {
    if (activities.length === 0) return;
    const sourceLabel = parsed
      ? `${formatBadgeLabel(parsed.format)} — ${parsed.fileName}`
      : 'Schedule File Import';
    await onImport(activities, { replaceExisting, syncProjectDates, sourceLabel });
  };

  return (
    <div className="p-3 space-y-3">
      {/* Supported Formats & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          void handleFile(dropped);
        }}
        className={`border border-dashed rounded-[4px] p-4 text-center transition-colors ${
          dragging
            ? 'border-[var(--cep-vector)] bg-[var(--cep-vector-bg)]'
            : 'border-[var(--cep-border)] bg-[var(--cep-canvas)]'
        }`}
      >
        <input
          ref={fileInputRef}
          id="cpm-schedule-file-input"
          data-testid="cpm-schedule-file-input"
          type="file"
          accept={SCHEDULE_IMPORT_ACCEPTED_EXTENSIONS}
          onChange={(e) => void handleFile(e.target.files?.[0])}
          className="sr-only"
        />

        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center gap-2 text-[var(--cep-vector)]">
            <Layers className="h-4 w-4" />
            <FileSpreadsheet className="h-4 w-4" />
            <FileText className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[12.5px] font-medium text-[var(--cep-text)]">
              Upload Primavera P6, Excel, or PDF Schedule File
            </p>
            <p className="text-[11px] text-[var(--cep-text-muted)] mt-0.5">
              Extracts Project Start &amp; Finish Dates, Activity Code &amp; Name, Start +
              Duration → Finish, and % Complete.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <CommandButton
              type="button"
              variant="primary"
              size="sm"
              disabled={parsing || importing}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {parsing ? 'Parsing Schedule...' : 'Choose Schedule File'}
            </CommandButton>
            <CommandButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                downloadTextAsset(
                  'cpm-schedule-template.csv',
                  buildSampleExcelCsvTemplate(),
                  'text/csv;charset=utf-8'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Excel Template (.csv)
            </CommandButton>
            <CommandButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                downloadTextAsset(
                  'primavera-p6-sample.xer',
                  buildSamplePrimaveraP6Xer(),
                  'text/plain;charset=utf-8'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Sample P6 (.xer)
            </CommandButton>
          </div>
        </div>
      </div>

      {parseError ? (
        <div
          role="alert"
          className="border border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] px-3 py-2 rounded-[4px] text-[12px] text-[var(--cep-err)] flex items-start gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{parseError}</span>
        </div>
      ) : null}

      {parsed ? (
        <div className="space-y-2.5">
          {/* Extracted File Schedule Start, Finish & Total Days Envelope */}
          <div className="border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <StatusPill tone="vector">{formatBadgeLabel(parsed.format)}</StatusPill>
                <span className="font-mono-tech text-[11px] text-[var(--cep-text)] truncate max-w-[220px]">
                  {parsed.fileName}
                </span>
                <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)]">
                  {activities.length} activities ·{' '}
                  {activities.reduce((sum, a) => sum + a.predecessorSourceIds.length, 0)} links
                </span>
              </div>
              {envelope.projectStartDate && envelope.projectFinishDate ? (
                <div className="inline-flex items-center gap-1.5 font-mono-tech text-[11px] text-[var(--cep-vector)] bg-[var(--cep-vector-bg)] border border-[var(--cep-vector-border)] px-2 py-0.5 rounded-[3px]">
                  <Calendar className="h-3 w-3" />
                  <span>
                    File Schedule: {envelope.projectStartDate} → {envelope.projectFinishDate} (
                    {envelope.projectDurationDays} days)
                  </span>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-[var(--cep-border)]">
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--cep-text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncProjectDates}
                  onChange={(e) => setSyncProjectDates(e.target.checked)}
                  className="accent-[var(--cep-vector)]"
                />
                Update project Start &amp; Finish Dates from file (
                {envelope.projectStartDate ?? '—'} → {envelope.projectFinishDate ?? '—'})
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--cep-text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                  className="accent-[var(--cep-vector)]"
                />
                Replace existing project tasks ({existingTaskCount})
              </label>
            </div>
          </div>

          {parsed.warnings.length > 0 ? (
            <div className="border border-[var(--cep-warn-border)] bg-[var(--cep-warn-bg)] px-3 py-2 rounded-[4px] text-[11.5px] text-[var(--cep-warn)] space-y-1">
              {parsed.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          ) : null}

          {activities.length > 0 ? (
            <div className="border border-[var(--cep-border)] rounded-[4px] overflow-x-auto max-h-[270px] overflow-y-auto bg-[var(--cep-canvas)]">
              <table className="w-full text-left border-collapse text-[11px] min-w-[600px]">
                <thead className="bg-[var(--cep-header-row)] text-[var(--cep-text-muted)] sticky top-0 border-b border-[var(--cep-border)]">
                  <tr>
                    <th className="px-2 py-1.5 font-semibold">Activity Code</th>
                    <th className="px-2 py-1.5 font-semibold">Activity Name</th>
                    <th className="px-2 py-1.5 font-semibold">Start</th>
                    <th className="px-2 py-1.5 font-semibold text-right">Duration (d)</th>
                    <th className="px-2 py-1.5 font-semibold">Finish (Calc)</th>
                    <th className="px-2 py-1.5 font-semibold text-right">%</th>
                    <th className="px-2 py-1.5 font-semibold text-right">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--cep-border)]">
                  {activities.map((item, idx) => (
                    <tr key={`${item.sourceId}-${idx}`} className="hover:bg-[var(--cep-surface)]">
                      <td className="px-2 py-1 font-mono-tech text-[var(--cep-vector)] whitespace-nowrap">
                        <input
                          type="text"
                          aria-label={`Activity code for row ${idx + 1}`}
                          value={item.activityCode}
                          onChange={(e) =>
                            handleUpdateRow(idx, { activityCode: e.target.value })
                          }
                          className="w-20 h-6 px-1 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-vector)]"
                        />
                      </td>
                      <td className="px-2 py-1 text-[var(--cep-text)]">
                        <input
                          type="text"
                          aria-label={`Activity name for ${item.activityCode}`}
                          value={item.activityName}
                          onChange={(e) =>
                            handleUpdateRow(idx, { activityName: e.target.value })
                          }
                          className="w-44 h-6 px-1.5 text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="date"
                          aria-label={`Start date for ${item.activityCode}`}
                          value={item.plannedStartDate}
                          onChange={(e) =>
                            handleUpdateRow(idx, { plannedStartDate: e.target.value })
                          }
                          className="w-30 h-6 px-1 font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                        />
                      </td>
                      <td className="px-2 py-1 text-right">
                        <input
                          type="number"
                          min={1}
                          aria-label={`Duration for ${item.activityCode}`}
                          value={item.plannedDurationDays}
                          onChange={(e) =>
                            handleUpdateRow(idx, {
                              plannedDurationDays: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-14 h-6 px-1 text-right font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                        />
                      </td>
                      <td className="px-2 py-1 font-mono-tech text-[var(--cep-vector)] whitespace-nowrap">
                        {item.plannedFinishDate || '—'}
                      </td>
                      <td className="px-2 py-1 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          aria-label={`Progress percentage for ${item.activityCode}`}
                          value={item.progress}
                          onChange={(e) =>
                            handleUpdateRow(idx, {
                              progress: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-14 h-6 px-1 text-right font-mono-tech text-[11px] rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                        />
                      </td>
                      <td className="px-2 py-1 text-right">
                        <button
                          type="button"
                          aria-label={`Remove imported row ${item.activityCode}`}
                          onClick={() => handleRemoveRow(idx)}
                          className="p-0.5 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
        <CommandButton type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </CommandButton>
        <CommandButton
          type="button"
          variant="primary"
          size="sm"
          disabled={importing || parsing || activities.length === 0}
          onClick={() => void handleConfirmImport()}
        >
          <Upload className="h-3.5 w-3.5" />
          {importing
            ? 'Importing to CPM...'
            : `Import ${activities.length} ${activities.length === 1 ? 'Activity' : 'Activities'}`}
        </CommandButton>
      </div>
    </div>
  );
}
