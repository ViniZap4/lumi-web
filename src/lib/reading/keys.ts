// Keys of the `reading` context (SPEC-KEYMAP §4.8, SPEC-LEITURA §6): a pure
// state machine, no DOM. The session feeds it every keydown while a reading
// mode is open and runs the command it returns. Held to the `reading` cases
// of spec/vectors/keymap (keys.vectors.test.ts).
//
// Exception E13: the leader is suspended here. `Space` pauses and resumes
// (a second `Space` pauses again), digits are mode keys (no counts) and `-`
// is wpm down, not `explorer.open`.

import { CHORD_TIMEOUT_MS, type KeyLike } from '../shell-keymap.ts';

export type ReadingCommand =
  | { command: 'reading.toggle' }
  | { command: 'reading.exit' }
  | { command: 'reading.sentence'; args: { n: 1 | -1 } }
  | { command: 'reading.section'; args: { n: 1 | -1 } }
  | { command: 'reading.paragraph'; args: { n: 1 | -1 } }
  | { command: 'reading.wpm'; args: { d: 25 | -25 } }
  | { command: 'reading.mode'; args: { mode: 'focus' | 'rsvp' | 'follow' | 'paced' } }
  | { command: 'reading.tts.toggle' }
  | { command: 'reading.bionic.toggle' }
  | { command: 'reading.ramp.toggle' }
  | { command: 'reading.seek'; args: { to: 'start' | 'end' } }
  | { command: 'reading.open' }
  | { command: 'reading.ai.summary' }
  | { command: 'help.open' }
  | { command: 'hints.start' };

export type ReadingKey = ReadingCommand | { command: 'pending' };

const MODES = { '1': 'focus', '2': 'rsvp', '3': 'follow', '4': 'paced' } as const;
const NAMED: Record<string, ReadingCommand | undefined> = {
  ' ': { command: 'reading.toggle' },
  Escape: { command: 'reading.exit' },
  ArrowDown: { command: 'reading.sentence', args: { n: 1 } },
  ArrowRight: { command: 'reading.sentence', args: { n: 1 } },
  ArrowUp: { command: 'reading.sentence', args: { n: -1 } },
  ArrowLeft: { command: 'reading.sentence', args: { n: -1 } },
  Enter: { command: 'reading.open' },
};
const SINGLE: Record<string, ReadingCommand | undefined> = {
  q: { command: 'reading.exit' },
  j: { command: 'reading.sentence', args: { n: 1 } },
  l: { command: 'reading.sentence', args: { n: 1 } },
  k: { command: 'reading.sentence', args: { n: -1 } },
  h: { command: 'reading.sentence', args: { n: -1 } },
  '}': { command: 'reading.paragraph', args: { n: 1 } },
  '{': { command: 'reading.paragraph', args: { n: -1 } },
  '+': { command: 'reading.wpm', args: { d: 25 } },
  '=': { command: 'reading.wpm', args: { d: 25 } },
  '-': { command: 'reading.wpm', args: { d: -25 } },
  s: { command: 'reading.tts.toggle' },
  b: { command: 'reading.bionic.toggle' },
  r: { command: 'reading.ramp.toggle' },
  G: { command: 'reading.seek', args: { to: 'end' } },
  '?': { command: 'help.open' },
  f: { command: 'hints.start' },
  F: { command: 'hints.start' },
};

export class ReadingKeymap {
  private prefix: string | null = null;
  private prefixAt = 0;
  constructor(private now: () => number = Date.now) {}

  /** The unfinished chord (`]`, `[`, `g`, `a`) for the legend, or null. */
  get pending(): string | null {
    if (this.prefix && this.now() - this.prefixAt >= CHORD_TIMEOUT_MS) this.prefix = null;
    return this.prefix;
  }

  reset(): void {
    this.prefix = null;
  }

  /** null = not bound here (the key falls through to the reader). */
  feed(e: KeyLike): ReadingKey | null {
    const k = e.key;
    if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta') return null;
    if (e.ctrlKey || e.metaKey || e.altKey) {
      this.prefix = null;
      return null;
    }
    const armed = this.prefix !== null && this.now() - this.prefixAt < CHORD_TIMEOUT_MS;
    const p = armed ? this.prefix : null;
    this.prefix = null;
    if (k === 'Escape') return NAMED.Escape!;
    if (p) {
      if (p === ']' && k === ']') return { command: 'reading.section', args: { n: 1 } };
      if (p === '[' && k === '[') return { command: 'reading.section', args: { n: -1 } };
      if (p === 'g' && k === 'g') return { command: 'reading.seek', args: { to: 'start' } };
      if (p === 'a' && k === 's') return { command: 'reading.ai.summary' };
      // an unfinished chord ends here; the key is read on its own
    }
    if (k === ']' || k === '[' || k === 'g' || k === 'a') {
      this.prefix = k;
      this.prefixAt = this.now();
      return { command: 'pending' };
    }
    if (Object.hasOwn(MODES, k)) return { command: 'reading.mode', args: { mode: MODES[k as keyof typeof MODES] } };
    return (Object.hasOwn(NAMED, k) ? NAMED[k] : Object.hasOwn(SINGLE, k) ? SINGLE[k] : undefined) ?? null;
  }
}
