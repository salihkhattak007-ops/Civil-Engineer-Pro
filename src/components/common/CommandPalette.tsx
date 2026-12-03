import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CornerDownLeft,
  Download,
  FileDown,
  FolderKanban,
  Grid3X3,
  Layers,
  LogIn,
  LogOut,
  Maximize2,
  MessageSquare,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  Ruler,
  Search,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { MODULES_REGISTRY } from '../../modules/registry';
import { ROLE_LABELS, hasPermission } from '../../security/rbac';
import {
  buildCommandCatalog,
  detectMacPlatform,
  getHighlightSegments,
  getPrimaryShortcutLabel,
  moveActiveIndex,
  recordRecentCommandId,
  searchCommandCatalog,
  type CommandPaletteItem,
  type CommandScopeFilter,
} from '../../services/commandPalette';
import { exportDashboardPdfReport } from '../../services/dashboardPdfExport';
import { useAppState } from '../../state/AppStateContext';
import { MODULE_ICONS } from '../shell/moduleIcons';

const RECENT_STORAGE_KEY = 'cep.commandPalette.recent.v1';
const SCOPE_OPTIONS: { id: CommandScopeFilter; label: string; prefix?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'action', label: 'Actions', prefix: '>' },
  { id: 'module', label: 'Modules', prefix: '@' },
  { id: 'project', label: 'Projects', prefix: '#' },
];

function loadRecentIds(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecentIds(ids: string[]): void {
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function renderItemIcon(item: CommandPaletteItem, isSelected: boolean) {
  const cls = `h-3.5 w-3.5 shrink-0 ${
    isSelected ? 'text-[var(--cep-vector)]' : 'text-[var(--cep-text-muted)]'
  }`;

  if (item.category === 'module' && item.moduleId) {
    const ModuleIcon = MODULE_ICONS[item.moduleId] ?? Layers;
    return <ModuleIcon className={cls} />;
  }

  switch (item.icon) {
    case 'plus':
      return <Plus className={cls} />;
    case 'chat':
      return <MessageSquare className={cls} />;
    case 'file-down':
      return <FileDown className={cls} />;
    case 'refresh':
      return <RefreshCw className={cls} />;
    case 'download':
      return <Download className={cls} />;
    case 'sun':
      return <Sun className={cls} />;
    case 'moon':
      return <Moon className={cls} />;
    case 'grid':
      return <Grid3X3 className={cls} />;
    case 'maximize':
      return <Maximize2 className={cls} />;
    case 'layers':
      return <Layers className={cls} />;
    case 'ruler':
      return <Ruler className={cls} />;
    case 'panel-left':
      return <PanelLeft className={cls} />;
    case 'panel-right':
      return <PanelRight className={cls} />;
    case 'panel-bottom':
      return <PanelBottom className={cls} />;
    case 'terminal':
      return <Terminal className={cls} />;
    case 'activity':
      return <Activity className={cls} />;
    case 'log-in':
      return <LogIn className={cls} />;
    case 'log-out':
      return <LogOut className={cls} />;
    case 'project':
      return <FolderKanban className={cls} />;
    default:
      return <Layers className={cls} />;
  }
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => getHighlightSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={`${idx}-${seg.text}`}
            className="bg-[var(--cep-vector)]/20 text-[var(--cep-vector)] rounded-[2px] font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={`${idx}-${seg.text}`}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
}

export interface CommandPaletteProps {
  open: boolean;
  initialQuery?: string;
  onClose: () => void;
  leftDockOpen: boolean;
  rightDockOpen: boolean;
  bottomPanelOpen: boolean;
  onToggleLeftDock: () => void;
  onToggleRightDock: () => void;
  onToggleBottomPanel: () => void;
  onToggleFocusMode?: () => void;
  onOpenBottomTab: (tab: 'audit' | 'sync') => void;
  onOpenNewProject: () => void;
  onOpenAiChat?: () => void;
  onNotify?: (message: string) => void;
}

function CommandPaletteDialog({
  initialQuery = '',
  onClose,
  leftDockOpen,
  rightDockOpen,
  bottomPanelOpen,
  onToggleLeftDock,
  onToggleRightDock,
  onToggleBottomPanel,
  onToggleFocusMode,
  onOpenBottomTab,
  onOpenNewProject,
  onOpenAiChat,
  onNotify,
}: Omit<CommandPaletteProps, 'open'>) {
  const {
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
    syncNow,
    exportBackup,
    refreshHealth,
  } = useAppState();

  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState<CommandScopeFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentIds());
  const blueprintMode = appThemeClass === 'blueprint-mode';

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const skipFocusRestoreRef = useRef(false);

  const isMac = useMemo(() => detectMacPlatform(), []);
  const primaryShortcut = useMemo(() => getPrimaryShortcutLabel(isMac), [isMac]);

  const currentTheme = snapshot?.settings.theme ?? 'dark';
  const currentUnits = snapshot?.settings.unitSystem ?? 'SI';
  const canCreateProject = activeUser ? hasPermission(activeUser.role, 'project:create') : false;

  // Focus input on mount and restore prior focus on unmount when closed cleanly
  useEffect(() => {
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (input) {
        input.focus();
        const len = input.value.length;
        input.setSelectionRange(len, len);
      }
    });

    return () => {
      cancelAnimationFrame(frame);
      if (!skipFocusRestoreRef.current) {
        const prev = previouslyFocusedRef.current;
        if (prev && prev.isConnected && typeof prev.focus === 'function') {
          prev.focus();
        }
      }
    };
  }, []);

  const catalog = useMemo(
    () =>
      buildCommandCatalog({
        modules: MODULES_REGISTRY,
        projects: snapshot?.projects ?? [],
        activeModule,
        activeProjectId: activeProject?.id ?? null,
        theme: currentTheme,
        blueprintMode,
        unitSystem: currentUnits,
        leftDockOpen,
        rightDockOpen,
        bottomPanelOpen,
        pendingSyncCount: snapshot?.metrics.pendingSyncCount ?? 0,
        canCreateProject,
      }),
    [
      snapshot?.projects,
      snapshot?.metrics.pendingSyncCount,
      activeModule,
      activeProject?.id,
      currentTheme,
      blueprintMode,
      currentUnits,
      leftDockOpen,
      rightDockOpen,
      bottomPanelOpen,
      canCreateProject,
    ]
  );

  const searchResult = useMemo(
    () =>
      searchCommandCatalog({
        catalog,
        rawQuery: query,
        scope,
        recentIds,
      }),
    [catalog, query, scope, recentIds]
  );

  const clampedActiveIndex =
    searchResult.flatItems.length === 0
      ? -1
      : Math.min(Math.max(activeIndex, 0), searchResult.flatItems.length - 1);

  const activeItem =
    clampedActiveIndex >= 0 ? searchResult.flatItems[clampedActiveIndex] ?? null : null;

  useEffect(() => {
    if (!activeItem) return;
    const node = itemRefs.current.get(activeItem.id);
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [activeItem]);

  const clearRecentHistory = useCallback(() => {
    setRecentIds([]);
    saveRecentIds([]);
    setActiveIndex(0);
    inputRef.current?.focus();
  }, []);

  const executeItem = useCallback(
    async (item: CommandPaletteItem) => {
      const nextRecents = recordRecentCommandId(recentIds, item.id);
      setRecentIds(nextRecents);
      saveRecentIds(nextRecents);

      // Actions that open another modal/drawer should not pull focus back to the header trigger
      if (
        item.actionId === 'action:new-project' ||
        item.actionId === 'action:open-ai-chat'
      ) {
        skipFocusRestoreRef.current = true;
      }

      onClose();

      if (item.category === 'module' && item.moduleId) {
        setActiveModule(item.moduleId);
        return;
      }

      if (item.category === 'project' && item.projectId) {
        await setActiveProjectId(item.projectId);
        onNotify?.(`Active project switched to ${item.badge ?? item.title}`);
        return;
      }

      switch (item.actionId) {
        case 'action:new-project':
          onOpenNewProject();
          break;
        case 'action:export-dashboard-pdf': {
          if (!snapshot) {
            onNotify?.('Workspace data is still loading.');
            break;
          }
          try {
            const result = exportDashboardPdfReport({
              snapshot,
              activeProject,
              scope: activeProject ? 'active_project' : 'all_projects',
              actor: {
                name: activeUser?.name ?? 'Principal Civil Engineer',
                roleLabel: activeUser ? ROLE_LABELS[activeUser.role] : 'Engineer',
              },
            });
            onNotify?.(`Exported ${result.filename} (${result.pageCount} pages)`);
          } catch (err) {
            onNotify?.(err instanceof Error ? err.message : 'PDF report export failed.');
          }
          break;
        }
        case 'action:open-ai-chat':
          onOpenAiChat?.();
          break;
        case 'action:sync-now': {
          try {
            const res = await syncNow();
            onNotify?.(res.message);
          } catch (err) {
            onNotify?.(err instanceof Error ? err.message : 'Workspace sync failed.');
          }
          break;
        }
        case 'action:theme-toggle': {
          const nextLabel = currentTheme === 'light' ? 'Dark' : 'Light';
          await toggleTheme();
          onNotify?.(`Switched to ${nextLabel} Theme`);
          break;
        }
        case 'action:blueprint-mode-toggle': {
          const nextMode = toggleBlueprintMode();
          onNotify?.(
            nextMode === 'blueprint-mode'
              ? 'Blueprint Mode enabled'
              : 'Default UI theme restored'
          );
          break;
        }
        case 'action:units-toggle': {
          const nextUnit = currentUnits === 'SI' ? 'Imperial' : 'SI';
          await setUnitSystem(nextUnit);
          onNotify?.(`Unit system switched to ${nextUnit}`);
          break;
        }
        case 'action:toggle-focus-mode': {
          const enteringFocus = leftDockOpen || rightDockOpen;
          if (onToggleFocusMode) {
            onToggleFocusMode();
          } else {
            onToggleLeftDock();
            onToggleRightDock();
          }
          onNotify?.(enteringFocus ? 'Focus Mode enabled' : 'Side docks restored');
          break;
        }
        case 'action:toggle-left-sidebar':
          onToggleLeftDock();
          break;
        case 'action:toggle-right-inspector':
          onToggleRightDock();
          break;
        case 'action:toggle-bottom-console':
          onToggleBottomPanel();
          break;
        case 'action:open-audit-log':
          onOpenBottomTab('audit');
          break;
        case 'action:open-sync-queue':
          onOpenBottomTab('sync');
          break;
        case 'action:export-backup': {
          try {
            const payload = await exportBackup();
            const blob = new Blob([JSON.stringify(payload, null, 2)], {
              type: 'application/json',
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const stamp = new Date().toISOString().slice(0, 10);
            a.href = url;
            a.download = `civil-engineer-pro-backup-${stamp}.json`;
            a.click();
            URL.revokeObjectURL(url);
            onNotify?.('Workspace backup exported (JSON)');
          } catch (err) {
            onNotify?.(err instanceof Error ? err.message : 'Backup export failed.');
          }
          break;
        }
        case 'action:refresh-health':
          await refreshHealth();
          onNotify?.('System & storage diagnostics refreshed');
          break;
        default:
          break;
      }
    },
    [
      recentIds,
      onClose,
      setActiveModule,
      setActiveProjectId,
      onNotify,
      onOpenNewProject,
      snapshot,
      activeProject,
      activeUser,
      onOpenAiChat,
      syncNow,
      currentTheme,
      toggleTheme,
      toggleBlueprintMode,
      currentUnits,
      setUnitSystem,
      leftDockOpen,
      rightDockOpen,
      onToggleFocusMode,
      onToggleLeftDock,
      onToggleRightDock,
      onToggleBottomPanel,
      onOpenBottomTab,
      exportBackup,
      refreshHealth,
    ]
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const total = searchResult.flatItems.length;

    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === 'Backspace' && query === '' && scope !== 'all') {
      e.preventDefault();
      setScope('all');
      setActiveIndex(0);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => moveActiveIndex(prev, 1, total));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => moveActiveIndex(prev, -1, total));
      return;
    }

    if (e.key === 'PageDown') {
      e.preventDefault();
      if (total > 0) setActiveIndex((prev) => Math.min(total - 1, Math.max(0, prev) + 5));
      return;
    }

    if (e.key === 'PageUp') {
      e.preventDefault();
      if (total > 0) setActiveIndex((prev) => Math.max(0, prev - 5));
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      if (total > 0) setActiveIndex(0);
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      if (total > 0) setActiveIndex(total - 1);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const idx = SCOPE_OPTIONS.findIndex((opt) => opt.id === searchResult.effectiveScope);
      const delta = e.shiftKey ? -1 : 1;
      const next = SCOPE_OPTIONS[(idx + delta + SCOPE_OPTIONS.length) % SCOPE_OPTIONS.length];
      if (searchResult.prefixOperator) {
        setQuery(query.replace(/^\s*[>#@/]\s*/, ''));
      }
      setScope(next.id);
      setActiveIndex(0);
      return;
    }

    if (e.key === 'Enter' && activeItem) {
      e.preventDefault();
      void executeItem(activeItem);
    }
  };

  let runningFlatIndex = -1;

  return (
    <div
      data-testid="command-palette-dialog"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 backdrop-blur-[2px] pt-[8vh] sm:pt-[10vh] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-2xl border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[8px] overflow-hidden flex flex-col"
        style={{ boxShadow: 'var(--cep-shadow-flyout)' }}
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 border-b border-[var(--cep-border)] bg-[var(--cep-surface)] px-3.5 sm:px-4 h-12 shrink-0">
          <Search className="h-4 w-4 text-[var(--cep-vector)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeItem ? `cmd-opt-${activeItem.id}` : undefined}
            aria-label="Search modules, workspace actions, and projects"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to module (@), switch project (#), or run action (>)…"
            className="w-full bg-transparent text-[13.5px] text-[var(--cep-text)] placeholder:text-[var(--cep-text-unit)] focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search query"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              className="text-[11px] font-medium text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] px-1.5 py-0.5 rounded-[4px] hover:bg-[var(--cep-surface-elevated)] cursor-pointer transition-colors shrink-0"
            >
              Clear
            </button>
          ) : null}
          <kbd className="hidden sm:inline-block font-mono-tech text-[10px] text-[var(--cep-text-unit)] bg-[var(--cep-surface-alt)] border border-[var(--cep-border)] rounded-[4px] px-1.5 py-0.5 shrink-0">
            ESC
          </kbd>
          <button
            type="button"
            aria-label="Close command palette"
            onClick={onClose}
            className="text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] p-1 rounded-[4px] hover:bg-[var(--cep-surface-elevated)] cursor-pointer transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope Filter Bar */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)] shrink-0">
          <div
            className="inline-flex items-center gap-1 overflow-x-auto"
            role="tablist"
            aria-label="Command scope filter"
          >
            {SCOPE_OPTIONS.map((opt) => {
              const isSelected = searchResult.effectiveScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    if (searchResult.prefixOperator) {
                      setQuery(query.replace(/^\s*[>#@/]\s*/, ''));
                    }
                    setScope(opt.id);
                    setActiveIndex(0);
                    inputRef.current?.focus();
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
                      : 'text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] hover:bg-[var(--cep-surface-elevated)]'
                  }`}
                >
                  <span>{opt.label}</span>
                  {opt.prefix ? (
                    <span className="font-mono-tech text-[10px] opacity-60">{opt.prefix}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <span
            data-testid="command-palette-count"
            className="hidden sm:inline font-mono-tech text-[10.5px] text-[var(--cep-text-unit)] tabular-nums shrink-0"
          >
            {searchResult.flatItems.length} result{searchResult.flatItems.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Results List */}
        <div
          id="command-palette-listbox"
          role="listbox"
          aria-label="Available commands and engineering modules"
          className="max-h-[min(420px,56vh)] overflow-y-auto divide-y divide-[var(--cep-border-subtle)] bg-[var(--cep-surface-alt)]/35"
        >
          {searchResult.flatItems.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-2">
              <p className="text-[13px] font-semibold text-[var(--cep-text)]">
                No matching modules or commands
              </p>
              <p className="text-[12px] text-[var(--cep-text-muted)] max-w-md mx-auto">
                Try searching by discipline (BOQ, Structural, CAD, GIS), project code, or an action
                like &ldquo;pdf&rdquo;, &ldquo;units&rdquo;, or &ldquo;theme&rdquo;.
              </p>
              {query || scope !== 'all' ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setScope('all');
                    setActiveIndex(0);
                    inputRef.current?.focus();
                  }}
                  className="mt-1 inline-flex items-center px-3 py-1.5 rounded-[5px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[11.5px] font-medium text-[var(--cep-text)] hover:border-[var(--cep-text-unit)] cursor-pointer transition-colors"
                >
                  Reset search &amp; filters
                </button>
              ) : null}
            </div>
          ) : (
            searchResult.sections.map((section) => (
              <div key={section.key} className="p-2">
                <div className="flex items-center justify-between px-2.5 py-1">
                  <p className="label-caps text-[var(--cep-text-unit)]">{section.label}</p>
                  {section.key === 'recent' ? (
                    <button
                      type="button"
                      onClick={clearRecentHistory}
                      className="text-[10.5px] font-medium text-[var(--cep-text-unit)] hover:text-[var(--cep-text)] cursor-pointer transition-colors"
                    >
                      Clear recent
                    </button>
                  ) : null}
                </div>
                <div className="space-y-0.5">
                  {section.items.map((item) => {
                    runningFlatIndex += 1;
                    const itemFlatIndex = runningFlatIndex;
                    const isSelected = itemFlatIndex === clampedActiveIndex;
                    return (
                      <button
                        key={`${section.key}-${item.id}`}
                        id={`cmd-opt-${item.id}`}
                        ref={(el) => {
                          if (el) {
                            itemRefs.current.set(item.id, el);
                          } else {
                            itemRefs.current.delete(item.id);
                          }
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setActiveIndex(itemFlatIndex)}
                        onClick={() => void executeItem(item)}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-[5px] text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--cep-vector-bg)] text-[var(--cep-text)]'
                            : 'text-[var(--cep-text-secondary)] hover:bg-[var(--cep-surface-elevated)]/70'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {renderItemIcon(item, isSelected)}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[12.5px] font-medium text-[var(--cep-text)] truncate">
                                <HighlightedText text={item.title} query={query} />
                              </span>
                              {item.isCurrent ? (
                                <span className="text-[10.5px] font-medium text-[var(--cep-vector)] shrink-0">
                                  Active
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-[var(--cep-text-muted)] truncate">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {item.badge ? (
                            <span className="font-mono-tech text-[10.5px] text-[var(--cep-text-muted)] tabular-nums">
                              {item.badge}
                            </span>
                          ) : null}
                          {isSelected ? (
                            <CornerDownLeft
                              className="h-3.5 w-3.5 text-[var(--cep-vector)] shrink-0"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Keyboard Navigation Legend Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cep-border)] bg-[var(--cep-surface-alt)] px-3.5 py-2 text-[11px] text-[var(--cep-text-muted)] shrink-0">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono-tech text-[10px] bg-[var(--cep-surface)] border border-[var(--cep-border)] rounded-[3px] px-1">
                ↑↓
              </kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono-tech text-[10px] bg-[var(--cep-surface)] border border-[var(--cep-border)] rounded-[3px] px-1">
                ↵
              </kbd>
              <span>Run</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono-tech text-[10px] bg-[var(--cep-surface)] border border-[var(--cep-border)] rounded-[3px] px-1">
                Tab
              </kbd>
              <span>Scope</span>
            </span>
            <span className="hidden sm:inline-flex items-center gap-1">
              <kbd className="font-mono-tech text-[10px] bg-[var(--cep-surface)] border border-[var(--cep-border)] rounded-[3px] px-1">
                &gt; # @
              </kbd>
              <span>Filter</span>
            </span>
          </div>
          <span className="hidden sm:inline font-mono-tech text-[10.5px] text-[var(--cep-text-unit)]">
            {primaryShortcut} · {isMac ? '⌘⇧P' : 'Ctrl+Shift+P'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function CommandPalette(props: CommandPaletteProps) {
  if (!props.open) return null;
  const { open: _open, ...dialogProps } = props;
  void _open;
  return <CommandPaletteDialog key={dialogProps.initialQuery ?? ''} {...dialogProps} />;
}
