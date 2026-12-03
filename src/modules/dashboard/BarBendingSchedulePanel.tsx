import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Download, Plus, Trash2 } from 'lucide-react';
import {
  BBS_SHAPE_SPECS,
  buildBbsScheduleCsv,
  computeBbsLineItem,
  createDefaultBbsSeedItems,
  REBAR_DIAMETERS_MM,
  summarizeBbsSchedule,
  type BbsItemInput,
  type BbsShapeCode,
  type RebarDiameterMm,
} from '../../services/barBendingSchedule';
import type { CalculationRecord, ProjectRecord } from '../../types/domain';

interface BarBendingSchedulePanelProps {
  targetProject: ProjectRecord | null;
  onSaveCalculation: (input: {
    projectId: string;
    module: CalculationRecord['module'];
    title: string;
    code: string;
    inputs: Record<string, number | string>;
    results: Record<string, number | string>;
    status: CalculationRecord['status'];
  }) => Promise<CalculationRecord>;
}

function ShapeSchematicSvg({
  shape,
  dimA,
  dimB,
  dia,
  cutLengthMm,
}: {
  shape: BbsShapeCode;
  dimA: number;
  dimB: number;
  dia: RebarDiameterMm;
  cutLengthMm: number;
}) {
  return (
    <svg
      viewBox="0 0 220 100"
      role="img"
      aria-label={`${BBS_SHAPE_SPECS[shape].label} bending diagram`}
      className="w-full h-[96px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-bg)]"
    >
      {/* Subtle blueprint guide grid */}
      <line x1="0" y1="50" x2="220" y2="50" stroke="var(--cep-border-subtle)" strokeDasharray="3 3" />
      <line x1="110" y1="0" x2="110" y2="100" stroke="var(--cep-border-subtle)" strokeDasharray="3 3" />

      {shape === 'straight' ? (
        <>
          <line
            x1="24"
            y1="52"
            x2="196"
            y2="52"
            stroke="var(--cep-vector)"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <text
            x="110"
            y="38"
            textAnchor="middle"
            fill="var(--cep-text)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            A = {dimA} mm {dimB > 0 ? `+ B = ${dimB} mm` : ''}
          </text>
        </>
      ) : null}

      {shape === 'l_bar' ? (
        <>
          <path
            d="M 42 22 L 42 70 Q 42 76 48 76 L 184 76"
            fill="none"
            stroke="var(--cep-vector)"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <text x="52" y="48" fill="var(--cep-text)" fontSize="9.5" fontFamily="var(--font-mono)">
            B = {dimB}
          </text>
          <text
            x="116"
            y="67"
            textAnchor="middle"
            fill="var(--cep-text)"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
          >
            A = {dimA} mm (90° − 2d)
          </text>
        </>
      ) : null}

      {shape === 'u_bar' ? (
        <>
          <path
            d="M 42 24 L 42 68 Q 42 74 48 74 L 172 74 Q 178 74 178 68 L 178 24"
            fill="none"
            stroke="var(--cep-vector)"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <text x="50" y="48" fill="var(--cep-text)" fontSize="9.5" fontFamily="var(--font-mono)">
            B={dimB}
          </text>
          <text x="142" y="48" fill="var(--cep-text)" fontSize="9.5" fontFamily="var(--font-mono)">
            B={dimB}
          </text>
          <text
            x="110"
            y="64"
            textAnchor="middle"
            fill="var(--cep-text)"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
          >
            A = {dimA} mm
          </text>
        </>
      ) : null}

      {shape === 'stirrup_135' ? (
        <>
          <rect
            x="50"
            y="16"
            width="120"
            height="60"
            rx="7"
            fill="none"
            stroke="var(--cep-vector)"
            strokeWidth="3.5"
          />
          {/* 135-degree seismic hooks */}
          <path
            d="M 56 20 L 70 33 M 54 25 L 66 37"
            stroke="var(--cep-warn)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <text
            x="110"
            y="45"
            textAnchor="middle"
            fill="var(--cep-text)"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
          >
            {dimA} × {dimB} mm
          </text>
          <text
            x="110"
            y="60"
            textAnchor="middle"
            fill="var(--cep-warn)"
            fontSize="8.5"
            fontFamily="var(--font-mono)"
          >
            135° Hooks (10d)
          </text>
        </>
      ) : null}

      {/* Bottom cut-length telemetry strip */}
      <text
        x="110"
        y="92"
        textAnchor="middle"
        fill="var(--cep-ok)"
        fontSize="9.5"
        fontWeight="700"
        fontFamily="var(--font-mono)"
      >
        Ø{dia} · Cut Length = {cutLengthMm.toLocaleString('en-US')} mm
      </text>
    </svg>
  );
}

export function BarBendingSchedulePanel({
  targetProject,
  onSaveCalculation,
}: BarBendingSchedulePanelProps) {
  const [items, setItems] = useState<BbsItemInput[]>(() => createDefaultBbsSeedItems());
  const [member, setMember] = useState<string>('Deck Girder Main');
  const [shape, setShape] = useState<BbsShapeCode>('l_bar');
  const [diameterMm, setDiameterMm] = useState<RebarDiameterMm>(16);
  const [dimARaw, setDimARaw] = useState<string>('3800');
  const [dimBRaw, setDimBRaw] = useState<string>('450');
  const [coverRaw, setCoverRaw] = useState<string>('40');
  const [countRaw, setCountRaw] = useState<string>('12');
  const [saving, setSaving] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const parsedA = Math.max(50, Number(dimARaw) || 0);
  const parsedB = Math.max(0, Number(dimBRaw) || 0);
  const parsedCover = Math.max(0, Number(coverRaw) || 0);
  const parsedCount = Math.max(1, Math.round(Number(countRaw) || 1));

  const previewLine = useMemo(
    () =>
      computeBbsLineItem({
        id: 'preview',
        barMark: `BM-${String(items.length + 1).padStart(2, '0')}`,
        member: member.trim() || 'Structural Member',
        shape,
        diameterMm,
        dimAMm: parsedA,
        dimBMm: parsedB,
        coverMm: parsedCover,
        count: parsedCount,
      }),
    [items.length, member, shape, diameterMm, parsedA, parsedB, parsedCover, parsedCount]
  );

  const summary = useMemo(() => summarizeBbsSchedule(items), [items]);
  const shapeSpec = BBS_SHAPE_SPECS[shape];

  const handleAddBarMark = () => {
    const nextIdx = items.length + 1;
    const nextItem: BbsItemInput = {
      id: `bbs-${Date.now()}-${nextIdx}`,
      barMark: `BM-${String(nextIdx).padStart(2, '0')}`,
      member: member.trim() || 'Structural Member',
      shape,
      diameterMm,
      dimAMm: parsedA,
      dimBMm: parsedB,
      coverMm: shapeSpec.usesCover ? parsedCover : 0,
      count: parsedCount,
    };
    setItems((prev) => [...prev, nextItem]);
    setStatusNotice(`Added ${nextItem.barMark} (Ø${nextItem.diameterMm}, Cut ${previewLine.cutLengthMm} mm)`);
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleExportBbsCsv = () => {
    if (summary.items.length === 0) return;
    const code = targetProject?.code ?? 'PORTFOLIO';
    const csv = buildBbsScheduleCsv(summary, code);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `CEP-BBS-${code}-${stamp}.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setStatusNotice(`Exported ${filename} (${summary.items.length} bar marks)`);
  };

  const handleSaveBbsToLog = async () => {
    if (!targetProject || summary.items.length === 0) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      const diaBreakdown = summary.byDiameter
        .map((d) => `Ø${d.diameterMm}: ${d.totalWeightKg} kg (${d.stockBars12m}×12m)`)
        .join(' | ');
      await onSaveCalculation({
        projectId: targetProject.id,
        module: 'Structural',
        title: `Bar Bending Schedule (${summary.items.length} Bar Marks · ${summary.grandTotalTonnes} MT)`,
        code: `${targetProject.designCode} · ACI 315 / BS 8666`,
        inputs: {
          barMarks: summary.items.length,
          diameters: summary.byDiameter.map((d) => `Ø${d.diameterMm}`).join(', '),
          steelDensity: '7,850 kg/m³',
        },
        results: {
          grandTotalLengthM: `${summary.grandTotalLengthM} m`,
          grandTotalWeightKg: `${summary.grandTotalWeightKg} kg`,
          grandTotalTonnes: `${summary.grandTotalTonnes} MT`,
          stockBars12m: `${summary.totalStockBars12m} bars`,
          diameterSummary: diaBreakdown,
        },
        status: 'Verified',
      });
      setStatusNotice(`Saved BBS (${summary.grandTotalTonnes} MT) to ${targetProject.code} Calculations Log`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Failed to save Bar Bending Schedule.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="pro-bbs-panel" className="p-3.5 space-y-3.5">
      {/* Top Builder Row: Shape Selector + Inputs + Live SVG Schematic */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-8 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Rebar bend shapes">
              {(Object.keys(BBS_SHAPE_SPECS) as BbsShapeCode[]).map((shapeKey) => (
                <button
                  key={shapeKey}
                  type="button"
                  aria-pressed={shape === shapeKey}
                  onClick={() => {
                    setShape(shapeKey);
                    if (shapeKey === 'stirrup_135') {
                      setDiameterMm(10);
                      setDimARaw('500');
                      setDimBRaw('500');
                      setCoverRaw('40');
                    } else if (shapeKey === 'straight') {
                      setDimARaw('6000');
                      setDimBRaw('600');
                    }
                  }}
                  className={`px-2 py-1 rounded-[4px] border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    shape === shapeKey
                      ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                      : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)]'
                  }`}
                >
                  {BBS_SHAPE_SPECS[shapeKey].code} · {BBS_SHAPE_SPECS[shapeKey].label.split(' ')[0]}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1" role="group" aria-label="Rebar diameter">
              {REBAR_DIAMETERS_MM.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={diameterMm === d}
                  onClick={() => setDiameterMm(d)}
                  className={`px-1.5 py-0.5 rounded-[3px] border font-mono-tech text-[10.5px] cursor-pointer transition-colors ${
                    diameterMm === d
                      ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)] font-bold'
                      : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                  }`}
                >
                  Ø{d}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <label className="col-span-2 sm:col-span-2 block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)]">Member / Location</span>
              <input
                data-testid="bbs-member-input"
                type="text"
                value={member}
                onChange={(e) => setMember(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2 py-1 text-[12px] text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] truncate block">
                {shapeSpec.dimALabel}
              </span>
              <input
                data-testid="bbs-dim-a-input"
                type="text"
                inputMode="numeric"
                value={dimARaw}
                onChange={(e) => setDimARaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2 py-1 font-mono-tech text-[12.5px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] truncate block">
                {shapeSpec.dimBLabel}
              </span>
              <input
                data-testid="bbs-dim-b-input"
                type="text"
                inputMode="numeric"
                value={dimBRaw}
                onChange={(e) => setDimBRaw(e.target.value)}
                className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2 py-1 font-mono-tech text-[12.5px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {shapeSpec.usesCover ? (
                <label className="block space-y-1">
                  <span className="label-caps text-[var(--cep-text-muted)]">Cov.</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={coverRaw}
                    onChange={(e) => setCoverRaw(e.target.value)}
                    className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-1.5 py-1 font-mono-tech text-[12.5px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
                  />
                </label>
              ) : null}
              <label className={shapeSpec.usesCover ? 'block space-y-1' : 'col-span-2 block space-y-1'}>
                <span className="label-caps text-[var(--cep-text-muted)]">Nos</span>
                <input
                  data-testid="bbs-count-input"
                  type="text"
                  inputMode="numeric"
                  value={countRaw}
                  onChange={(e) => setCountRaw(e.target.value)}
                  className="w-full rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2 py-1 font-mono-tech text-[12.5px] tabular-nums text-[var(--cep-text)] focus:border-[var(--cep-vector)] focus:outline-none"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Right 4 Cols: Live Shape Schematic + Add Button */}
        <div className="lg:col-span-4 flex flex-col justify-between gap-2">
          <ShapeSchematicSvg
            shape={shape}
            dimA={parsedA}
            dimB={parsedB}
            dia={diameterMm}
            cutLengthMm={previewLine.cutLengthMm}
          />
          <button
            type="button"
            data-testid="bbs-add-bar-btn"
            onClick={handleAddBarMark}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add {previewLine.barMark} ({previewLine.totalWeightKg} kg)
          </button>
        </div>
      </div>

      {/* Live Bar Bending Schedule Table */}
      <div className="overflow-x-auto border border-[var(--cep-border)] rounded-[4px]">
        <table className="w-full text-left border-collapse text-[11.5px]">
          <thead>
            <tr className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] font-mono-tech text-[10px] uppercase tracking-wider text-[var(--cep-text-muted)]">
              <th className="px-2.5 py-1.5">Mark</th>
              <th className="px-2.5 py-1.5">Member</th>
              <th className="px-2.5 py-1.5">Shape</th>
              <th className="px-2.5 py-1.5 text-right">Dia</th>
              <th className="px-2.5 py-1.5 text-right">Nos</th>
              <th className="px-2.5 py-1.5 text-right">Cut Len</th>
              <th className="px-2.5 py-1.5 text-right">Total (m)</th>
              <th className="px-2.5 py-1.5 text-right">Weight (kg)</th>
              <th className="px-2.5 py-1.5 text-right">12m Bars</th>
              <th className="px-2 py-1.5 w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cep-border-subtle)]">
            {summary.items.map((item) => (
              <tr
                key={item.id}
                data-testid={`bbs-row-${item.barMark}`}
                className="hover:bg-[var(--cep-surface-alt)] transition-colors"
              >
                <td className="px-2.5 py-1.5 font-mono-tech font-semibold text-[var(--cep-vector)] whitespace-nowrap">
                  {item.barMark}
                </td>
                <td className="px-2.5 py-1.5 text-[var(--cep-text)] max-w-[180px] truncate">
                  {item.member}
                </td>
                <td
                  title={item.formulaSummary}
                  className="px-2.5 py-1.5 font-mono-tech text-[10.5px] text-[var(--cep-text-muted)] whitespace-nowrap"
                >
                  {BBS_SHAPE_SPECS[item.shape].code}
                </td>
                <td className="px-2.5 py-1.5 font-mono-tech tabular-nums text-right text-[var(--cep-text)] whitespace-nowrap">
                  Ø{item.diameterMm}
                </td>
                <td className="px-2.5 py-1.5 font-mono-tech tabular-nums text-right text-[var(--cep-text-secondary)]">
                  {item.count}
                </td>
                <td className="px-2.5 py-1.5 font-mono-tech tabular-nums text-right text-[var(--cep-text-secondary)] whitespace-nowrap">
                  {item.cutLengthMm.toLocaleString('en-US')} mm
                </td>
                <td className="px-2.5 py-1.5 font-mono-tech tabular-nums text-right text-[var(--cep-text-secondary)]">
                  {item.totalLengthM.toFixed(2)}
                </td>
                <td className="px-2.5 py-1.5 font-mono-tech font-semibold tabular-nums text-right text-[var(--cep-ok)]">
                  {item.totalWeightKg.toFixed(1)}
                </td>
                <td className="px-2.5 py-1.5 font-mono-tech tabular-nums text-right text-[var(--cep-text-muted)]">
                  {item.stockBars12m}
                </td>
                <td className="px-2 py-1.5 text-right">
                  <button
                    type="button"
                    aria-label={`Remove ${item.barMark}`}
                    onClick={() => handleRemoveItem(item.id)}
                    className="p-0.5 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Diameter-Wise Steel Tonnage Summary + Export / Save Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--cep-border-subtle)] pt-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tech text-[11px] tabular-nums">
          <span className="text-[var(--cep-text)] font-bold" data-testid="bbs-total-tonnage">
            Total Steel: {summary.grandTotalWeightKg.toLocaleString('en-US')} kg ({summary.grandTotalTonnes} MT)
          </span>
          <span className="text-[var(--cep-text-muted)]">
            · {summary.totalStockBars12m} × 12m stock bars
          </span>
          {summary.byDiameter.map((sub) => (
            <span key={sub.diameterMm} className="text-[var(--cep-vector)]">
              Ø{sub.diameterMm}: {sub.totalWeightKg.toFixed(0)} kg
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusNotice ? (
            <span
              data-testid="bbs-status-notice"
              className="font-mono-tech text-[11px] text-[var(--cep-ok)]"
            >
              {statusNotice}
            </span>
          ) : null}
          <button
            type="button"
            data-testid="bbs-export-csv-btn"
            disabled={summary.items.length === 0}
            onClick={handleExportBbsCsv}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-2.5 py-1 text-[11px] font-medium text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] cursor-pointer disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export BBS CSV
          </button>
          <button
            type="button"
            data-testid="bbs-save-log-btn"
            disabled={!targetProject || summary.items.length === 0 || saving}
            onClick={() => void handleSaveBbsToLog()}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--cep-vector)] hover:border-[var(--cep-vector)] cursor-pointer disabled:opacity-40"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            {saving ? 'Saving…' : 'Save BBS to Log'}
          </button>
        </div>
      </div>
    </div>
  );
}
