import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MODULES_REGISTRY } from '../src/modules/registry';
import {
  buildCommandCatalog,
  detectMacPlatform,
  getHighlightSegments,
  getPrimaryShortcutLabel,
  moveActiveIndex,
  parsePrefixQuery,
  recordRecentCommandId,
  searchCommandCatalog,
} from '../src/services/commandPalette';
import type { ProjectRecord } from '../src/types/domain';

const SAMPLE_PROJECTS: ProjectRecord[] = [
  {
    id: 'prj-1',
    code: 'KPR-2026-014',
    name: 'Peshawar Ring Road — Grade Separated Flyover',
    clientName: 'KP Highway Authority',
    consultantName: 'NESPAK Civil Associates',
    contractorName: 'Frontier Infrastructure Corp',
    location: 'Peshawar, KP (UTM 42N)',
    contractAmount: 485_000_000,
    budget: 460_000_000,
    currency: 'PKR',
    startDate: '2026-01-15',
    completionDate: '2027-08-30',
    status: 'Active',
    progress: 42.5,
    designCode: 'ACI 318',
    unitSystem: 'SI',
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-03-10T00:00:00.000Z',
    version: 1,
    syncState: 'synced',
  },
  {
    id: 'prj-2',
    code: 'BLD-2026-008',
    name: 'Regional Medical Complex — 6-Storey RCC Structure',
    clientName: 'Health Infrastructure Dept',
    consultantName: 'Apex Structural Studio',
    contractorName: 'Capital Builders JV',
    location: 'Islamabad (UTM 43N)',
    contractAmount: 215_500_000,
    budget: 205_000_000,
    currency: 'PKR',
    startDate: '2026-02-01',
    completionDate: '2027-05-01',
    status: 'Active',
    progress: 68.0,
    designCode: 'ACI 318',
    unitSystem: 'SI',
    createdAt: '2026-02-01T00:00:00.000Z',
    updatedAt: '2026-03-12T00:00:00.000Z',
    version: 1,
    syncState: 'synced',
  },
];

describe('Global Command Palette Engine', () => {
  it('builds complete catalog across workspace actions, all 25 modules, and projects while respecting RBAC', () => {
    const fullCatalog = buildCommandCatalog({
      modules: MODULES_REGISTRY,
      projects: SAMPLE_PROJECTS,
      activeModule: 'dashboard',
      activeProjectId: 'prj-1',
      theme: 'dark',
      blueprintMode: false,
      unitSystem: 'SI',
      leftDockOpen: true,
      rightDockOpen: true,
      bottomPanelOpen: false,
      pendingSyncCount: 2,
      canCreateProject: true,
    });

    assert.ok(fullCatalog.some((item) => item.id === 'action:new-project'));
    assert.ok(fullCatalog.some((item) => item.id === 'action:export-dashboard-pdf'));
    assert.ok(fullCatalog.some((item) => item.id === 'action:toggle-focus-mode'));
    assert.ok(fullCatalog.some((item) => item.id === 'action:blueprint-mode-toggle'));
    assert.equal(fullCatalog.filter((item) => item.category === 'module').length, 25);
    assert.equal(fullCatalog.filter((item) => item.category === 'project').length, 2);

    const syncAction = fullCatalog.find((item) => item.id === 'action:sync-now');
    assert.ok(syncAction?.subtitle.includes('2 pending'));

    const viewerCatalog = buildCommandCatalog({
      modules: MODULES_REGISTRY,
      projects: SAMPLE_PROJECTS,
      activeModule: 'dashboard',
      activeProjectId: 'prj-1',
      theme: 'light',
      blueprintMode: true,
      unitSystem: 'Imperial',
      leftDockOpen: false,
      rightDockOpen: false,
      bottomPanelOpen: true,
      pendingSyncCount: 0,
      canCreateProject: false,
    });

    assert.equal(viewerCatalog.some((item) => item.id === 'action:new-project'), false);
    assert.equal(
      viewerCatalog.find((item) => item.id === 'action:theme-toggle')?.title,
      'Switch to Dark Theme'
    );
    assert.equal(
      viewerCatalog.find((item) => item.id === 'action:blueprint-mode-toggle')?.title,
      'Disable Blueprint Drafting Mode'
    );
    assert.equal(
      viewerCatalog.find((item) => item.id === 'action:toggle-focus-mode')?.title,
      'Exit Focus Mode (Restore Docks)'
    );
    assert.equal(
      viewerCatalog.find((item) => item.id === 'action:units-toggle')?.title,
      'Switch Unit System to SI (Metric)'
    );
  });

  it('orders matched sections by highest relevance score and supports >, #, @, / prefix operators', () => {
    const catalog = buildCommandCatalog({
      modules: MODULES_REGISTRY,
      projects: SAMPLE_PROJECTS,
      activeModule: 'dashboard',
      activeProjectId: 'prj-1',
      theme: 'dark',
      unitSystem: 'SI',
      leftDockOpen: true,
      rightDockOpen: true,
      bottomPanelOpen: false,
      pendingSyncCount: 0,
      canCreateProject: true,
    });

    // Exact module title match must outrank weaker action keyword matches
    const projectsResult = searchCommandCatalog({ catalog, rawQuery: 'projects', scope: 'all' });
    assert.equal(projectsResult.flatItems[0]?.moduleId, 'projects');
    assert.equal(projectsResult.sections[0]?.key, 'module');

    const boqResult = searchCommandCatalog({ catalog, rawQuery: 'boq', scope: 'all' });
    assert.equal(boqResult.flatItems[0]?.moduleId, 'quantity-surveying');

    const codeResult = searchCommandCatalog({ catalog, rawQuery: '04', scope: 'all' });
    assert.equal(codeResult.flatItems[0]?.moduleId, 'quantity-surveying');

    const actionPrefix = searchCommandCatalog({ catalog, rawQuery: '>theme', scope: 'all' });
    assert.equal(actionPrefix.effectiveScope, 'action');
    assert.equal(actionPrefix.prefixOperator, '>');
    assert.equal(actionPrefix.flatItems[0]?.actionId, 'action:theme-toggle');
    assert.ok(actionPrefix.flatItems.every((item) => item.category === 'action'));

    const projectPrefix = searchCommandCatalog({ catalog, rawQuery: '#BLD', scope: 'all' });
    assert.equal(projectPrefix.effectiveScope, 'project');
    assert.equal(projectPrefix.prefixOperator, '#');
    assert.equal(projectPrefix.flatItems[0]?.projectId, 'prj-2');
    assert.ok(projectPrefix.flatItems.every((item) => item.category === 'project'));

    const modulePrefix = searchCommandCatalog({ catalog, rawQuery: '@struct', scope: 'all' });
    assert.equal(modulePrefix.effectiveScope, 'module');
    assert.equal(modulePrefix.prefixOperator, '@');
    assert.equal(modulePrefix.flatItems[0]?.moduleId, 'structural-engineering');
    assert.ok(modulePrefix.flatItems.every((item) => item.category === 'module'));

    const slashModulePrefix = searchCommandCatalog({ catalog, rawQuery: '/topo', scope: 'all' });
    assert.equal(slashModulePrefix.effectiveScope, 'module');
    assert.equal(slashModulePrefix.flatItems[0]?.moduleId, 'topographic-survey');

    const pdfAction = searchCommandCatalog({ catalog, rawQuery: '>pdf', scope: 'all' });
    assert.equal(pdfAction.flatItems[0]?.actionId, 'action:export-dashboard-pdf');

    // Tight fuzzy matching should support acronyms
    const qsAcronym = searchCommandCatalog({ catalog, rawQuery: '@qs', scope: 'all' });
    assert.equal(qsAcronym.flatItems[0]?.moduleId, 'quantity-surveying');
  });

  it('produces clean highlight segments, parses prefix queries, and formats platform shortcut labels', () => {
    assert.deepEqual(parsePrefixQuery('  > sync '), {
      prefixOperator: '>',
      forcedScope: 'action',
      strippedQuery: 'sync',
    });

    assert.deepEqual(getHighlightSegments('Structural Engineering', '@struct'), [
      { text: 'Struct', matched: true },
      { text: 'ural Engineering', matched: false },
    ]);

    assert.deepEqual(getHighlightSegments('Export Dashboard PDF Report', '>pdf report'), [
      { text: 'Export Dashboard ', matched: false },
      { text: 'PDF', matched: true },
      { text: ' ', matched: false },
      { text: 'Report', matched: true },
    ]);

    assert.deepEqual(getHighlightSegments('Dashboard', ''), [{ text: 'Dashboard', matched: false }]);

    assert.equal(detectMacPlatform('MacIntel'), true);
    assert.equal(detectMacPlatform('Linux x86_64'), false);
    assert.equal(getPrimaryShortcutLabel(true), '⌘K');
    assert.equal(getPrimaryShortcutLabel(false), 'Ctrl+K');
  });

  it('surfaces recent commands on empty query and wraps keyboard selection index safely', () => {
    const catalog = buildCommandCatalog({
      modules: MODULES_REGISTRY,
      projects: SAMPLE_PROJECTS,
      activeModule: 'dashboard',
      activeProjectId: 'prj-1',
      theme: 'dark',
      unitSystem: 'SI',
      leftDockOpen: true,
      rightDockOpen: true,
      bottomPanelOpen: false,
      pendingSyncCount: 0,
      canCreateProject: true,
    });

    const recent = recordRecentCommandId(
      recordRecentCommandId(['module:projects'], 'action:sync-now'),
      'module:quantity-surveying'
    );
    assert.deepEqual(recent, ['module:quantity-surveying', 'action:sync-now', 'module:projects']);

    const emptySearch = searchCommandCatalog({
      catalog,
      rawQuery: '',
      scope: 'all',
      recentIds: recent,
    });
    assert.equal(emptySearch.sections[0]?.key, 'recent');
    assert.equal(emptySearch.sections[0]?.items[0]?.id, 'module:quantity-surveying');

    assert.equal(moveActiveIndex(0, -1, 5), 4);
    assert.equal(moveActiveIndex(4, 1, 5), 0);
    assert.equal(moveActiveIndex(-1, 1, 5), 0);
    assert.equal(moveActiveIndex(0, 1, 0), -1);
  });
});
