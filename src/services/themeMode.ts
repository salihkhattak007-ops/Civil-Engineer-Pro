export type AppThemeClass = 'default' | 'blueprint-mode';

export const APP_THEME_CLASSES: readonly AppThemeClass[] = ['default', 'blueprint-mode'] as const;

export const APP_THEME_STORAGE_KEY = 'cep_theme_class';
export const LEGACY_BLUEPRINT_STORAGE_KEY = 'cep_blueprint_mode';
export const THEME_TRANSITION_CLASS = 'cep-theme-transition';
export const THEME_TRANSITION_DURATION_MS = 280;

export interface ClassListLike {
  add: (...tokens: string[]) => void;
  remove: (...tokens: string[]) => void;
  contains?: (token: string) => boolean;
}

export interface ThemeRootLike {
  classList: ClassListLike;
}

export type StorageReader = Pick<Storage, 'getItem'>;
export type StorageWriter = Pick<Storage, 'setItem'>;

export interface ThemeTransitionScheduler {
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
}

let activeTransitionTimer: ReturnType<typeof setTimeout> | null = null;

export function normalizeAppThemeClass(value: unknown): AppThemeClass {
  if (typeof value !== 'string') return 'default';
  const normalized = value.trim().toLowerCase();
  if (
    normalized === 'blueprint-mode' ||
    normalized === 'blueprint' ||
    normalized === 'true'
  ) {
    return 'blueprint-mode';
  }
  return 'default';
}

export function toggleAppThemeClass(current: AppThemeClass): AppThemeClass {
  return current === 'blueprint-mode' ? 'default' : 'blueprint-mode';
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function getDefaultRoot(): ThemeRootLike | null {
  try {
    return typeof document !== 'undefined' ? document.documentElement : null;
  } catch {
    return null;
  }
}

export function readPersistedThemeClass(
  storage: StorageReader | null | undefined = getDefaultStorage()
): AppThemeClass {
  if (!storage) return 'default';
  try {
    const primary = storage.getItem(APP_THEME_STORAGE_KEY);
    if (primary !== null) {
      return normalizeAppThemeClass(primary);
    }
    const legacy = storage.getItem(LEGACY_BLUEPRINT_STORAGE_KEY);
    if (legacy !== null) {
      return legacy === 'true' ? 'blueprint-mode' : 'default';
    }
  } catch {
    // Ignore storage read failures in restricted environments
  }
  return 'default';
}

export function writePersistedThemeClass(
  mode: AppThemeClass,
  storage: StorageWriter | null | undefined = getDefaultStorage()
): AppThemeClass {
  const normalized = normalizeAppThemeClass(mode);
  if (storage) {
    try {
      storage.setItem(APP_THEME_STORAGE_KEY, normalized);
      storage.setItem(
        LEGACY_BLUEPRINT_STORAGE_KEY,
        normalized === 'blueprint-mode' ? 'true' : 'false'
      );
    } catch {
      // Ignore storage write failures in restricted environments
    }
  }
  return normalized;
}

export function applyAppThemeClass(
  mode: AppThemeClass,
  root: ThemeRootLike | null | undefined = getDefaultRoot()
): AppThemeClass {
  const normalized = normalizeAppThemeClass(mode);
  if (root?.classList) {
    root.classList.remove('default', 'blueprint-mode');
    root.classList.add(normalized);
  }
  return normalized;
}

export function triggerSmoothThemeTransition(
  root: ThemeRootLike | null | undefined = getDefaultRoot(),
  durationMs: number = THEME_TRANSITION_DURATION_MS,
  scheduler: ThemeTransitionScheduler = {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => globalThis.clearTimeout(id),
  }
): void {
  if (!root?.classList) return;
  if (activeTransitionTimer !== null) {
    scheduler.clearTimeout(activeTransitionTimer);
    activeTransitionTimer = null;
  }
  root.classList.add(THEME_TRANSITION_CLASS);
  activeTransitionTimer = scheduler.setTimeout(() => {
    root.classList.remove(THEME_TRANSITION_CLASS);
    activeTransitionTimer = null;
  }, durationMs);
}

export function initThemeClassFromStorage(
  root: ThemeRootLike | null | undefined = getDefaultRoot(),
  storage: StorageReader | null | undefined = getDefaultStorage()
): AppThemeClass {
  const mode = readPersistedThemeClass(storage);
  return applyAppThemeClass(mode, root);
}

export function setAndPersistThemeClass(
  mode: AppThemeClass,
  root: ThemeRootLike | null | undefined = getDefaultRoot(),
  storage: StorageWriter | null | undefined = getDefaultStorage()
): AppThemeClass {
  const normalized = applyAppThemeClass(mode, root);
  return writePersistedThemeClass(normalized, storage);
}

export function switchAppThemeClassWithTransition(
  mode: AppThemeClass,
  root: ThemeRootLike | null | undefined = getDefaultRoot(),
  storage: StorageWriter | null | undefined = getDefaultStorage(),
  options?: { durationMs?: number; scheduler?: ThemeTransitionScheduler }
): AppThemeClass {
  triggerSmoothThemeTransition(root, options?.durationMs, options?.scheduler);
  return setAndPersistThemeClass(mode, root, storage);
}
