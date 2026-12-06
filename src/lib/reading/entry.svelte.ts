// Assisted reading: the part the shell imports (docs/SPEC-LEITURA.md §6).
// Tiny on purpose: the gate, the leader keys, the state the pill shows and
// the hooks the lazy engine (session.svelte.ts: the model, the DOM walk, the
// pacer) fills in. Nothing here pulls the model into the entry chunk.

import type { ReplicaKey } from '../offline-store.ts';

/** `Space v r` (reading.enter; `v` is the "ver" group shared with slides). */
export const READING_LEADER = 'vr';
const SETTINGS_KEY = 'lumi.v2.settings';

/** The hidden gate `appearance.reading.enabled` (SPEC-LEITURA §14): the
 *  wave ships behind it. Read straight from the settings blob so the entry
 *  chunk does not carry the settings registry. */
export function readingEnabled(): boolean {
  try {
    const j = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as { settings?: Record<string, unknown> } | null;
    return j?.settings?.['appearance.reading.enabled'] === true;
  } catch {
    return false;
  }
}

/** Key of a note for a book not bound to an account (local-only book). */
export function localKey(vaultID: string, noteID: string): ReplicaKey {
  return { origin: 'local', userID: 'local', vaultID, noteID };
}

/** What the engine needs from the shell (so it never imports the workspace). */
export interface ReadingHost {
  /** Key of the note for the position store (null: no persistence). */
  key: ReplicaKey | null;
  /** The rendered note body (`.md-body`) and the element that scrolls it. */
  body(): HTMLElement | null;
  scroller(): HTMLElement | null;
  /** Language hint of the note (frontmatter `lang`, else the book's). */
  lang(): string;
  /** Follow a link of the lit token (Enter). */
  follow(link: { href?: string; wiki?: string; heading?: string }): void;
  flash(text: string, tone?: 'info' | 'warn'): void;
  help(): void;
  hints(): void;
}

export interface ReadingUi {
  active: boolean;
  paused: boolean;
  ended: boolean;
  mode: 'paced';
  /** 0..1 */
  progress: number;
  /** Time left, seconds (rounded as SPEC-LEITURA §3.5). */
  leftS: number;
  wpm: number;
  /** "Continuar de onde parou (3 min atrás)": the relative age, while asked. */
  resumeAgo: string | null;
  /** The sentence to announce to a screen reader after an explicit move. */
  announce: string;
}

const idle = (): ReadingUi => ({ active: false, paused: true, ended: false, mode: 'paced', progress: 0, leftS: 0, wpm: 250, resumeAgo: null, announce: '' });

export const readingUi = $state<ReadingUi>(idle());

/** Filled by the engine while a session is open. */
export const reading: {
  /** Handles one keydown; true = consumed. */
  key: ((e: KeyboardEvent) => boolean) | null;
  toggle: (() => void) | null;
  exit: (() => void) | null;
  pause: (() => void) | null;
  wpm: ((n: number) => void) | null;
} = { key: null, toggle: null, exit: null, pause: null, wpm: null };

export function resetReadingUi(): void {
  Object.assign(readingUi, idle());
  reading.key = reading.toggle = reading.exit = reading.pause = reading.wpm = null;
}

let loading = false;

/** Opens the reading mode (the engine is a lazy chunk). */
export async function enterReading(host: ReadingHost): Promise<void> {
  if (readingUi.active || loading) return;
  loading = true;
  try {
    const m = await import('./session.svelte.ts');
    await m.start(host);
  } catch {
    host.flash('…', 'warn');
  } finally {
    loading = false;
  }
}

/** `:ppm N`: sets the base speed (60 to 900), live when a session is open. */
export async function setReadingWpm(n: number): Promise<void> {
  if (reading.wpm) return reading.wpm(n);
  const m = await import('./session.svelte.ts');
  m.setWpmSetting(n);
}
