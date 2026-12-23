// Global test setup.
//
// Node >= 25 ships an experimental global `localStorage` (backed by
// `--localstorage-file`). Without that flag the getter yields an
// object with no methods, and because it is defined on globalThis it
// shadows the Storage that vitest's jsdom environment would install —
// so `localStorage.clear()` throws in jsdom suites. Replace both
// storages with a small in-memory Storage implementation so tests are
// deterministic on every Node version.

import { afterEach } from 'vitest';
import { IDBKeyRange as FakeKeyRange } from 'fake-indexeddb';
import { unclassified } from './storage-keys.ts';

/** Keys written with a name nobody classified. */
const strangers = new Set<string>();
// A key built at run time escapes the scan of the sources, not this.
afterEach(() => {
  const found = [...strangers];
  strangers.clear();
  if (found.length) throw new Error(`storage keys not classified in src/test/storage-keys.ts: ${found.join(', ')}`);
});

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    if (unclassified(key)) strangers.add(key);
    this.map.set(key, String(value));
  }
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value: new MemoryStorage(),
  });
}

// jsdom has no layout and no ResizeObserver; Svelte's bind:clientHeight
// needs the constructor. Sizes stay 0 (components fall back to a
// default viewport).
if (typeof (globalThis as any).ResizeObserver === 'undefined') {
  (globalThis as any).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

// Many suites hand the stores a fake IDBFactory of their own; the browser's
// key ranges are global.
globalThis.IDBKeyRange ??= FakeKeyRange as unknown as typeof IDBKeyRange;

// i18n: existing suites assert pt-BR copy. jsdom reports `en-US`, so
// pin the browser language to pt-BR; "Automático" then resolves to
// pt-BR exactly like a Brazilian browser. English tests switch with
// `setLocale('en')` (and reset to pt-BR afterwards).
if (typeof navigator !== 'undefined') {
  for (const [k, v] of [['language', 'pt-BR'], ['languages', ['pt-BR', 'pt']]] as const) {
    try {
      Object.defineProperty(navigator, k, { configurable: true, get: () => v });
    } catch {
      /* read-only navigator: resolution falls back to the default pt-BR */
    }
  }
}

// jsdom has no Web Animations: Svelte transitions (toasts) call
// element.animate / getAnimations. A finished no-op animation keeps
// them from throwing after a test ends.
if (typeof Element !== 'undefined') {
  const proto = Element.prototype as any;
  if (typeof proto.getAnimations !== 'function') proto.getAnimations = () => [];
  if (typeof proto.animate !== 'function') {
    proto.animate = () => {
      const a: any = { finished: Promise.resolve(), cancel() {}, finish() {}, play() {}, pause() {}, reverse() {}, onfinish: null, oncancel: null, currentTime: 0, playState: 'finished', effect: null };
      queueMicrotask(() => a.onfinish?.());
      return a;
    };
  }
}
