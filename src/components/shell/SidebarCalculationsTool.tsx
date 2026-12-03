import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, BookmarkPlus, Calculator, Check, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import {
  ENGINEERING_UNIT_CATEGORIES,
  UNIT_CONVERSION_PRESETS,
  convertEngineeringUnit,
  getUnitsForCategory,
  type EngineeringUnitCategory,
} from '../../engineering/unitConverter';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';

export const SidebarCalculationsTool: React.FC = () => {
  const { activeProject, activeUser, createCalculation } = useAppState();
  const [expanded, setExpanded] = useState(false);
  const [category, setCategory] = useState<EngineeringUnitCategory>('force');
  const [fromUnit, setFromUnit] = useState<string>('kN');
  const [toUnit, setToUnit] = useState<string>('lbs');
  const [rawInput, setRawInput] = useState<string>('10');
  const [copied, setCopied] = useState(false);
  const [logged, setLogged] = useState(false);
  const [logging, setLogging] = useState(false);

  const categoryUnits = useMemo(() => getUnitsForCategory(category), [category]);

  const parsedValue = useMemo(() => {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;
    const numeric = Number(trimmed);
    return Number.isFinite(numeric) ? numeric : null;
  }, [rawInput]);

  const conversion = useMemo(() => {
    if (parsedValue === null) return null;
    try {
      return convertEngineeringUnit({
        value: parsedValue,
        fromUnit,
        toUnit,
      });
    } catch {
      return null;
    }
  }, [parsedValue, fromUnit, toUnit]);

  const handleCategoryChange = (nextCategory: EngineeringUnitCategory) => {
    setCategory(nextCategory);
    const units = getUnitsForCategory(nextCategory);
    if (units.length >= 2) {
      setFromUnit(units[0].id);
      setToUnit(units[1].id);
    } else if (units.length === 1) {
      setFromUnit(units[0].id);
      setToUnit(units[0].id);
    }
  };

  const handlePreset = (presetId: string) => {
    const preset = UNIT_CONVERSION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setCategory(preset.category);
    setFromUnit(preset.fromUnit);
    setToUnit(preset.toUnit);
    setRawInput(preset.defaultValue);
    setExpanded(true);
  };

  const handleSwap = () => {
    setFromUnit(toUnit);
    setToUnit(fromUnit);
  };

  const handleCopy = () => {
    if (!conversion) return;
    const text = `${conversion.formattedValue} ${conversion.toUnit.symbol}`;
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const canSaveCalc = Boolean(
    activeProject && activeUser && hasPermission(activeUser.role, 'calc:save')
  );

  const handleLogToProject = async () => {
    if (!conversion || !activeProject || !canSaveCalc || parsedValue === null) return;
    setLogging(true);
    try {
      await createCalculation({
        projectId: activeProject.id,
        module: 'Civil',
        title: `Unit Conversion: ${parsedValue} ${conversion.fromUnit.symbol} → ${conversion.formattedValue} ${conversion.toUnit.symbol}`,
        code: 'SI / UNIT-CONV',
        inputs: {
          category,
          inputValue: parsedValue,
          fromUnit: conversion.fromUnit.symbol,
          toUnit: conversion.toUnit.symbol,
        },
        results: {
          outputValue: conversion.value,
          formatted: `${conversion.formattedValue} ${conversion.toUnit.symbol}`,
          factor: conversion.formattedFactor,
        },
        status: 'Verified',
      });
      setLogged(true);
      window.setTimeout(() => setLogged(false), 1800);
    } catch {
      // Errors surface via AppStateContext error state if any
    } finally {
      setLogging(false);
    }
  };

  return (
    <section
      aria-label="Calculations Tool"
      data-testid="sidebar-calculations-tool"
      className="shrink-0 border-t border-[var(--cep-border)] bg-[var(--cep-surface-alt)]"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="sidebar-calculations-panel"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full h-9 px-3 flex items-center justify-between gap-2 bg-[var(--cep-surface)] hover:bg-[var(--cep-surface-elevated)] transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Calculator className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0" />
          <span className="text-[12px] font-medium text-[var(--cep-text)] truncate">
            Calculations Tool
          </span>
        </span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-[var(--cep-text-muted)] shrink-0" />
        ) : (
          <ChevronUp className="h-3.5 w-3.5 text-[var(--cep-text-muted)] shrink-0" />
        )}
      </button>

      {expanded ? (
        <div
          id="sidebar-calculations-panel"
          className="px-3 py-2.5 space-y-2 border-t border-[var(--cep-border-subtle)]"
        >
          {/* Quick Presets */}
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Quick Unit Presets">
            {UNIT_CONVERSION_PRESETS.map((preset) => {
              const isActive =
                category === preset.category &&
                fromUnit === preset.fromUnit &&
                toUnit === preset.toUnit;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePreset(preset.id)}
                  className={`px-2 py-1 rounded-[4px] border font-mono-tech text-[10.5px] leading-tight whitespace-nowrap text-center transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--cep-vector-bg)] border-[var(--cep-vector-border)] text-[var(--cep-vector)] font-semibold'
                      : 'bg-[var(--cep-surface)] border-[var(--cep-border)] text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Category + Input */}
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label htmlFor="calc-tool-category" className="sr-only">
                Unit category
              </label>
              <select
                id="calc-tool-category"
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as EngineeringUnitCategory)}
                className="w-full h-7 px-1.5 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[11px] text-[var(--cep-text)] focus:border-[var(--cep-vector)]"
              >
                {ENGINEERING_UNIT_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="calc-tool-value" className="sr-only">
                Input value
              </label>
              <input
                id="calc-tool-value"
                type="number"
                step="any"
                inputMode="decimal"
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value)}
                placeholder="Value"
                className="w-full h-7 px-2 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] font-mono-tech text-[11px] text-right text-[var(--cep-text)] focus:border-[var(--cep-vector)]"
              />
            </div>
          </div>

          {/* From -> Swap -> To */}
          <div className="flex items-center gap-1">
            <label htmlFor="calc-tool-from" className="sr-only">
              From unit
            </label>
            <select
              id="calc-tool-from"
              value={fromUnit}
              onChange={(e) => setFromUnit(e.target.value)}
              className="flex-1 min-w-0 h-7 px-1.5 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] font-mono-tech text-[11px] text-[var(--cep-text)] focus:border-[var(--cep-vector)]"
            >
              {categoryUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.symbol}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleSwap}
              aria-label="Swap conversion units"
              title="Swap units"
              className="h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text-muted)] hover:text-[var(--cep-vector)] hover:border-[var(--cep-vector)] transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="h-3 w-3" />
            </button>

            <label htmlFor="calc-tool-to" className="sr-only">
              To unit
            </label>
            <select
              id="calc-tool-to"
              value={toUnit}
              onChange={(e) => setToUnit(e.target.value)}
              className="flex-1 min-w-0 h-7 px-1.5 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] font-mono-tech text-[11px] text-[var(--cep-text)] focus:border-[var(--cep-vector)]"
            >
              {categoryUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.symbol}
                </option>
              ))}
            </select>
          </div>

          {/* Result Readout */}
          <div className="rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] px-2 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p
                  data-testid="calc-tool-result"
                  className="font-mono-tech text-[13px] font-semibold text-[var(--cep-vector)] truncate"
                >
                  {conversion
                    ? `${conversion.formattedValue} ${conversion.toUnit.symbol}`
                    : 'Enter numeric value'}
                </p>
                {conversion ? (
                  <p className="font-mono-tech text-[10px] text-[var(--cep-text-unit)] truncate">
                    1 {conversion.fromUnit.symbol} = {conversion.formattedFactor}{' '}
                    {conversion.toUnit.symbol}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!conversion}
                  aria-label="Copy converted result"
                  title="Copy result"
                  className="h-6 px-1.5 inline-flex items-center gap-1 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[10px] font-mono-tech text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] disabled:opacity-40 cursor-pointer"
                >
                  {copied ? (
                    <Check className="h-3 w-3 text-[var(--cep-ok)]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
                <button
                  type="button"
                  data-testid="calc-tool-log-btn"
                  onClick={() => void handleLogToProject()}
                  disabled={!conversion || !canSaveCalc || logging}
                  aria-label="Log conversion to active project calculations"
                  title={activeProject ? `Log conversion to ${activeProject.code}` : 'Select a project to log'}
                  className="h-6 px-1.5 inline-flex items-center gap-1 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[10px] font-mono-tech text-[var(--cep-text-secondary)] hover:text-[var(--cep-vector)] hover:border-[var(--cep-vector)] disabled:opacity-40 cursor-pointer"
                >
                  {logged ? (
                    <>
                      <Check className="h-3 w-3 text-[var(--cep-ok)]" />
                      <span>Logged</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-3 w-3" />
                      <span>Log</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};
