import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Database,
  Grid3X3,
  Menu,
  MessageSquare,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { EngineeringChatDrawer } from '../chat/EngineeringChatDrawer';
import { CommandPalette } from '../common/CommandPalette';
import { NewProjectModal } from '../common/NewProjectModal';
import { SidebarCalculationsTool } from './SidebarCalculationsTool';
import { ConnectivityStatusIndicator } from './ConnectivityStatusIndicator';
import { MODULE_ICONS } from './moduleIcons';
import { PropertyGridRow, StatusPill, ToolRibbonToggle } from '../ui/TechnicalPrimitives';
import { MODULE_CATEGORIES, MODULES_REGISTRY, getModuleById } from '../../modules/registry';
import { ROLE_LABELS } from '../../security/rbac';
import { detectMacPlatform, getPrimaryShortcutLabel } from '../../services/commandPalette';
import {
  buildConnectivityStatusModel,
  countPersistedWorkspaceRecords,
  formatOfflineStatusDisplay,
} from '../../services/syncStatus';
import { useAppState } from '../../state/AppStateContext';

function getInitials(name: string): string {
  const parts = name
    .replace(/^(Engr\.|Dr\.|Mr\.|Ms\.)\s*/i, '')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CE';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function WorkbenchShell({ children }: { children: React.ReactNode }) {
  const {
    loading,
    snapshot,
    activeModule,
    setActiveModule,
    activeUser,
    activeProject,
    setActiveProjectId,
    toggleTheme,
    appThemeClass,
    toggleBlueprintMode,
    setUnitSystem,
    isOnline,
    indexedDbSupported,
    connectivityRecord,
    lastIndexedDbWriteAt,
    lastIndexedDbSyncAt,
    storageInfo,
    syncNow,
    error,
    clearError,
    mobileViewMode,
    setMobileViewMode,
  } = useAppState();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [leftDockOpen, setLeftDockOpen] = useState(true);
  const [rightDockOpen, setRightDockOpen] = useState(true);
  const [bottomPanelOpen, setBottomPanelOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'operator'>('properties');
  const [bottomTab, setBottomTab] = useState<'audit' | 'sync'>('audit');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteInitialQuery, setPaletteInitialQuery] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [globalNewProjectOpen, setGlobalNewProjectOpen] = useState(false);
  const [commandToast, setCommandToast] = useState<string | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);

  const primaryShortcutLabel = useMemo(() => getPrimaryShortcutLabel(detectMacPlatform()), []);

  const showCommandToast = (message: string) => {
    setCommandToast(message);
  };

  useEffect(() => {
    if (!commandToast) return;
    const timer = window.setTimeout(() => setCommandToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [commandToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && !e.altKey && !e.shiftKey && key === 'k') {
        e.preventDefault();
        setPaletteInitialQuery('');
        setPaletteOpen((prev) => !prev);
      } else if (mod && !e.altKey && e.shiftKey && key === 'p') {
        e.preventDefault();
        setPaletteInitialQuery('>');
        setPaletteOpen(true);
      } else if (e.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [paletteOpen]);

  const currentMod = getModuleById(activeModule);
  const isDark = snapshot?.settings.theme !== 'light';
  const isBlueprintMode = appThemeClass === 'blueprint-mode';
  const units = snapshot?.settings.unitSystem ?? 'SI';
  const pendingSync = snapshot?.metrics.pendingSyncCount ?? 0;
  const conflictSync = snapshot?.metrics.conflictSyncCount ?? 0;
  const offlineStatus = formatOfflineStatusDisplay({
    isOnline,
    pendingSyncCount: pendingSync,
    lastSyncedAt: lastIndexedDbSyncAt,
  });
  const connectivityModel = buildConnectivityStatusModel({
    isOnline,
    syncingNow,
    loading,
    indexedDbSupported,
    hasSnapshot: Boolean(snapshot),
    hasDbError: Boolean(error),
    schemaVersion: snapshot?.schemaVersion ?? connectivityRecord?.schemaVersion ?? 8,
    persistedRecordCount: countPersistedWorkspaceRecords(snapshot),
    pendingSyncCount: pendingSync,
    conflictSyncCount: conflictSync,
    lastSyncedAt: lastIndexedDbSyncAt,
    lastPersistedAt: connectivityRecord?.lastPersistedAt ?? lastIndexedDbWriteAt,
    storageUsageMb: storageInfo.usageMb,
  });

  const handleManualSync = async () => {
    if (syncingNow) return;
    setSyncingNow(true);
    try {
      await syncNow();
    } catch {
      // Errors surface via global error banner or offline status indicator
    } finally {
      setSyncingNow(false);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--cep-canvas)] text-[var(--cep-text)]">
      {/* 48px Architectural Desktop Window Titlebar */}
      <header className="h-12 shrink-0 border-b border-[var(--cep-border)] bg-[var(--cep-surface)] px-2.5 sm:px-3 flex items-center justify-between gap-2 sm:gap-3 select-none">
        {/* Zone 1: Brand Emblem & Active Workspace Breadcrumb */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            aria-label="Toggle module navigation"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-[5px] text-[var(--cep-text-secondary)] hover:bg-[var(--cep-surface-elevated)] hover:text-[var(--cep-text)] cursor-pointer shrink-0 transition-colors"
          >
            <Menu className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setActiveModule('dashboard')}
            className="flex items-center gap-2 text-left cursor-pointer shrink-0 whitespace-nowrap group min-w-0"
          >
            <span
              className="h-6 w-6 rounded-[5px] bg-[var(--cep-exec)] text-white inline-flex items-center justify-center shadow-xs shrink-0"
              aria-hidden="true"
            >
              <svg viewBox="0 0 20 20" fill="none" className="h-3.5 w-3.5">
                <path
                  d="M4 15.5L10 3.5L16 15.5M6.5 11.5H13.5"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="font-display text-[12.5px] sm:text-[13.5px] font-bold tracking-[-0.02em] text-[var(--cep-text)] group-hover:text-[var(--cep-vector)] transition-colors whitespace-nowrap">
              Civil Engineer Pro
            </span>
          </button>

          <ChevronRight
            className="hidden sm:block h-3.5 w-3.5 text-[var(--cep-text-unit)] shrink-0"
            aria-hidden="true"
          />

          <div className="hidden sm:flex items-center gap-1.5 min-w-0">
            <span className="text-[12.5px] font-medium text-[var(--cep-text-secondary)] truncate">
              {currentMod.name}
            </span>
            <span className="hidden md:inline font-mono-tech text-[10.5px] text-[var(--cep-text-unit)] shrink-0">
              {currentMod.code}
            </span>
          </div>
        </div>

        {/* Zone 2: Center Project Context & Quick Command Trigger */}
        <div className="hidden md:flex items-center gap-2 min-w-0 flex-1 max-w-[460px] justify-center">
          <select
            aria-label="Active engineering project"
            value={activeProject?.id ?? ''}
            onChange={(e) => void setActiveProjectId(e.target.value || null)}
            className="h-8 min-w-0 flex-1 max-w-[230px] px-2.5 rounded-[5px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] hover:border-[var(--cep-text-unit)] text-[12px] font-medium text-[var(--cep-text)] truncate cursor-pointer transition-colors"
          >
            <option value="">No Active Project</option>
            {(snapshot?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="command-palette-trigger"
            aria-label={`Command Palette (${primaryShortcutLabel})`}
            title={`Quick Jump & Command Palette (${primaryShortcutLabel})`}
            onClick={() => {
              setPaletteInitialQuery('');
              setPaletteOpen(true);
            }}
            className="h-8 px-2.5 inline-flex items-center justify-between gap-3 rounded-[5px] border border-[var(--cep-border)] bg-[var(--cep-surface-alt)] hover:border-[var(--cep-text-unit)] hover:bg-[var(--cep-surface-elevated)] text-[12px] text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] cursor-pointer transition-colors w-[160px] xl:w-[190px] shrink-0"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Quick jump…</span>
            </span>
            <kbd className="font-mono-tech text-[10px] text-[var(--cep-text-unit)] bg-[var(--cep-surface)] border border-[var(--cep-border)] rounded-[3px] px-1 py-0.25 shrink-0">
              {primaryShortcutLabel}
            </kbd>
          </button>
        </div>

        {/* Zone 3: Right Utility Controls, Theme & Blueprint Mode Toggle, Pane Toggles, Cloud Session & Persistent Connectivity Status */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {/* Mobile-only Search Button */}
          <span className="md:hidden inline-flex">
            <ToolRibbonToggle
              label={`Command Palette (${primaryShortcutLabel})`}
              onClick={() => {
                setPaletteInitialQuery('');
                setPaletteOpen(true);
              }}
            >
              <Search className="h-3.5 w-3.5" />
            </ToolRibbonToggle>
          </span>

          {/* Units, Blueprint CSS Mode Toggle & Light/Dark Theme */}
          <button
            type="button"
            aria-label={`Switch units (current: ${units})`}
            title={`Unit System: ${units} (click to switch)`}
            onClick={() => void setUnitSystem(units === 'SI' ? 'Imperial' : 'SI')}
            className="hidden sm:inline-flex h-7 px-2 items-center justify-center rounded-[5px] font-mono-tech text-[11px] font-medium text-[var(--cep-text-secondary)] hover:bg-[var(--cep-surface-elevated)] hover:text-[var(--cep-text)] cursor-pointer shrink-0 transition-colors"
          >
            {units}
          </button>

          <button
            type="button"
            data-testid="blueprint-mode-toggle"
            data-theme-class={appThemeClass}
            aria-pressed={isBlueprintMode}
            aria-label={
              isBlueprintMode
                ? 'Blueprint Mode active — switch to Default UI theme'
                : 'Switch to Blueprint Mode theme'
            }
            title={
              isBlueprintMode
                ? 'Blueprint Mode Active (.blueprint-mode) — Click for Default UI'
                : 'Enable Blueprint Drafting Mode (.blueprint-mode)'
            }
            onClick={() => {
              const nextMode = toggleBlueprintMode();
              showCommandToast(
                nextMode === 'blueprint-mode'
                  ? 'Blueprint Mode enabled'
                  : 'Default UI theme restored'
              );
            }}
            className={`h-7 w-7 xl:w-auto xl:px-2 inline-flex items-center justify-center gap-1.5 rounded-[5px] border text-[11.5px] font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
              isBlueprintMode
                ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] hover:border-[var(--cep-text-unit)]'
            }`}
          >
            <Grid3X3
              className={`h-3.5 w-3.5 shrink-0 ${
                isBlueprintMode ? 'text-[var(--cep-vector)]' : 'text-[var(--cep-text-muted)]'
              }`}
              aria-hidden="true"
            />
            <span className="hidden xl:inline">Blueprint</span>
          </button>

          <ToolRibbonToggle
            label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            onClick={() => void toggleTheme()}
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </ToolRibbonToggle>

          <span className="hidden sm:block h-4 w-px bg-[var(--cep-border)] mx-0.5" aria-hidden="true" />

          {/* Desktop Window Layout Panes */}
          <span className="hidden lg:inline-flex">
            <ToolRibbonToggle
              active={leftDockOpen}
              label="Toggle Left Navigation Sidebar"
              onClick={() => setLeftDockOpen((v) => !v)}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </ToolRibbonToggle>
          </span>

          <span className="hidden sm:inline-flex">
            <ToolRibbonToggle
              active={bottomPanelOpen}
              label="Toggle Bottom Audit & Sync Panel"
              onClick={() => setBottomPanelOpen((v) => !v)}
            >
              <PanelBottom className="h-3.5 w-3.5" />
            </ToolRibbonToggle>
          </span>

          <span className="hidden xl:inline-flex">
            <ToolRibbonToggle
              active={rightDockOpen}
              label="Toggle Right Inspector Dock"
              onClick={() => setRightDockOpen((v) => !v)}
            >
              <PanelRight className="h-3.5 w-3.5" />
            </ToolRibbonToggle>
          </span>

          <button
            type="button"
            aria-label="Open Engineering AI Chat"
            aria-pressed={chatOpen}
            onClick={() => setChatOpen((v) => !v)}
            className={`h-7 px-2 inline-flex items-center gap-1.5 rounded-[5px] border text-[11.5px] font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
              chatOpen
                ? 'border-[var(--cep-vector-border)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                : 'border-[var(--cep-border)] bg-[var(--cep-surface-alt)] text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] hover:border-[var(--cep-text-unit)]'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0" />
            <span className="hidden lg:inline">AI Chat</span>
          </button>

          <span className="hidden sm:block h-4 w-px bg-[var(--cep-border)] mx-0.5" aria-hidden="true" />

          {/* Persistent Top-Right Connectivity & IndexedDB Persistence Indicator */}
          <ConnectivityStatusIndicator
            isOnline={isOnline}
            syncingNow={syncingNow}
            model={connectivityModel}
            connectivityRecord={connectivityRecord}
            onSyncNow={handleManualSync}
            onOpenSyncQueue={() => {
              setBottomTab('sync');
              setBottomPanelOpen(true);
            }}
          />
        </div>
      </header>

      {/* Mobile Inspect / Data Sheet Mode Bar (<768px) */}
      <div className="md:hidden flex items-center justify-between border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 py-1.5 shrink-0 gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={syncingNow}
            data-testid="mobile-offline-status-indicator"
            aria-label={`Mobile IndexedDB Sync: ${connectivityModel.persistenceDetailLabel}`}
            className="inline-flex items-center gap-1.5 min-w-0 text-[11px] text-[var(--cep-text-secondary)] hover:text-[var(--cep-text)] cursor-pointer"
          >
            <Database className="h-3 w-3 text-[var(--cep-vector)] shrink-0" aria-hidden="true" />
            <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-muted)] truncate tabular-nums">
              {syncingNow
                ? 'Syncing IndexedDB…'
                : `IndexedDB v${connectivityModel.schemaVersion} · ${offlineStatus.lastSyncedShort}`}
              {pendingSync > 0 ? ` · ${pendingSync}Q` : ''}
            </span>
          </button>
        </div>
        <div className="inline-flex items-center rounded-[5px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] p-0.5">
          <button
            type="button"
            onClick={() => setMobileViewMode('inspect')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded-[4px] cursor-pointer transition-colors ${
              mobileViewMode === 'inspect'
                ? 'bg-[var(--cep-surface)] text-[var(--cep-text)] shadow-xs'
                : 'text-[var(--cep-text-muted)]'
            }`}
          >
            Inspect
          </button>
          <button
            type="button"
            onClick={() => setMobileViewMode('datasheet')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded-[4px] cursor-pointer transition-colors ${
              mobileViewMode === 'datasheet'
                ? 'bg-[var(--cep-surface)] text-[var(--cep-text)] shadow-xs'
                : 'text-[var(--cep-text-muted)]'
            }`}
          >
            Data Sheet
          </button>
        </div>
      </div>

      {/* Global Error Banner */}
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between border-b border-[var(--cep-err-border)] bg-[var(--cep-err-bg)] px-3.5 py-2 text-[12px] text-[var(--cep-err)] shrink-0"
        >
          <span className="font-medium">{error}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={clearError}
            className="p-0.5 rounded hover:bg-black/10 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Main Workbench Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Mobile/Tablet Drawer Backdrop */}
        {mobileNavOpen ? (
          <div
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px] lg:hidden"
            aria-hidden="true"
          />
        ) : null}

        {/* Left Dock: 252px Engineering Workspace Navigator */}
        <aside
          aria-label="Primary Engineering Navigation"
          className={`${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
          } ${
            leftDockOpen ? 'lg:translate-x-0 lg:flex' : 'lg:hidden'
          } fixed lg:static inset-y-0 left-0 z-40 w-[252px] shrink-0 border-r border-[var(--cep-border)] bg-[var(--cep-surface-alt)] flex flex-col transition-transform duration-150`}
        >
          <div className="flex items-center justify-between border-b border-[var(--cep-border-subtle)] px-3.5 h-9 shrink-0">
            <span className="label-caps text-[var(--cep-text-muted)]">
              Workspaces · 25
            </span>
            <button
              type="button"
              aria-label="Close navigation drawer"
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] p-1 rounded cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <nav className="flex-1 min-h-0 overflow-y-auto py-2.5 px-2 space-y-4">
            {MODULE_CATEGORIES.map((category) => {
              const items = MODULES_REGISTRY.filter((m) => m.category === category);
              return (
                <div key={category} className="space-y-0.5">
                  <p className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-[0.04em] uppercase text-[var(--cep-text-unit)]">
                    {category}
                  </p>
                  <div className="space-y-0.5">
                    {items.map((mod) => {
                      const Icon = MODULE_ICONS[mod.id];
                      const isActive = activeModule === mod.id;
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => {
                            setActiveModule(mod.id);
                            setMobileNavOpen(false);
                          }}
                          className={`relative w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[5px] text-left text-[12.5px] transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-text)] font-semibold'
                              : 'text-[var(--cep-text-secondary)] hover:bg-[var(--cep-surface-elevated)]/80 hover:text-[var(--cep-text)]'
                          }`}
                        >
                          {isActive ? (
                            <span
                              className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full bg-[var(--cep-vector)]"
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isActive ? 'text-[var(--cep-vector)]' : 'text-[var(--cep-text-muted)]'
                              }`}
                            />
                            <span className="truncate">{mod.name}</span>
                          </span>
                          <span
                            className={`font-mono-tech text-[10px] shrink-0 ${
                              isActive ? 'text-[var(--cep-vector)]' : 'text-[var(--cep-text-unit)]'
                            }`}
                          >
                            {mod.code}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          {/* Quick-Access Engineering Unit Converter (Collapsed by default for clean nav) */}
          <SidebarCalculationsTool />

          {/* Active Operator Profile Footer */}
          {activeUser ? (
            <div className="border-t border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 shrink-0 flex items-center gap-2.5">
              <div
                className="h-7 w-7 rounded-[5px] bg-[var(--cep-surface-elevated)] border border-[var(--cep-border)] text-[var(--cep-text)] font-semibold text-[11px] inline-flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                {getInitials(activeUser.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <p className="text-[12px] font-semibold text-[var(--cep-text)] truncate">
                    {activeUser.name}
                  </p>
                  <span className="font-mono-tech text-[9.5px] font-medium uppercase shrink-0 text-[var(--cep-text-unit)]">
                    Local
                  </span>
                </div>
                <p className="text-[11px] text-[var(--cep-text-muted)] truncate">
                  {ROLE_LABELS[activeUser.role]}
                </p>
              </div>
            </div>
          ) : null}
        </aside>

        {/* Center Column: Main Viewport + Optional Bottom Console */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <main className="flex-1 overflow-y-auto cep-drafting-grid">{children}</main>

          {/* Collapsible Bottom Audit / Sync Drawer */}
          {bottomPanelOpen && snapshot ? (
            <section
              aria-label="Workspace Telemetry Console"
              className="h-[224px] shrink-0 border-t border-[var(--cep-border)] bg-[var(--cep-surface)] flex flex-col"
            >
              <div className="h-9 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 flex items-center justify-between">
                <div className="flex items-center gap-4 h-full">
                  <button
                    type="button"
                    onClick={() => setBottomTab('audit')}
                    className={`h-full inline-flex items-center gap-1.5 text-[12px] font-medium border-b-2 transition-colors cursor-pointer ${
                      bottomTab === 'audit'
                        ? 'border-[var(--cep-vector)] text-[var(--cep-text)]'
                        : 'border-transparent text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                    }`}
                  >
                    <span>Audit Log</span>
                    <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-unit)]">
                      {snapshot.auditLogs.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('sync')}
                    className={`h-full inline-flex items-center gap-1.5 text-[12px] font-medium border-b-2 transition-colors cursor-pointer ${
                      bottomTab === 'sync'
                        ? 'border-[var(--cep-vector)] text-[var(--cep-text)]'
                        : 'border-transparent text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                    }`}
                  >
                    <span>Sync Queue</span>
                    <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-unit)]">
                      {snapshot.syncQueue.length}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  aria-label="Close bottom console"
                  onClick={() => setBottomPanelOpen(false)}
                  className="text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] p-1 rounded hover:bg-[var(--cep-surface-elevated)] cursor-pointer transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono-tech text-[11.5px] divide-y divide-[var(--cep-border-subtle)]">
                {bottomTab === 'audit'
                  ? [...snapshot.auditLogs]
                      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
                      .slice(0, 30)
                      .map((log) => (
                        <div key={log.id} className="flex items-center gap-3 py-1.5">
                          <span className="text-[var(--cep-text-unit)] shrink-0">
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </span>
                          <span className="text-[var(--cep-vector)] font-medium shrink-0">
                            {log.action}
                          </span>
                          <span className="text-[var(--cep-text)] truncate">{log.summary}</span>
                        </div>
                      ))
                  : snapshot.syncQueue.length === 0
                  ? (
                    <p className="text-[var(--cep-text-muted)] py-4 font-sans text-[12px]">
                      Sync queue is empty. Offline edits automatically append here.
                    </p>
                    )
                  : [...snapshot.syncQueue]
                      .reverse()
                      .map((q) => (
                        <div key={q.id} className="flex items-center justify-between gap-2 py-1.5">
                          <span className="truncate">
                            {q.operation} · {q.entityType}/{q.entityId}
                          </span>
                          <StatusPill
                            tone={
                              q.status === 'synced'
                                ? 'ok'
                                : q.status === 'conflict' || q.status === 'requires_manual_review'
                                ? 'err'
                                : q.status === 'cancelled_locally' || q.status === 'superseded'
                                ? 'neutral'
                                : 'warn'
                            }
                          >
                            {q.status}
                          </StatusPill>
                        </div>
                      ))}
              </div>
            </section>
          ) : null}
        </div>

        {/* Right Dock: 296px Contextual Property Inspector */}
        {rightDockOpen && snapshot ? (
          <aside
            aria-label="Contextual Property Inspector"
            className="hidden xl:flex w-[296px] shrink-0 border-l border-[var(--cep-border)] bg-[var(--cep-surface)] flex-col"
          >
            <div className="h-9 border-b border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-4 h-full">
                <button
                  type="button"
                  onClick={() => setInspectorTab('properties')}
                  className={`h-full inline-flex items-center text-[12px] font-medium border-b-2 transition-colors cursor-pointer ${
                    inspectorTab === 'properties'
                      ? 'border-[var(--cep-vector)] text-[var(--cep-text)]'
                      : 'border-transparent text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                  }`}
                >
                  Properties
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('operator')}
                  className={`h-full inline-flex items-center text-[12px] font-medium border-b-2 transition-colors cursor-pointer ${
                    inspectorTab === 'operator'
                      ? 'border-[var(--cep-vector)] text-[var(--cep-text)]'
                      : 'border-transparent text-[var(--cep-text-muted)] hover:text-[var(--cep-text)]'
                  }`}
                >
                  Operator & Sync
                </button>
              </div>
              <button
                type="button"
                aria-label="Hide Right Inspector Dock"
                title="Hide Inspector"
                onClick={() => setRightDockOpen(false)}
                className="text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] p-1 rounded hover:bg-[var(--cep-surface-elevated)] cursor-pointer transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {inspectorTab === 'properties' ? (
                <div>
                  <div className="px-3 py-2 bg-[var(--cep-surface-alt)]/70 border-b border-[var(--cep-border-subtle)]">
                    <span className="label-caps text-[var(--cep-text-muted)]">
                      Active Module Context
                    </span>
                  </div>
                  <PropertyGridRow label="Module" value={currentMod.name} mono={false} />
                  <PropertyGridRow label="Module Code" value={currentMod.code} />
                  <PropertyGridRow
                    label="Target Phase"
                    value={`Phase ${String(currentMod.targetPhase).padStart(2, '0')}`}
                  />
                  <PropertyGridRow label="Frontend" value={currentMod.frontendStatus} mono={false} />
                  <PropertyGridRow label="Database" value={currentMod.databaseStatus} mono={false} />

                  <div className="px-3 py-2 bg-[var(--cep-surface-alt)]/70 border-y border-[var(--cep-border-subtle)] mt-2">
                    <span className="label-caps text-[var(--cep-text-muted)]">
                      Active Project Context
                    </span>
                  </div>
                  {activeProject ? (
                    <>
                      <PropertyGridRow label="Code" value={activeProject.code} />
                      <PropertyGridRow label="Name" value={activeProject.name} mono={false} />
                      <PropertyGridRow label="Location" value={activeProject.location} mono={false} />
                      <PropertyGridRow label="Design Code" value={activeProject.designCode} />
                      <PropertyGridRow
                        label="Progress"
                        value={activeProject.progress.toFixed(1)}
                        unit="%"
                      />
                      <PropertyGridRow
                        label="Contract"
                        value={activeProject.contractAmount.toLocaleString('en-US')}
                        unit={activeProject.currency}
                      />
                    </>
                  ) : (
                    <div className="p-3.5 text-[12px] text-[var(--cep-text-muted)]">
                      Select a project to inspect properties.
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <div className="px-3 py-2 bg-[var(--cep-surface-alt)]/70 border-b border-[var(--cep-border-subtle)]">
                    <span className="label-caps text-[var(--cep-text-muted)]">
                      Session & Persistence
                    </span>
                  </div>
                  <PropertyGridRow label="Operator" value={activeUser?.name ?? '—'} mono={false} />
                  <PropertyGridRow
                    label="Role"
                    value={activeUser ? ROLE_LABELS[activeUser.role] : '—'}
                    mono={false}
                  />
                  <PropertyGridRow label="Unit System" value={units} />
                  <PropertyGridRow
                    label="Default Code"
                    value={snapshot.settings.defaultDesignCode}
                  />
                  <PropertyGridRow
                    label="IndexedDB"
                    value={`v${snapshot.schemaVersion} Ready`}
                  />
                  <PropertyGridRow
                    label="Sync Pending"
                    value={String(pendingSync)}
                    unit="ops"
                  />
                  <PropertyGridRow
                    label="Storage Mode"
                    value="Offline-First IndexedDB"
                    mono={false}
                  />
                </div>
              )}
            </div>
          </aside>
        ) : null}
      </div>

      {/* Subtle 26px Desktop Window Footer Bar (Real Workspace State & Quick Pane Actions) */}
      <footer className="hidden sm:flex h-[26px] shrink-0 border-t border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3 items-center justify-between gap-4 text-[11px] text-[var(--cep-text-muted)] select-none">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-secondary)] truncate">
            {activeProject ? `${activeProject.code} · ${activeProject.location}` : 'No active project selected'}
          </span>
          <span className="text-[var(--cep-border)]" aria-hidden="true">|</span>
          <span className="font-mono-tech text-[10.5px] whitespace-nowrap">
            {activeProject?.designCode ?? snapshot?.settings.defaultDesignCode ?? 'ACI 318'}
          </span>
          <span className="text-[var(--cep-border)]" aria-hidden="true">|</span>
          <span className="font-mono-tech text-[10.5px] whitespace-nowrap">
            {units} · {snapshot?.settings.currency ?? 'PKR'}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setBottomPanelOpen((v) => !v)}
            className="hover:text-[var(--cep-text)] transition-colors cursor-pointer whitespace-nowrap"
          >
            Audit ({snapshot?.auditLogs.length ?? 0}) · Queue ({pendingSync})
          </button>
          <span className="text-[var(--cep-border)]" aria-hidden="true">|</span>
          <span className="whitespace-nowrap">
            {offlineStatus.lastSyncedShort === 'Not synced'
              ? 'Local IndexedDB'
              : `Synced ${offlineStatus.lastSyncedShort}`}
          </span>
        </div>
      </footer>

      {/* Quiet Action Feedback Toast */}
      {commandToast ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="command-palette-toast"
          className="fixed bottom-9 right-4 z-40 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3.5 py-2 rounded-[6px] text-[12px] font-medium text-[var(--cep-text)] flex items-center gap-2"
          style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
        >
          <Check className="h-3.5 w-3.5 text-[var(--cep-ok)] shrink-0" aria-hidden="true" />
          <span>{commandToast}</span>
        </div>
      ) : null}

      <CommandPalette
        open={paletteOpen}
        initialQuery={paletteInitialQuery}
        onClose={() => setPaletteOpen(false)}
        leftDockOpen={leftDockOpen}
        rightDockOpen={rightDockOpen}
        bottomPanelOpen={bottomPanelOpen}
        onToggleLeftDock={() => setLeftDockOpen((v) => !v)}
        onToggleRightDock={() => setRightDockOpen((v) => !v)}
        onToggleBottomPanel={() => setBottomPanelOpen((v) => !v)}
        onToggleFocusMode={() => {
          const shouldHide = leftDockOpen || rightDockOpen;
          setLeftDockOpen(!shouldHide);
          setRightDockOpen(!shouldHide);
        }}
        onOpenBottomTab={(tab) => {
          setBottomTab(tab);
          setBottomPanelOpen(true);
        }}
        onOpenNewProject={() => setGlobalNewProjectOpen(true)}
        onOpenAiChat={() => setChatOpen(true)}
        onNotify={showCommandToast}
      />
      <EngineeringChatDrawer open={chatOpen} onClose={() => setChatOpen(false)} />
      <NewProjectModal
        open={globalNewProjectOpen}
        onClose={() => setGlobalNewProjectOpen(false)}
      />
    </div>
  );
}
