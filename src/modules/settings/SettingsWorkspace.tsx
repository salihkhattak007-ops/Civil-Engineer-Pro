import React, { useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  CommandButton,
  PropertyGridRow,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import { getRolePermissions, hasPermission, ROLE_LABELS } from '../../security/rbac';
import { toggleAppThemeClass, type AppThemeClass } from '../../services/themeMode';
import { useAppState } from '../../state/AppStateContext';
import type { DesignCode, ThemeMode, UnitSystem } from '../../types/domain';

export function SettingsWorkspace() {
  const {
    snapshot,
    activeUser,
    switchUser,
    setTheme,
    appThemeClass,
    setAppThemeClass,
    setUnitSystem,
    updateSettings,
    exportBackup,
    importBackup,
    resetWorkspace,
    backendHealth,
    refreshHealth,
    storageInfo,
  } = useAppState();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Persistent Application CSS Class ('default' | 'blueprint-mode') from global AppStateContext
  const isBlueprintMode = appThemeClass === 'blueprint-mode';
  const [floatingPanelExpanded, setFloatingPanelExpanded] = useState(true);

  const handleSetAppThemeClass = (nextClass: AppThemeClass, nextBaseTheme?: ThemeMode) => {
    const applied = setAppThemeClass(nextClass);
    if (applied === 'blueprint-mode') {
      void setTheme('dark');
      setStatusMessage(
        'Switched application CSS class to blueprint-mode (High-Contrast Blueprint, saved to localStorage).'
      );
    } else {
      void setTheme(nextBaseTheme ?? (snapshot?.settings.theme ?? 'dark'));
      setStatusMessage(
        'Switched application CSS class to default (Standard CAD Theme, saved to localStorage).'
      );
    }
  };

  const handleToggleThemeMode = (mode: 'dark' | 'blueprint') => {
    if (mode === 'blueprint') {
      handleSetAppThemeClass('blueprint-mode');
    } else {
      handleSetAppThemeClass('default', 'dark');
    }
  };

  if (!snapshot || !activeUser) return null;

  const canRestore = hasPermission(activeUser.role, 'backup:restore');
  const permissions = getRolePermissions(activeUser.role);

  const handleExport = async () => {
    setErrorMessage(null);
    try {
      const backup = await exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `civil-engineer-pro-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMessage(`Exported backup (schema v${backup.schemaVersion}).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const text = await file.text();
      await importBackup(text);
      setStatusMessage(`Restored workspace from ${file.name}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to parse or restore backup JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="p-3 space-y-3 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2 rounded-[4px]">
        <div>
          <p className="label-caps text-[var(--cep-vector)]">Module 25 · System Administration</p>
          <h1 className="text-[18px] leading-[24px] font-semibold text-[var(--cep-text)]">
            Settings, RBAC, Backup & Diagnostics
          </h1>
        </div>
        <StatusPill tone="ok">Schema v{snapshot.schemaVersion} Active</StatusPill>
      </div>

      {statusMessage ? (
        <div className="border border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] px-3 py-2 text-[12px] text-[var(--cep-ok)] rounded-[4px]">
          {statusMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="border border-[var(--cep-err)] bg-[var(--cep-err-bg)] px-3 py-2 text-[12px] text-[var(--cep-err)] rounded-[4px]"
        >
          {errorMessage}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* User Profile & RBAC */}
        <section className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
          <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-7 flex items-center justify-between">
            <span className="label-caps text-[var(--cep-text-muted)] flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              Active Operator & RBAC Role
            </span>
          </div>
          <div className="p-3 space-y-3">
            <label className="block space-y-1">
              <span className="label-caps text-[var(--cep-text-muted)] block">
                Switch Local Workspace Operator
              </span>
              <select
                value={activeUser.id}
                onChange={(e) => void switchUser(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
              >
                {snapshot.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} — {ROLE_LABELS[u.role]}
                  </option>
                ))}
              </select>
            </label>

            <div className="border border-[var(--cep-border)] rounded-[4px] overflow-hidden">
              <PropertyGridRow label="Full Name" value={activeUser.name} mono={false} />
              <PropertyGridRow label="Role" value={ROLE_LABELS[activeUser.role]} mono={false} />
              <PropertyGridRow label="Registration / License" value={activeUser.licenseNo} />
              <PropertyGridRow label="Organization" value={activeUser.organization} mono={false} />
            </div>

            <div>
              <p className="label-caps text-[var(--cep-text-muted)] mb-1.5">
                Granted Role Capabilities ({permissions.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {permissions.map((perm) => (
                  <StatusPill key={perm} tone="vector">
                    {perm}
                  </StatusPill>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Engineering Preferences */}
        <section className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
          <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-7 flex items-center">
            <span className="label-caps text-[var(--cep-text-muted)]">
              Appearance & Engineering Standards
            </span>
          </div>
          <div className="p-3 space-y-3">
            {/* Application CSS Class Switcher: 'default' vs 'blueprint-mode' */}
            <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)] rounded-[4px] p-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="label-caps text-[var(--cep-text)] whitespace-nowrap">
                    Application Theme Class
                  </span>
                  <span className="font-mono-tech text-[10px] px-1.5 py-0.5 rounded-[3px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-vector)] whitespace-nowrap shrink-0">
                    {appThemeClass}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isBlueprintMode}
                  aria-label="Toggle Blueprint Mode"
                  onClick={() => handleSetAppThemeClass(toggleAppThemeClass(appThemeClass))}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    isBlueprintMode
                      ? 'bg-[var(--cep-vector)] border-[var(--cep-vector)]'
                      : 'bg-[var(--cep-surface-elevated)] border-[var(--cep-border)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full shadow-xs transition-transform ${
                      isBlueprintMode
                        ? 'translate-x-[22px] bg-[var(--cep-canvas)]'
                        : 'translate-x-[3px] bg-[var(--cep-text-secondary)]'
                    }`}
                  />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-[var(--cep-text-muted)]">
                  Switches root CSS class between &apos;default&apos; and &apos;blueprint-mode&apos; (saved in localStorage).
                </p>
                <div
                  className="inline-flex rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] p-0.5 shrink-0"
                  role="group"
                  aria-label="Application CSS Theme Toggle"
                >
                  <button
                    type="button"
                    aria-pressed={!isBlueprintMode}
                    onClick={() => handleSetAppThemeClass('default')}
                    className={`px-2.5 h-7 rounded-[3px] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      !isBlueprintMode
                        ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)] border border-[var(--cep-vector-border)]'
                        : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] border border-transparent'
                    }`}
                  >
                    Default
                  </button>
                  <button
                    type="button"
                    aria-pressed={isBlueprintMode}
                    onClick={() => handleSetAppThemeClass('blueprint-mode')}
                    className={`px-2.5 h-7 rounded-[3px] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      isBlueprintMode
                        ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)] border border-[var(--cep-vector-border)]'
                        : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] border border-transparent'
                    }`}
                  >
                    Blueprint Mode
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="label-caps text-[var(--cep-text-muted)] block">Theme Mode</span>
                <select
                  aria-label="Theme Mode"
                  value={isBlueprintMode ? 'blueprint' : snapshot.settings.theme}
                  onChange={(e) => {
                    if (e.target.value === 'blueprint') {
                      handleSetAppThemeClass('blueprint-mode');
                    } else {
                      handleSetAppThemeClass('default', e.target.value as ThemeMode);
                    }
                  }}
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
                >
                  <option value="dark">Default · Technical Dark Drafting</option>
                  <option value="blueprint">Blueprint Mode · High-Contrast CAD</option>
                  <option value="light">Default · Drafting Light</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="label-caps text-[var(--cep-text-muted)] block">
                  Measurement Units
                </span>
                <select
                  aria-label="Measurement Units"
                  value={snapshot.settings.unitSystem}
                  onChange={(e) => void setUnitSystem(e.target.value as UnitSystem)}
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
                >
                  <option value="SI">SI (m, kN, MPa)</option>
                  <option value="Imperial">Imperial (ft, kip, psi)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="label-caps text-[var(--cep-text-muted)] block">
                  Default Design Code
                </span>
                <select
                  aria-label="Default Design Code"
                  value={snapshot.settings.defaultDesignCode}
                  onChange={(e) =>
                    void updateSettings({ defaultDesignCode: e.target.value as DesignCode })
                  }
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
                >
                  <option value="ACI 318">ACI 318</option>
                  <option value="AISC 360">AISC 360</option>
                  <option value="ASCE 7">ASCE 7</option>
                  <option value="Eurocode 2">Eurocode 2</option>
                  <option value="Pakistan Building Code">Pakistan Building Code</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="label-caps text-[var(--cep-text-muted)] block">
                  Base Currency
                </span>
                <select
                  aria-label="Base Currency"
                  value={snapshot.settings.currency}
                  onChange={(e) => void updateSettings({ currency: e.target.value })}
                  className="w-full h-8 px-2 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] text-[12px]"
                >
                  <option value="PKR">PKR</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="AED">AED</option>
                </select>
              </label>
            </div>
          </div>
        </section>

        {/* Database Backup & Recovery */}
        <section className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
          <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-7 flex items-center">
            <span className="label-caps text-[var(--cep-text-muted)]">
              IndexedDB Backup, Restore & Reset
            </span>
          </div>
          <div className="p-3 space-y-3">
            <p className="text-[12px] text-[var(--cep-text-secondary)]">
              Export your complete offline-first IndexedDB database (projects, BOQ items, tasks,
              documents, survey points, and audit logs) as a versioned JSON archive, or restore an
              existing backup.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <CommandButton variant="primary" size="sm" onClick={() => void handleExport()}>
                <Download className="h-3.5 w-3.5" />
                Export JSON Backup
              </CommandButton>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
              />
              <CommandButton
                variant="secondary"
                size="sm"
                disabled={!canRestore}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Restore Backup
              </CommandButton>

              <CommandButton
                variant="destructive"
                size="sm"
                disabled={!canRestore}
                onClick={() => setResetConfirmOpen(true)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Baseline Dataset
              </CommandButton>
            </div>
            {!canRestore ? (
              <p className="text-[11px] text-[var(--cep-warn)]">
                Current role ({ROLE_LABELS[activeUser.role]}) does not hold `backup:restore`
                permission.
              </p>
            ) : null}
          </div>
        </section>

        {/* Runtime & Server Diagnostics */}
        <section className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] overflow-hidden">
          <div className="border-b border-[var(--cep-border)] bg-[var(--cep-header-row)] px-3 h-7 flex items-center justify-between">
            <span className="label-caps text-[var(--cep-text-muted)]">
              Server & Provider Diagnostics
            </span>
            <button
              type="button"
              onClick={() => void refreshHealth()}
              className="text-[11px] text-[var(--cep-vector)] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Probe
            </button>
          </div>
          <div>
            <PropertyGridRow
              label="Backend Service"
              value={backendHealth.reachable ? backendHealth.service ?? 'Online' : 'Offline'}
            />
            <PropertyGridRow label="Node Runtime" value={backendHealth.nodeVersion ?? 'N/A'} />
            <PropertyGridRow
              label="Storage Usage"
              value={
                storageInfo.usageMb !== null ? `${storageInfo.usageMb} MB used` : 'Unavailable'
              }
            />
            <PropertyGridRow
              label="Gemini API"
              value={backendHealth.providers?.geminiConfigured ? 'Configured' : 'Not Configured'}
            />
            <PropertyGridRow
              label="OpenAI API"
              value={backendHealth.providers?.openaiConfigured ? 'Configured' : 'Not Configured'}
            />
            <PropertyGridRow
              label="Local Ollama"
              value={backendHealth.providers?.ollamaConfigured ? 'Configured' : 'Default Localhost'}
            />
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset Local Database to Baseline"
        description="All local edits will be replaced with the baseline engineering workspace dataset. Export a JSON backup first if you wish to keep current records."
        confirmLabel="Confirm Reset"
        destructive
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          setResetConfirmOpen(false);
          void resetWorkspace().then(() =>
            setStatusMessage('Database reset to baseline engineering dataset.')
          );
        }}
      />

      {/* Floating Panel: Theme Mode & High-Contrast Blueprint Switcher */}
      <div
        className="fixed bottom-5 right-5 z-40 w-[calc(100vw-2.5rem)] sm:w-[372px] border border-[var(--cep-border)] bg-[var(--cep-surface)]/95 shadow-[var(--cep-shadow-flyout)] rounded-[6px] backdrop-blur-md p-3 transition-all"
        role="region"
        aria-label="Theme Mode Floating Switcher"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--cep-border-subtle)]">
          <div className="flex items-center gap-1.5 min-w-0">
            <Palette className="h-4 w-4 text-[var(--cep-vector)] shrink-0" />
            <span className="text-[12px] font-semibold text-[var(--cep-text)] whitespace-nowrap">
              Theme &amp; Contrast
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <StatusPill tone={isBlueprintMode ? 'vector' : 'neutral'}>
              {isBlueprintMode ? 'blueprint-mode' : 'default'}
            </StatusPill>
            <button
              type="button"
              aria-label={floatingPanelExpanded ? 'Collapse theme panel' : 'Expand theme panel'}
              onClick={() => setFloatingPanelExpanded(!floatingPanelExpanded)}
              className="p-1 rounded-[3px] hover:bg-[var(--cep-canvas)] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer"
            >
              {floatingPanelExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {floatingPanelExpanded ? (
          <div className="mt-2.5 space-y-2.5 text-[11px]">
            <p className="text-[var(--cep-text-muted)] leading-tight">
              Switch the application root CSS class between &apos;default&apos; and &apos;blueprint-mode&apos;. Persists automatically across browser sessions.
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleToggleThemeMode('dark')}
                className={`flex items-center justify-between gap-1 px-2.5 py-2 rounded-[4px] border text-left cursor-pointer transition-colors ${
                  !isBlueprintMode
                    ? 'border-[var(--cep-vector)] bg-[var(--cep-vector-bg)] text-[var(--cep-text)] font-semibold shadow-xs'
                    : 'border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Monitor className="h-3.5 w-3.5 shrink-0 text-[var(--cep-text-muted)]" />
                  <span className="whitespace-nowrap">Dark Theme</span>
                </div>
                {!isBlueprintMode && <Check className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => handleToggleThemeMode('blueprint')}
                className={`flex items-center justify-between gap-1 px-2.5 py-2 rounded-[4px] border text-left cursor-pointer transition-colors ${
                  isBlueprintMode
                    ? 'border-[var(--cep-vector)] bg-[var(--cep-vector-bg)] text-[var(--cep-text)] font-semibold shadow-xs'
                    : 'border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Compass className="h-3.5 w-3.5 shrink-0 text-[var(--cep-vector)]" />
                  <span className="whitespace-nowrap">Blueprint Mode</span>
                </div>
                {isBlueprintMode && <Check className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0" />}
              </button>
            </div>

            {/* CSS Variable Swatch Preview */}
            <div className="border border-[var(--cep-border-subtle)] bg-[var(--cep-canvas)] rounded-[4px] p-2 space-y-1.5">
              <div className="flex items-center justify-between label-caps text-[var(--cep-text-muted)]">
                <span>Active CSS Class</span>
                <span className="font-mono-tech text-[10px]">
                  {isBlueprintMode ? '.blueprint-mode' : '.default'}
                </span>
              </div>
              <div className="flex items-center gap-1 pt-0.5">
                <div
                  title="--cep-canvas"
                  className="flex-1 h-4 rounded-[2px] border border-[var(--cep-border)] bg-[var(--cep-canvas)]"
                />
                <div
                  title="--cep-surface"
                  className="flex-1 h-4 rounded-[2px] border border-[var(--cep-border)] bg-[var(--cep-surface)]"
                />
                <div
                  title="--cep-border"
                  className="flex-1 h-4 rounded-[2px] bg-[var(--cep-border)]"
                />
                <div
                  title="--cep-vector"
                  className="flex-1 h-4 rounded-[2px] bg-[var(--cep-vector)]"
                />
                <div
                  title="--cep-ok"
                  className="flex-1 h-4 rounded-[2px] bg-[var(--cep-ok)]"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--cep-text-muted)]">
            <span>Class: {appThemeClass}</span>
            <button
              type="button"
              onClick={() => handleToggleThemeMode(isBlueprintMode ? 'dark' : 'blueprint')}
              className="text-[var(--cep-vector)] font-medium hover:underline cursor-pointer"
            >
              Toggle
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
