import type {
  ModuleDefinition,
  ModuleId,
  ProjectRecord,
  ThemeMode,
  UnitSystem,
} from '../types/domain';

export type CommandCategory = 'action' | 'module' | 'project';
export type CommandScopeFilter = 'all' | 'action' | 'module' | 'project';

export type WorkspaceActionId =
  | 'action:new-project'
  | 'action:open-ai-chat'
  | 'action:export-dashboard-pdf'
  | 'action:sync-now'
  | 'action:export-backup'
  | 'action:theme-toggle'
  | 'action:blueprint-mode-toggle'
  | 'action:units-toggle'
  | 'action:toggle-focus-mode'
  | 'action:toggle-left-sidebar'
  | 'action:toggle-right-inspector'
  | 'action:toggle-bottom-console'
  | 'action:open-audit-log'
  | 'action:open-sync-queue'
  | 'action:refresh-health';

export type CommandItemIcon =
  | 'plus'
  | 'chat'
  | 'file-down'
  | 'refresh'
  | 'download'
  | 'sun'
  | 'moon'
  | 'grid'
  | 'maximize'
  | 'layers'
  | 'ruler'
  | 'panel-left'
  | 'panel-right'
  | 'panel-bottom'
  | 'terminal'
  | 'activity'
  | 'log-in'
  | 'log-out'
  | 'module'
  | 'project';

export interface CommandPaletteItem {
  id: string;
  category: CommandCategory;
  title: string;
  subtitle: string;
  badge?: string;
  shortcut?: string;
  keywords: string[];
  icon: CommandItemIcon;
  moduleId?: ModuleId;
  projectId?: string;
  actionId?: WorkspaceActionId;
  isCurrent?: boolean;
}

export interface BuildCommandCatalogInput {
  modules: ModuleDefinition[];
  projects: ProjectRecord[];
  activeModule: ModuleId;
  activeProjectId: string | null;
  theme: ThemeMode;
  blueprintMode?: boolean;
  unitSystem: UnitSystem;
  leftDockOpen: boolean;
  rightDockOpen: boolean;
  bottomPanelOpen: boolean;
  pendingSyncCount: number;
  canCreateProject: boolean;
}

export interface CommandSearchSection {
  key: 'recent' | CommandCategory;
  label: string;
  items: CommandPaletteItem[];
}

export interface CommandSearchResult {
  effectiveScope: CommandScopeFilter;
  normalizedQuery: string;
  prefixOperator: '>' | '#' | '@' | '/' | null;
  sections: CommandSearchSection[];
  flatItems: CommandPaletteItem[];
}

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

const MODULE_ALIASES: Partial<Record<ModuleId, string[]>> = {
  dashboard: ['home', 'overview', 'kpi', 'summary', 'command'],
  projects: ['portfolio', 'registry', 'create'],
  'civil-engineering': ['calc', 'beam', 'concrete', 'civil'],
  'quantity-surveying': ['boq', 'mrs', 'nsi', 'cost', 'rate', 'estimation', 'measurement'],
  'surveying-gis': ['map', 'coordinates', 'utm', 'geojson', 'spatial', 'gps'],
  'topographic-survey': ['contours', 'elevation', 'terrain', 'dem', 'topo'],
  'structural-engineering': ['rebar', 'aci', 'eurocode', 'column', 'slab', 'foundation'],
  architecture: ['floorplan', 'building', 'layout', 'design'],
  'cad-bim': ['dwg', 'dxf', 'ifc', 'clash', 'drawing', 'revit', 'autocad'],
  'studio-3d': ['webgl', 'three', 'model', 'mesh', 'render', '3d'],
  'roads-highways': ['alignment', 'pavement', 'highway', 'corridor', 'asphalt'],
  geotechnical: ['soil', 'bearing', 'borehole', 'slope', 'pile'],
  'water-environmental': ['hydrology', 'drainage', 'pipe', 'stormwater', 'sewer'],
  'construction-management': ['schedule', 'gantt', 'tasks', 'critical path', 'progress', 'site'],
  'qaqc-hse': ['inspection', 'quality', 'safety', 'cube test', 'ncr', 'hse'],
  'documents-reports': ['pdf', 'rfi', 'submittal', 'drawings', 'transmittal', 'docs'],
  'contracts-procurement': ['fidic', 'tender', 'variation', 'vo', 'claim', 'ipc'],
  'business-management': ['finance', 'invoice', 'payroll', 'ledger', 'hr'],
  'google-business': ['gbp', 'google maps', 'reviews', 'listing', 'profile'],
  'knowledge-hub': ['codes', 'standards', 'notes', 'library', 'reference'],
  'ai-center': ['assistant', 'gemini', 'copilot', 'analysis'],
  'ai-agents': ['autonomous', 'agent', 'workflow'],
  'automation-center': ['rules', 'triggers', 'pipelines', 'automation'],
  'plugin-marketplace': ['extensions', 'addons', 'plugins'],
  settings: ['preferences', 'backup', 'restore', 'profile', 'security', 'theme', 'units'],
};

export function detectMacPlatform(platformOrUa?: string): boolean {
  const source =
    platformOrUa ??
    (typeof navigator !== 'undefined'
      ? `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`
      : '');
  return /mac|iphone|ipad|ipod/i.test(source);
}

export function getPrimaryShortcutLabel(isMac: boolean): string {
  return isMac ? '⌘K' : 'Ctrl+K';
}

export function parsePrefixQuery(rawQuery: string): {
  prefixOperator: '>' | '#' | '@' | '/' | null;
  forcedScope: CommandScopeFilter | null;
  strippedQuery: string;
} {
  const trimmed = rawQuery.trim();
  if (trimmed.startsWith('>')) {
    return {
      prefixOperator: '>',
      forcedScope: 'action',
      strippedQuery: trimmed.slice(1).trim(),
    };
  }
  if (trimmed.startsWith('#')) {
    return {
      prefixOperator: '#',
      forcedScope: 'project',
      strippedQuery: trimmed.slice(1).trim(),
    };
  }
  if (trimmed.startsWith('@') || trimmed.startsWith('/')) {
    return {
      prefixOperator: trimmed[0] as '@' | '/',
      forcedScope: 'module',
      strippedQuery: trimmed.slice(1).trim(),
    };
  }
  return {
    prefixOperator: null,
    forcedScope: null,
    strippedQuery: trimmed,
  };
}

export function buildCommandCatalog(input: BuildCommandCatalogInput): CommandPaletteItem[] {
  const actions: CommandPaletteItem[] = [];
  const isFocusMode = !input.leftDockOpen && !input.rightDockOpen;
  const isBlueprint = Boolean(input.blueprintMode);

  if (input.canCreateProject) {
    actions.push({
      id: 'action:new-project',
      category: 'action',
      actionId: 'action:new-project',
      title: 'Create New Engineering Project',
      subtitle: 'Open project creation dialog and add to workspace',
      badge: 'Action',
      keywords: ['new', 'create', 'add', 'project', 'register', 'start'],
      icon: 'plus',
    });
  }

  actions.push(
    {
      id: 'action:export-dashboard-pdf',
      category: 'action',
      actionId: 'action:export-dashboard-pdf',
      title: 'Export Dashboard PDF Report',
      subtitle: 'Generate executive PDF report with KPIs, burn rates, and active modules',
      badge: 'PDF',
      keywords: ['pdf', 'export', 'report', 'dashboard', 'executive', 'download', 'print'],
      icon: 'file-down',
    },
    {
      id: 'action:open-ai-chat',
      category: 'action',
      actionId: 'action:open-ai-chat',
      title: 'Open Engineering AI Chat',
      subtitle: 'Multi-turn engineering assistant with specialist roles and live project metrics',
      badge: 'Chat',
      keywords: ['chat', 'gemini', 'ai', 'assistant', 'copilot', 'ask', 'bot', 'review'],
      icon: 'chat',
    },
    {
      id: 'action:sync-now',
      category: 'action',
      actionId: 'action:sync-now',
      title: 'Sync Workspace Now',
      subtitle:
        input.pendingSyncCount > 0
          ? `Flush ${input.pendingSyncCount} pending IndexedDB sync operation(s)`
          : 'Verify local IndexedDB and sync queue state',
      badge: input.pendingSyncCount > 0 ? `${input.pendingSyncCount} pending` : 'Sync',
      keywords: ['sync', 'flush', 'queue', 'indexeddb', 'cloud', 'offline', 'save'],
      icon: 'refresh',
    },
    {
      id: 'action:theme-toggle',
      category: 'action',
      actionId: 'action:theme-toggle',
      title: input.theme === 'light' ? 'Switch to Dark Theme' : 'Switch to Light Theme',
      subtitle:
        input.theme === 'light'
          ? 'Apply Obsidian & Titanium dark workstation palette'
          : 'Apply Swiss Drafting Vellum light studio palette',
      badge: input.theme === 'light' ? 'Dark' : 'Light',
      keywords: ['theme', 'dark', 'light', 'mode', 'appearance', 'color', 'palette'],
      icon: input.theme === 'light' ? 'moon' : 'sun',
    },
    {
      id: 'action:blueprint-mode-toggle',
      category: 'action',
      actionId: 'action:blueprint-mode-toggle',
      title: isBlueprint ? 'Disable Blueprint Drafting Mode' : 'Enable Blueprint Drafting Mode',
      subtitle: isBlueprint
        ? 'Restore standard workstation canvas styling'
        : 'Switch workspace styling to architectural blueprint drafting grid',
      badge: isBlueprint ? 'Blueprint' : 'Standard',
      keywords: ['blueprint', 'drafting', 'grid', 'cad', 'theme', 'mode', 'visual'],
      icon: 'grid',
    },
    {
      id: 'action:units-toggle',
      category: 'action',
      actionId: 'action:units-toggle',
      title:
        input.unitSystem === 'SI'
          ? 'Switch Unit System to Imperial'
          : 'Switch Unit System to SI (Metric)',
      subtitle: `Currently active: ${input.unitSystem === 'SI' ? 'SI (Metric — m, kN, MPa)' : 'Imperial (ft, kip, psi)'}`,
      badge: input.unitSystem === 'SI' ? 'SI → Imp' : 'Imp → SI',
      keywords: ['units', 'si', 'metric', 'imperial', 'feet', 'meters', 'kn', 'psi'],
      icon: 'ruler',
    },
    {
      id: 'action:toggle-focus-mode',
      category: 'action',
      actionId: 'action:toggle-focus-mode',
      title: isFocusMode ? 'Exit Focus Mode (Restore Docks)' : 'Enter Focus Mode (Hide Side Docks)',
      subtitle: isFocusMode
        ? 'Restore Left Navigation Sidebar and Right Property Inspector'
        : 'Maximize central engineering viewport by hiding left and right docks',
      badge: isFocusMode ? 'Active' : 'Zen',
      keywords: ['focus', 'zen', 'fullscreen', 'maximize', 'docks', 'workspace', 'distraction'],
      icon: 'maximize',
    },
    {
      id: 'action:toggle-bottom-console',
      category: 'action',
      actionId: 'action:toggle-bottom-console',
      title: input.bottomPanelOpen ? 'Hide Bottom Telemetry Console' : 'Show Bottom Telemetry Console',
      subtitle: 'Toggle the collapsible Audit Log & Sync Queue console drawer',
      badge: input.bottomPanelOpen ? 'Open' : 'Hidden',
      keywords: ['console', 'bottom', 'drawer', 'panel', 'telemetry', 'toggle', 'dock'],
      icon: 'panel-bottom',
    },
    {
      id: 'action:toggle-left-sidebar',
      category: 'action',
      actionId: 'action:toggle-left-sidebar',
      title: input.leftDockOpen ? 'Hide Left Navigation Sidebar' : 'Show Left Navigation Sidebar',
      subtitle: 'Expand or restore the 25-module engineering navigation pane',
      badge: input.leftDockOpen ? 'Open' : 'Hidden',
      keywords: ['sidebar', 'navigation', 'left', 'pane', 'dock', 'toggle'],
      icon: 'panel-left',
    },
    {
      id: 'action:toggle-right-inspector',
      category: 'action',
      actionId: 'action:toggle-right-inspector',
      title: input.rightDockOpen ? 'Hide Right Property Inspector' : 'Show Right Property Inspector',
      subtitle: 'Toggle contextual module, project, and session inspector dock',
      badge: input.rightDockOpen ? 'Open' : 'Hidden',
      keywords: ['inspector', 'properties', 'right', 'dock', 'pane', 'toggle', 'details'],
      icon: 'panel-right',
    },
    {
      id: 'action:open-audit-log',
      category: 'action',
      actionId: 'action:open-audit-log',
      title: 'Open Workspace Audit Log',
      subtitle: 'Inspect timestamped engineering and security events in bottom console',
      badge: 'Console',
      keywords: ['audit', 'log', 'history', 'trail', 'events', 'console', 'bottom'],
      icon: 'terminal',
    },
    {
      id: 'action:open-sync-queue',
      category: 'action',
      actionId: 'action:open-sync-queue',
      title: 'Open Offline Sync Queue',
      subtitle: 'Inspect queued local mutations and sync status in bottom console',
      badge: 'Console',
      keywords: ['sync', 'queue', 'outbox', 'offline', 'conflicts', 'console', 'bottom'],
      icon: 'panel-bottom',
    },
    {
      id: 'action:export-backup',
      category: 'action',
      actionId: 'action:export-backup',
      title: 'Export Workspace Backup (JSON)',
      subtitle: 'Download integrity-verified local IndexedDB workspace snapshot',
      badge: 'Backup',
      keywords: ['export', 'backup', 'download', 'json', 'snapshot', 'archive', 'save'],
      icon: 'download',
    },
    {
      id: 'action:refresh-health',
      category: 'action',
      actionId: 'action:refresh-health',
      title: 'Refresh System & Storage Diagnostics',
      subtitle: 'Re-check browser storage quota and local backend gateway health',
      badge: 'System',
      keywords: ['refresh', 'health', 'diagnostics', 'storage', 'indexeddb', 'status', 'probe'],
      icon: 'activity',
    }
  );

  const moduleItems: CommandPaletteItem[] = input.modules.map((mod) => ({
    id: `module:${mod.id}`,
    category: 'module',
    moduleId: mod.id,
    title: mod.name,
    subtitle: `${mod.category} · ${mod.description}`,
    badge: mod.code,
    keywords: [
      mod.id,
      mod.shortName,
      mod.code,
      mod.category,
      mod.description,
      ...(MODULE_ALIASES[mod.id] ?? []),
    ],
    icon: 'module',
    isCurrent: mod.id === input.activeModule,
  }));

  const projectItems: CommandPaletteItem[] = input.projects.map((p) => ({
    id: `project:${p.id}`,
    category: 'project',
    projectId: p.id,
    title: p.name,
    subtitle: `${p.code} · ${p.location} · ${p.status} (${p.progress.toFixed(0)}%)`,
    badge: p.code,
    keywords: [p.code, p.name, p.location, p.clientName, p.designCode, p.status, 'project', 'switch'],
    icon: 'project',
    isCurrent: p.id === input.activeProjectId,
  }));

  return [...actions, ...moduleItems, ...projectItems];
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j += 1) {
    if (haystack[j] === needle[i]) i += 1;
  }
  return i === needle.length;
}

function matchesWordSubsequenceOrAcronym(token: string, title: string): boolean {
  if (token.length < 2) return false;
  const words = title.split(/[\s/&()-]+/).filter(Boolean);
  if (words.some((word) => word.length >= token.length && isSubsequence(token, word))) {
    return true;
  }
  const acronym = words.map((w) => w[0]).join('');
  return acronym.length >= token.length && acronym.startsWith(token);
}

export function scoreCommandMatch(item: CommandPaletteItem, tokens: string[]): number {
  if (tokens.length === 0) return 1;

  const title = item.title.toLowerCase();
  const subtitle = item.subtitle.toLowerCase();
  const badge = (item.badge ?? '').toLowerCase();
  const keywords = item.keywords.map((k) => k.toLowerCase());
  const fullQuery = tokens.join(' ');

  let totalScore = 0;

  if (title === fullQuery || badge === fullQuery) {
    totalScore += 180;
  } else if (title.startsWith(fullQuery)) {
    totalScore += 120;
  } else if (title.includes(fullQuery)) {
    totalScore += 80;
  }

  for (const token of tokens) {
    let tokenBest = 0;

    if (badge === token) {
      tokenBest = Math.max(tokenBest, 130);
    } else if (title === token) {
      tokenBest = Math.max(tokenBest, 125);
    } else if (title.startsWith(token)) {
      tokenBest = Math.max(tokenBest, 95);
    } else if (title.split(/[\s/&()-]+/).some((word) => word.startsWith(token))) {
      tokenBest = Math.max(tokenBest, 75);
    } else if (title.includes(token)) {
      tokenBest = Math.max(tokenBest, 60);
    }

    for (const kw of keywords) {
      if (kw === token) {
        tokenBest = Math.max(tokenBest, 72);
      } else if (kw.startsWith(token)) {
        tokenBest = Math.max(tokenBest, 55);
      } else if (kw.includes(token)) {
        tokenBest = Math.max(tokenBest, 42);
      }
    }

    if (subtitle.includes(token)) {
      tokenBest = Math.max(tokenBest, 32);
    }

    if (tokenBest === 0 && matchesWordSubsequenceOrAcronym(token, title)) {
      tokenBest = 18;
    }

    if (tokenBest === 0) {
      return 0;
    }

    totalScore += tokenBest;
  }

  return totalScore;
}

export function getHighlightSegments(text: string, rawQuery: string): HighlightSegment[] {
  const { strippedQuery } = parsePrefixQuery(rawQuery);
  const tokens = strippedQuery
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  if (tokens.length === 0 || text.length === 0) {
    return [{ text, matched: false }];
  }

  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];

  for (const token of tokens) {
    let startIdx = 0;
    while (startIdx < lower.length) {
      const idx = lower.indexOf(token, startIdx);
      if (idx === -1) break;
      ranges.push([idx, idx + token.length]);
      startIdx = idx + token.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text, matched: false }];
  }

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const prev = merged[merged.length - 1];
    if (prev && start <= prev[1]) {
      prev[1] = Math.max(prev[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), matched: false });
    }
    segments.push({ text: text.slice(start, end), matched: true });
    cursor = end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false });
  }

  return segments;
}

export function searchCommandCatalog(params: {
  catalog: CommandPaletteItem[];
  rawQuery: string;
  scope: CommandScopeFilter;
  recentIds?: string[];
}): CommandSearchResult {
  const { prefixOperator, forcedScope, strippedQuery } = parsePrefixQuery(params.rawQuery);
  const normalizedQuery = strippedQuery.toLowerCase();
  const effectiveScope: CommandScopeFilter = forcedScope ?? params.scope;

  const scoped =
    effectiveScope === 'all'
      ? params.catalog
      : params.catalog.filter((item) => item.category === effectiveScope);

  const tokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];

  if (tokens.length === 0) {
    const recentIds = params.recentIds ?? [];
    const byId = new Map(scoped.map((item) => [item.id, item]));
    const recentItems: CommandPaletteItem[] = [];
    const recentSet = new Set<string>();

    for (const id of recentIds) {
      const found = byId.get(id);
      if (found && !recentSet.has(found.id) && recentItems.length < 4) {
        recentItems.push(found);
        recentSet.add(found.id);
      }
    }

    const sections: CommandSearchSection[] = [];
    if (recentItems.length > 0) {
      sections.push({ key: 'recent', label: 'Recent', items: recentItems });
    }

    const actions = scoped.filter((i) => i.category === 'action' && !recentSet.has(i.id));
    const modules = scoped.filter((i) => i.category === 'module' && !recentSet.has(i.id));
    const projects = scoped.filter((i) => i.category === 'project' && !recentSet.has(i.id));

    if (actions.length > 0) {
      sections.push({
        key: 'action',
        label: 'Workspace Actions',
        items: effectiveScope === 'all' ? actions.slice(0, 6) : actions,
      });
    }
    if (projects.length > 0) {
      sections.push({
        key: 'project',
        label: 'Switch Active Project',
        items: effectiveScope === 'all' ? projects.slice(0, 4) : projects,
      });
    }
    if (modules.length > 0) {
      sections.push({
        key: 'module',
        label: `Engineering Modules (${modules.length})`,
        items: modules,
      });
    }

    return {
      effectiveScope,
      normalizedQuery,
      prefixOperator,
      sections,
      flatItems: sections.flatMap((s) => s.items),
    };
  }

  const categoryPriority: Record<CommandCategory, number> = {
    action: 0,
    module: 1,
    project: 2,
  };

  const scored = scoped
    .map((item) => ({ item, score: scoreCommandMatch(item, tokens) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (categoryPriority[a.item.category] !== categoryPriority[b.item.category]) {
        return categoryPriority[a.item.category] - categoryPriority[b.item.category];
      }
      return a.item.title.localeCompare(b.item.title);
    });

  // Group by category and order sections by each section's highest-scoring match
  // so pressing Enter always triggers the true top match across modules, actions, and projects.
  const groupedEntries: {
    key: CommandCategory;
    label: string;
    topScore: number;
    items: CommandPaletteItem[];
  }[] = [];

  const actions = scored.filter((s) => s.item.category === 'action');
  const modules = scored.filter((s) => s.item.category === 'module');
  const projects = scored.filter((s) => s.item.category === 'project');

  if (actions.length > 0) {
    groupedEntries.push({
      key: 'action',
      label: `Workspace Actions (${actions.length})`,
      topScore: actions[0].score,
      items: actions.map((s) => s.item),
    });
  }
  if (modules.length > 0) {
    groupedEntries.push({
      key: 'module',
      label: `Engineering Modules (${modules.length})`,
      topScore: modules[0].score,
      items: modules.map((s) => s.item),
    });
  }
  if (projects.length > 0) {
    groupedEntries.push({
      key: 'project',
      label: `Projects (${projects.length})`,
      topScore: projects[0].score,
      items: projects.map((s) => s.item),
    });
  }

  groupedEntries.sort((a, b) => {
    if (b.topScore !== a.topScore) return b.topScore - a.topScore;
    return categoryPriority[a.key] - categoryPriority[b.key];
  });

  const sections: CommandSearchSection[] = groupedEntries.map(({ key, label, items }) => ({
    key,
    label,
    items,
  }));

  return {
    effectiveScope,
    normalizedQuery,
    prefixOperator,
    sections,
    flatItems: sections.flatMap((s) => s.items),
  };
}

export function moveActiveIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return delta >= 0 ? 0 : total - 1;
  return (current + delta + total) % total;
}

export function recordRecentCommandId(
  existing: string[],
  executedId: string,
  maxItems = 6
): string[] {
  const deduped = existing.filter((id) => id !== executedId);
  return [executedId, ...deduped].slice(0, maxItems);
}
