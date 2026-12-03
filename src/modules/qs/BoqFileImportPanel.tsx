import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BOQ_IMPORT_ACCEPTED_EXTENSIONS,
  buildSampleBoqCsvTemplate,
  type BoqImportFormat,
  type ImportedBoqItem,
  type ParsedBoqImportResult,
} from '../../engineering/boqFileImport';
import { parseBoqFile } from '../../services/boqFileReader';
import { formatCompactCurrency } from '../../services/dashboardMetrics';
import { CommandButton, StatusPill } from '../../components/ui/TechnicalPrimitives';
import type { ProjectRecord } from '../../types/domain';

interface BoqFileImportPanelProps {
  projects: ProjectRecord[];
  defaultProjectId: string;
  currency: string;
  importing: boolean;
  onCancel: () => void;
  onImport: (payload: {
    projectId: string;
    sourceLabel: string;
    items: ImportedBoqItem[];
  }) => Promise<void>;
}

function formatBadgeLabel(format: BoqImportFormat): string {
  switch (format) {
    case 'excel':
      return 'Excel Workbook';
    case 'csv':
      return 'CSV / TSV Sheet';
    case 'pdf':
      return 'PDF Document';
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

export function BoqFileImportPanel({
  projects,
  defaultProjectId,
  currency,
  importing,
  onCancel,
  onImport,
}: BoqFileImportPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [targetProjectId, setTargetProjectId] = useState(
    defaultProjectId || projects[0]?.id || ''
  );
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedBoqImportResult | null>(null);
  const [items, setItems] = useState<ImportedBoqItem[]>([]);

  const estimatedRawTotal = useMemo(
    () => items.reduce((sum, item) => sum + Math.max(0, item.quantity * item.rate), 0),
    [items]
  );

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setParsing(true);
    setParseError(null);
    try {
      const result = await parseBoqFile(file);
      setParsed(result);
      setItems(result.items);
    } catch (err) {
      setParsed(null);
      setItems([]);
      setParseError(err instanceof Error ? err.message : 'Unable to parse BOQ file.');
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUpdateRow = (index: number, patch: Partial<ImportedBoqItem>) => {
    setItems((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next = { ...row, ...patch };
        const qty = Number.isFinite(Number(next.quantity)) ? Math.max(0, Number(next.quantity)) : 0;
        const rate = Number.isFinite(Number(next.rate)) ? Math.max(0, Number(next.rate)) : 0;
        next.quantity = qty;
        next.rate = rate;
        next.amount = Math.round(qty * rate * 100) / 100;
        return next;
      })
    );
  };

  const handleRemoveRow = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleConfirmImport = async () => {
    if (items.length === 0 || !targetProjectId) return;
    const sourceLabel = parsed
      ? `${formatBadgeLabel(parsed.format)} — ${parsed.fileName}`
      : 'BOQ File Import';
    await onImport({
      projectId: targetProjectId,
      sourceLabel,
      items,
    });
  };

  return (
    <div className="p-3 space-y-3 text-[12px]">
      {/* Target Project & Template Action */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex-1 min-w-[220px]">
          <label
            htmlFor="boq-import-project"
            className="block label-caps text-[var(--cep-text-muted)] mb-1"
          >
            Target Project
          </label>
          <select
            id="boq-import-project"
            value={targetProjectId}
            onChange={(e) => setTargetProjectId(e.target.value)}
            className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() =>
            downloadTextAsset(
              'civil-boq-template.csv',
              buildSampleBoqCsvTemplate(),
              'text/csv;charset=utf-8'
            )
          }
          className="h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[11px] font-mono-tech text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] hover:border-[var(--cep-vector)] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
          Download Excel CSV Template
        </button>
      </div>

      {/* Drag & Drop File Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`border border-dashed rounded-[4px] p-4 text-center transition-colors ${
          dragging
            ? 'border-[var(--cep-vector)] bg-[var(--cep-surface-alt)]'
            : 'border-[var(--cep-border)] bg-[var(--cep-canvas)]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={BOQ_IMPORT_ACCEPTED_EXTENSIONS}
          onChange={(e) => void handleFile(e.target.files?.[0])}
          className="hidden"
          data-testid="boq-file-input"
        />

        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center gap-2 text-[var(--cep-vector)]">
            <FileSpreadsheet className="h-5 w-5" />
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[13px] font-semibold text-[var(--cep-text)]">
              {parsing
                ? 'Extracting BOQ line items...'
                : 'Drop PDF or Excel BOQ file here, or click to browse'}
            </div>
            <div className="text-[11px] text-[var(--cep-text-muted)] mt-0.5">
              Supports Excel (<span className="font-mono-tech">.xlsx, .xls</span>), CSV/TSV (
              <span className="font-mono-tech">.csv, .tsv</span>), and text-based PDF BOQ sheets (
              <span className="font-mono-tech">.pdf</span>).
            </div>
          </div>
          <CommandButton
            type="button"
            variant="secondary"
            size="sm"
            disabled={parsing}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            {parsing ? 'Reading File...' : 'Select PDF / Excel File'}
          </CommandButton>
        </div>
      </div>

      {parseError ? (
        <div className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)] px-3 py-2 rounded-[4px] text-[12px] flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{parseError}</span>
        </div>
      ) : null}

      {parsed ? (
        <div className="space-y-2.5">
          {/* Parse Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone="vector">{formatBadgeLabel(parsed.format)}</StatusPill>
              <span className="font-mono-tech text-[11px] font-semibold text-[var(--cep-text)]">
                {parsed.fileName}
              </span>
              {parsed.sheetName ? (
                <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-muted)]">
                  Sheet: {parsed.sheetName}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-3 font-mono-tech text-[11px] tabular-nums">
              <span className="text-[var(--cep-text-secondary)]">
                <strong className="text-[var(--cep-text)]">{items.length}</strong> items ready
              </span>
              <span className="text-[var(--cep-vector)] font-semibold">
                Est. Raw: {formatCompactCurrency(estimatedRawTotal, currency)}
              </span>
            </div>
          </div>

          {parsed.warnings.length > 0 ? (
            <div className="border border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)] px-3 py-2 rounded-[4px] text-[11.5px] space-y-0.5">
              {parsed.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          ) : null}

          {/* Editable Preview Grid Before Import */}
          {items.length > 0 ? (
            <div className="border border-[var(--cep-border)] rounded-[4px] overflow-hidden">
              <div className="px-2.5 py-1.5 bg-[var(--cep-surface-alt)] border-b border-[var(--cep-border)] flex items-center justify-between text-[10.5px] font-mono-tech text-[var(--cep-text-muted)]">
                <span>REVIEW &amp; EDIT EXTRACTED BOQ ROWS BEFORE IMPORT</span>
                <span>All rates start locked (Draft) until verified</span>
              </div>
              <div className="max-h-[280px] overflow-auto bg-[var(--cep-canvas)]">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[var(--cep-header-row)] border-b border-[var(--cep-border)] text-[10px] uppercase tracking-wide text-[var(--cep-text-muted)]">
                    <tr>
                      <th className="px-2 py-1.5 w-[72px]">Item No</th>
                      <th className="px-2 py-1.5 w-[110px]">Category</th>
                      <th className="px-2 py-1.5 min-w-[200px]">Description</th>
                      <th className="px-2 py-1.5 w-[64px]">Unit</th>
                      <th className="px-2 py-1.5 w-[78px] text-right">Qty</th>
                      <th className="px-2 py-1.5 w-[92px] text-right">Rate ({currency})</th>
                      <th className="px-2 py-1.5 w-[68px]">Type</th>
                      <th className="px-1.5 py-1.5 w-[34px] text-center">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cep-border-subtle)]">
                    {items.map((row, idx) => (
                      <tr key={`${row.itemNo}-${idx}`} className="hover:bg-[var(--cep-surface)]">
                        <td className="p-1">
                          <input
                            type="text"
                            value={row.itemNo}
                            onChange={(e) => handleUpdateRow(idx, { itemNo: e.target.value })}
                            aria-label={`Row ${idx + 1} Item No`}
                            className="w-full h-7 px-1.5 font-mono-tech rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                          />
                        </td>
                        <td className="p-1">
                          <input
                            type="text"
                            value={row.category}
                            onChange={(e) => handleUpdateRow(idx, { category: e.target.value })}
                            aria-label={`Row ${idx + 1} Category`}
                            className="w-full h-7 px-1.5 rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                          />
                        </td>
                        <td className="p-1">
                          <input
                            type="text"
                            value={row.description}
                            onChange={(e) => handleUpdateRow(idx, { description: e.target.value })}
                            aria-label={`Row ${idx + 1} Description`}
                            className="w-full h-7 px-1.5 rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                          />
                        </td>
                        <td className="p-1">
                          <input
                            type="text"
                            value={row.unit}
                            onChange={(e) => handleUpdateRow(idx, { unit: e.target.value })}
                            aria-label={`Row ${idx + 1} Unit`}
                            className="w-full h-7 px-1.5 font-mono-tech rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                          />
                        </td>
                        <td className="p-1">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={row.quantity}
                            onChange={(e) =>
                              handleUpdateRow(idx, { quantity: Number(e.target.value) || 0 })
                            }
                            aria-label={`Row ${idx + 1} Quantity`}
                            className="w-full h-7 px-1.5 text-right font-mono-tech tabular-nums rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                          />
                        </td>
                        <td className="p-1">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={row.rate}
                            onChange={(e) =>
                              handleUpdateRow(idx, { rate: Number(e.target.value) || 0 })
                            }
                            aria-label={`Row ${idx + 1} Rate`}
                            className="w-full h-7 px-1.5 text-right font-mono-tech tabular-nums rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                          />
                        </td>
                        <td className="p-1">
                          <select
                            value={row.isNSI ? 'NSI' : 'MRS'}
                            onChange={(e) =>
                              handleUpdateRow(idx, { isNSI: e.target.value === 'NSI' })
                            }
                            aria-label={`Row ${idx + 1} Rate Type`}
                            className="w-full h-7 px-1 font-mono-tech text-[10.5px] rounded border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
                          >
                            <option value="NSI">NSI</option>
                            <option value="MRS">MRS</option>
                          </select>
                        </td>
                        <td className="p-1 text-center">
                          <button
                            type="button"
                            aria-label={`Remove row ${row.itemNo}`}
                            onClick={() => handleRemoveRow(idx)}
                            className="p-1 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Footer Actions */}
      <div className="flex items-center justify-end gap-2 border-t border-[var(--cep-border)] pt-2.5">
        <CommandButton type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </CommandButton>
        <CommandButton
          type="button"
          variant="primary"
          size="sm"
          disabled={importing || parsing || items.length === 0 || !targetProjectId}
          onClick={() => void handleConfirmImport()}
        >
          <Upload className="h-3.5 w-3.5" />
          {importing
            ? 'Importing...'
            : `Import ${items.length} BOQ Item${items.length === 1 ? '' : 's'}`}
        </CommandButton>
      </div>
    </div>
  );
}
