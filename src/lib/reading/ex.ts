// `:ler [focus|rsvp|follow|paced]`, `:read …` and `:ppm N` (SPEC-KEYMAP §4.8).
// Lazy: the shell only tests the first word.

import { setReadingWpm } from './entry.svelte.ts';

export function runReadingEx(line: string, start: () => void): void {
  const pp = /^\s*ppm\s+(\d{2,3})\s*$/.exec(line);
  if (pp) return void setReadingWpm(Number(pp[1]));
  // the mode argument is accepted; Paced is the only mode of this wave
  if (/^\s*(?:ler|read)(?:\s+(?:focus|rsvp|follow|paced))?\s*$/.test(line)) start();
}
