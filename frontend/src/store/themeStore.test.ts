import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  useThemeStore,
  THEME_STORAGE_KEY,
  applyThemeToDom,
} from './themeStore';

describe('themeStore (Modo Claro / Modo Oscuro)', () => {
  const originalLocalStorage = globalThis.localStorage;
  const originalDocument = globalThis.document;

  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    });

    const classes = new Set<string>();
    const metaMock = { content: '#166534' };
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        documentElement: {
          classList: {
            toggle: (cls: string, force?: boolean) => {
              if (force === undefined) {
                if (classes.has(cls)) classes.delete(cls);
                else classes.add(cls);
              } else if (force) {
                classes.add(cls);
              } else {
                classes.delete(cls);
              }
            },
            contains: (cls: string) => classes.has(cls),
          },
          style: { colorScheme: 'light' },
        },
        querySelector: () => metaMock,
      },
    });

    useThemeStore.getState().setTheme('light');
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: originalLocalStorage,
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: originalDocument,
    });
  });

  it('inicia en modo claro por defecto', () => {
    expect(useThemeStore.getState().theme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('alterna entre modo claro y oscuro con toggleTheme y persiste en localStorage', () => {
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');

    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('setTheme aplica explícitamente el tema solicitado', () => {
    useThemeStore.getState().setTheme('dark');
    expect(useThemeStore.getState().theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('applyThemeToDom no falla cuando document no está definido', () => {
    // @ts-expect-error simulación de entorno sin DOM
    delete globalThis.document;
    expect(() => applyThemeToDom('dark')).not.toThrow();
  });
});
