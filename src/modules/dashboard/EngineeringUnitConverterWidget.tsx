import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Copy, RotateCcw } from 'lucide-react';
import {
  convertEngineeringUnit,
  convertToAllUnitsInCategory,
  ENGINEERING_CONVERTER_PRESETS,
  ENGINEERING_UNIT_CATEGORIES,
  getUnitCategory,
  parseEngineeringInput,
  type EngineeringPreset,
  type UnitCategoryId,
} from '../../services/engineeringUnitConverter';
import type { UnitSystem } from '../../types/domain';

interface EngineeringUnitConverterWidgetProps {
  unitSystem?: UnitSystem;
}

export function EngineeringUnitConverterWidget({
  unitSystem = 'SI',
}: EngineeringUnitConverterWidgetProps) {
  const initialCategory = getUnitCategory('length');
  const [categoryId, setCategoryId] = useState<UnitCategoryId>('length');
  const [fromUnitId, setFromUnitId] = useState<string>(
    unitSystem === 'Imperial' ? initialCategory.defaultToId : initialCategory.defaultFromId
  );
  const [toUnitId, setToUnitId] = useState<string>(
    unitSystem === 'Imperial' ? initialCategory.defaultFromId : initialCategory.defaultToId
  );
  const [rawInput, setRawInput] = useState<string>(initialCategory.defaultSampleValue);
  const [copied, setCopied] = useState(false);

  const activeCategory = useMemo(() => getUnitCategory(categoryId), [categoryId]);
  const parsed = useMemo(() => parseEngineeringInput(rawInput), [rawInput]);

  const conversion = useMemo(() => {
    if (!parsed.valid || parsed.value === null) return null;
    try {
      return convertEngineeringUnit(parsed.value, fromUnitId, toUnitId, categoryId);
    } catch {
      return null;
    }
  }, [parsed, fromUnitId, toUnitId, categoryId]);

  const unitFactorEquation = useMemo(() => {
    try {
      return convertEngineeringUnit(1, fromUnitId, toUnitId, categoryId).equation;
    } catch {
      return '';
    }
  }, [fromUnitId, toUnitId, categoryId]);

  const crossReferences = useMemo(() => {
    if (!parsed.valid || parsed.value === null) return [];
    return convertToAllUnitsInCategory(parsed.value, fromUnitId, categoryId);
  }, [parsed, fromUnitId, categoryId]);

  const fromUnit =
    activeCategory.units.find((u) => u.id === fromUnitId) ?? activeCategory.units[0];
  const toUnit =
    activeCategory.units.find((u) => u.id === toUnitId) ?? activeCategory.units[1] ?? activeCategory.units[0];

  const handleCategoryChange = (nextCategoryId: UnitCategoryId) => {
    const nextCat = getUnitCategory(nextCategoryId);
    setCategoryId(nextCategoryId);
    setFromUnitId(
      unitSystem === 'Imperial' ? nextCat.defaultToId : nextCat.defaultFromId
    );
    setToUnitId(
      unitSystem === 'Imperial' ? nextCat.defaultFromId : nextCat.defaultToId
    );
    setRawInput(nextCat.defaultSampleValue);
    setCopied(false);
  };

  const handleSwap = () => {
    setFromUnitId(toUnitId);
    setToUnitId(fromUnitId);
    setCopied(false);
  };

  const handleApplyPreset = (preset: EngineeringPreset) => {
    setCategoryId(preset.categoryId);
    setFromUnitId(preset.fromUnitId);
    setToUnitId(preset.toUnitId);
    setRawInput(preset.value);
    setCopied(false);
  };

  const handleReset = () => {
    setFromUnitId(
      unitSystem === 'Imperial' ? activeCategory.defaultToId : activeCategory.defaultFromId
    );
    setToUnitId(
      unitSystem === 'Imperial' ? activeCategory.defaultFromId : activeCategory.defaultToId
    );
    setRawInput(activeCategory.defaultSampleValue);
    setCopied(false);
  };

  const handleCopyResult = async () => {
    if (!conversion) return;
    const textToCopy = `${conversion.formattedOutput} ${conversion.toUnit.symbol}`;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(textToCopy);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      data-testid="engineering-unit-converter"
      aria-label="Engineering Unit Converter"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[6px] overflow-hidden"
      style={{ boxShadow: 'var(--cep-shadow-card)' }}
    >
      {/* Header & Category Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <ArrowLeftRight className="h-4 w-4 text-[var(--cep-vector)] shrink-0" />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="font-display text-[13px] font-bold tracking-[-0.01em] text-[var(--cep-text)] whitespace-nowrap">
              Engineering Unit Converter
            </h2>
            <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)] whitespace-nowrap">
              SI ↔ Imperial · {activeCategory.label}
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Engineering unit categories"
          className="inline-flex flex-wrap items-center gap-0.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-0.5"
        >
          {ENGINEERING_UNIT_CATEGORIES.map((cat) => {
            const isSelected = cat.id === categoryId;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleCategoryChange(cat.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                    : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                }`}
              >
                {cat.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Conversion Controls */}
      <div className="p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-2.5 items-end">
          {/* From Input + Unit Selector */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="euc-input-value"
                className="label-caps text-[var(--cep-text-muted)]"
              >
                From · {fromUnit.label}
              </label>
              <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-unit)]">
                {fromUnit.system}
              </span>
            </div>
            <div
              className={`flex items-stretch rounded-[4px] border bg-[var(--cep-surface-alt)] transition-colors ${
                !parsed.valid && rawInput.trim().length > 0
                  ? 'border-[var(--cep-err)]'
                  : 'border-[var(--cep-border)] focus-within:border-[var(--cep-vector)]'
              }`}
            >
              <input
                id="euc-input-value"
                data-testid="converter-input-value"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={rawInput}
                onChange={(e) => {
                  setRawInput(e.target.value);
                  setCopied(false);
                }}
                placeholder="0.00"
                aria-invalid={!parsed.valid}
                aria-describedby={!parsed.valid ? 'euc-input-error' : undefined}
                className="w-full min-w-0 bg-transparent px-3 py-2 font-mono-tech text-[15px] font-semibold tabular-nums text-[var(--cep-text)] placeholder:text-[var(--cep-text-unit)] focus:outline-none"
              />
              <div className="border-l border-[var(--cep-border)] shrink-0">
                <select
                  aria-label="Convert from unit"
                  data-testid="converter-from-unit"
                  value={fromUnitId}
                  onChange={(e) => {
                    setFromUnitId(e.target.value);
                    setCopied(false);
                  }}
                  className="h-full bg-[var(--cep-surface)] px-2.5 py-2 font-mono-tech text-[12px] font-medium text-[var(--cep-text)] cursor-pointer focus:outline-none"
                >
                  {activeCategory.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.symbol} ({u.system})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Swap Direction Button */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              data-testid="converter-swap-btn"
              aria-label="Swap conversion units"
              title="Swap From and To units"
              onClick={handleSwap}
              className="h-[38px] w-full md:w-[38px] inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)] transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span className="md:hidden text-[11.5px] font-medium">Swap Units</span>
            </button>
          </div>

          {/* To Output + Unit Selector */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="label-caps text-[var(--cep-text-muted)]">
                Converted · {toUnit.label}
              </span>
              <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-unit)]">
                {toUnit.system}
              </span>
            </div>
            <div className="flex items-stretch rounded-[4px] border border-[var(--cep-vector-border)] bg-[var(--cep-surface-alt)]">
              <div className="flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2">
                <output
                  htmlFor="euc-input-value"
                  data-testid="converter-result-value"
                  aria-live="polite"
                  className="font-mono-tech text-[15px] font-bold tabular-nums text-[var(--cep-vector)] truncate"
                >
                  {conversion ? conversion.formattedOutput : '—'}
                </output>
                <button
                  type="button"
                  aria-label="Copy converted result"
                  title={
                    conversion
                      ? `Copy ${conversion.formattedOutput} ${conversion.toUnit.symbol}`
                      : 'Enter a valid value to copy'
                  }
                  disabled={!conversion}
                  onClick={() => void handleCopyResult()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cep-text-muted)] hover:text-[var(--cep-vector)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--cep-ok)]" />
                      <span className="text-[var(--cep-ok)]">Copied</span>
                    </>
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <div className="border-l border-[var(--cep-border)] shrink-0">
                <select
                  aria-label="Convert to unit"
                  data-testid="converter-to-unit"
                  value={toUnitId}
                  onChange={(e) => {
                    setToUnitId(e.target.value);
                    setCopied(false);
                  }}
                  className="h-full bg-[var(--cep-surface)] px-2.5 py-2 font-mono-tech text-[12px] font-medium text-[var(--cep-text)] cursor-pointer focus:outline-none"
                >
                  {activeCategory.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.symbol} ({u.system})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Inline Validation Error */}
        {!parsed.valid && parsed.error ? (
          <p
            id="euc-input-error"
            role="alert"
            className="text-[11.5px] font-medium text-[var(--cep-err)]"
          >
            {parsed.error}
          </p>
        ) : null}

        {/* Exact Factor Equation & Quick Civil Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--cep-border-subtle)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              data-testid="converter-factor-formula"
              className="font-mono-tech text-[11px] tabular-nums text-[var(--cep-text-secondary)] whitespace-nowrap"
            >
              {unitFactorEquation}
            </span>
            <button
              type="button"
              aria-label="Reset unit converter"
              onClick={handleReset}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" aria-label="Quick civil engineering presets">
            <span className="text-[10.5px] text-[var(--cep-text-muted)] whitespace-nowrap">
              Quick:
            </span>
            {ENGINEERING_CONVERTER_PRESETS.map((preset) => {
              const isActivePreset =
                preset.categoryId === categoryId &&
                preset.fromUnitId === fromUnitId &&
                preset.toUnitId === toUnitId &&
                preset.value === rawInput.trim();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset)}
                  className={`px-2 py-0.5 rounded-[3px] border font-mono-tech text-[10.5px] whitespace-nowrap transition-colors cursor-pointer ${
                    isActivePreset
                      ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                      : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-secondary)] hover:border-[var(--cep-vector)] hover:text-[var(--cep-vector)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Multi-Unit Cross-Reference Strip */}
      {crossReferences.length > 0 ? (
        <div
          data-testid="converter-cross-reference"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 border-t border-[var(--cep-border)] bg-[var(--cep-surface-alt)]"
        >
          {crossReferences.slice(0, 6).map((item) => {
            const isTarget = item.unit.id === toUnitId;
            return (
              <button
                key={item.unit.id}
                type="button"
                onClick={() => {
                  setToUnitId(item.unit.id);
                  setCopied(false);
                }}
                className={`px-3 py-2 text-left border-r border-b border-[var(--cep-border-subtle)] transition-colors cursor-pointer min-w-0 ${
                  isTarget
                    ? 'bg-[var(--cep-vector-bg)]'
                    : 'hover:bg-[var(--cep-surface-elevated)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--cep-text-muted)]">
                  <span className="truncate">{item.unit.label}</span>
                  <span className="font-mono-tech shrink-0">{item.unit.symbol}</span>
                </div>
                <div
                  className={`mt-0.5 font-mono-tech text-[12px] font-semibold tabular-nums truncate ${
                    isTarget ? 'text-[var(--cep-vector)]' : 'text-[var(--cep-text)]'
                  }`}
                >
                  {item.formatted}{' '}
                  <span className="text-[10.5px] font-normal text-[var(--cep-text-muted)]">
                    {item.unit.symbol}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
