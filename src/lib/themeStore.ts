import { useSyncExternalStore } from 'react';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'gs_theme_mode';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

function applyThemeToDocument(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', mode === 'dark' ? '#0B1220' : '#ffffff');
  }
}

let currentTheme: ThemeMode = readInitialTheme();
applyThemeToDocument(currentTheme);

const listeners = new Set<() => void>();

export function setThemeMode(mode: ThemeMode) {
  if (currentTheme === mode) return;
  currentTheme = mode;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
  applyThemeToDocument(mode);
  listeners.forEach((l) => l());
}

export function toggleThemeMode() {
  setThemeMode(currentTheme === 'dark' ? 'light' : 'dark');
}

export function getThemeMode(): ThemeMode {
  return currentTheme;
}

function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribeTheme, getThemeMode, () => 'light');
  return {
    theme,
    isDark: theme === 'dark',
    setTheme: setThemeMode,
    toggleTheme: toggleThemeMode,
  };
}
