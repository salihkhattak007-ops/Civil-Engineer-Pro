import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_THEME_STORAGE_KEY,
  LEGACY_BLUEPRINT_STORAGE_KEY,
  THEME_TRANSITION_CLASS,
  applyAppThemeClass,
  initThemeClassFromStorage,
  normalizeAppThemeClass,
  readPersistedThemeClass,
  setAndPersistThemeClass,
  switchAppThemeClassWithTransition,
  toggleAppThemeClass,
  triggerSmoothThemeTransition,
  writePersistedThemeClass,
  type ThemeRootLike,
} from '../src/services/themeMode';

function createMockStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

function createMockRoot(initialClasses: string[] = ['dark']): ThemeRootLike & { classes: Set<string> } {
  const classes = new Set<string>(initialClasses);
  return {
    classes,
    classList: {
      add(...tokens: string[]) {
        for (const t of tokens) classes.add(t);
      },
      remove(...tokens: string[]) {
        for (const t of tokens) classes.delete(t);
      },
      contains(token: string) {
        return classes.has(token);
      },
    },
  };
}

test('normalizeAppThemeClass maps valid and legacy inputs and defaults safely', () => {
  assert.equal(normalizeAppThemeClass('blueprint-mode'), 'blueprint-mode');
  assert.equal(normalizeAppThemeClass('blueprint'), 'blueprint-mode');
  assert.equal(normalizeAppThemeClass('true'), 'blueprint-mode');
  assert.equal(normalizeAppThemeClass('default'), 'default');
  assert.equal(normalizeAppThemeClass('false'), 'default');
  assert.equal(normalizeAppThemeClass('unknown'), 'default');
  assert.equal(normalizeAppThemeClass(null), 'default');
});

test('toggleAppThemeClass switches strictly between default and blueprint-mode', () => {
  assert.equal(toggleAppThemeClass('default'), 'blueprint-mode');
  assert.equal(toggleAppThemeClass('blueprint-mode'), 'default');
});

test('applyAppThemeClass swaps default and blueprint-mode mutually exclusively without removing dark', () => {
  const root = createMockRoot(['dark']);

  applyAppThemeClass('default', root);
  assert.equal(root.classes.has('default'), true);
  assert.equal(root.classes.has('blueprint-mode'), false);
  assert.equal(root.classes.has('dark'), true);

  applyAppThemeClass('blueprint-mode', root);
  assert.equal(root.classes.has('blueprint-mode'), true);
  assert.equal(root.classes.has('default'), false);
  assert.equal(root.classes.has('dark'), true);

  applyAppThemeClass('default', root);
  assert.equal(root.classes.has('default'), true);
  assert.equal(root.classes.has('blueprint-mode'), false);
  assert.equal(root.classes.has('dark'), true);
});

test('setAndPersistThemeClass writes both primary and legacy localStorage keys and restores on reload', () => {
  const storage = createMockStorage();
  const rootBeforeReload = createMockRoot(['dark']);

  setAndPersistThemeClass('blueprint-mode', rootBeforeReload, storage);
  assert.equal(storage.getItem(APP_THEME_STORAGE_KEY), 'blueprint-mode');
  assert.equal(storage.getItem(LEGACY_BLUEPRINT_STORAGE_KEY), 'true');
  assert.equal(rootBeforeReload.classes.has('blueprint-mode'), true);
  assert.equal(rootBeforeReload.classes.has('default'), false);

  // Simulate full browser reload with fresh root element
  const rootAfterReload = createMockRoot(['dark', 'default']);
  const restored = initThemeClassFromStorage(rootAfterReload, storage);
  assert.equal(restored, 'blueprint-mode');
  assert.equal(rootAfterReload.classes.has('blueprint-mode'), true);
  assert.equal(rootAfterReload.classes.has('default'), false);

  // Switch back to default and verify persistence across second reload
  setAndPersistThemeClass('default', rootAfterReload, storage);
  assert.equal(storage.getItem(APP_THEME_STORAGE_KEY), 'default');
  assert.equal(storage.getItem(LEGACY_BLUEPRINT_STORAGE_KEY), 'false');

  const rootAfterSecondReload = createMockRoot(['dark']);
  const restoredDefault = initThemeClassFromStorage(rootAfterSecondReload, storage);
  assert.equal(restoredDefault, 'default');
  assert.equal(rootAfterSecondReload.classes.has('default'), true);
  assert.equal(rootAfterSecondReload.classes.has('blueprint-mode'), false);
});

test('readPersistedThemeClass supports legacy cep_blueprint_mode key and resists storage errors', () => {
  const legacyTrue = createMockStorage({ [LEGACY_BLUEPRINT_STORAGE_KEY]: 'true' });
  assert.equal(readPersistedThemeClass(legacyTrue), 'blueprint-mode');

  const legacyFalse = createMockStorage({ [LEGACY_BLUEPRINT_STORAGE_KEY]: 'false' });
  assert.equal(readPersistedThemeClass(legacyFalse), 'default');

  const brokenStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };

  assert.equal(readPersistedThemeClass(brokenStorage), 'default');
  assert.equal(writePersistedThemeClass('blueprint-mode', brokenStorage), 'blueprint-mode');
});

test('switchAppThemeClassWithTransition applies transient smooth transition class and persists theme', () => {
  const root = createMockRoot(['dark', 'default']);
  const storage = createMockStorage();
  let scheduledCallback: (() => void) | null = null;
  let clearedCount = 0;

  const mockScheduler = {
    setTimeout(fn: () => void) {
      scheduledCallback = fn;
      return 1 as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout() {
      clearedCount += 1;
      scheduledCallback = null;
    },
  };

  const applied = switchAppThemeClassWithTransition('blueprint-mode', root, storage, {
    durationMs: 280,
    scheduler: mockScheduler,
  });

  assert.equal(applied, 'blueprint-mode');
  assert.equal(root.classes.has('blueprint-mode'), true);
  assert.equal(root.classes.has('default'), false);
  assert.equal(root.classes.has(THEME_TRANSITION_CLASS), true);
  assert.equal(storage.getItem(APP_THEME_STORAGE_KEY), 'blueprint-mode');

  // Rapid second trigger cancels prior timer cleanly
  triggerSmoothThemeTransition(root, 280, mockScheduler);
  assert.equal(clearedCount, 1);
  assert.equal(root.classes.has(THEME_TRANSITION_CLASS), true);

  // Completing the timer removes the transient transition class
  assert.ok(scheduledCallback);
  (scheduledCallback as () => void)();
  assert.equal(root.classes.has(THEME_TRANSITION_CLASS), false);
});
