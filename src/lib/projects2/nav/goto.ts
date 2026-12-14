// The `g`-digits machine (SPEC-NAVEGACAO-PROJETOS §6.3, D4): `g42⏎` jumps
// to cycle 42 from any project view. After `g` the first digit is 1–9,
// later digits extend the number (capped at 9999); digits after `g` never
// pick a view; `Esc` drops it, any other key drops it and runs alone. Port
// of lumi-spec `go/projnav` GotoKeys, held to spec/vectors/projnav/jump.json
// `keys`. Pure; the projects2 keymap feeds it its buffer.

import { MAX_COUNT } from '../../shell-keymap.ts';

export type GotoResult =
  | { result: 'other' }
  | { result: 'pending'; text: string }
  | { result: 'goto'; n: number; rest?: string[] }
  | { result: 'cancel' | 'drop'; rest?: string[] };

const tail = (keys: readonly string[], from: number): { rest?: string[] } => (from < keys.length ? { rest: keys.slice(from) } : {});

export function gotoKeys(keys: readonly string[]): GotoResult {
  if (keys[0] !== 'g') return { result: 'other' };
  if (keys.length === 1) return { result: 'pending', text: 'g' };
  if (!/^[1-9]$/.test(keys[1])) return { result: 'other' };
  let n = 0;
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (/^[0-9]$/.test(k)) n = Math.min(MAX_COUNT, n * 10 + Number(k));
    else if (k === '<CR>') return { result: 'goto', n, ...tail(keys, i + 1) };
    else if (k === '<Esc>') return { result: 'cancel', ...tail(keys, i + 1) };
    else return { result: 'drop', ...tail(keys, i) };
  }
  return { result: 'pending', text: 'g' + n };
}
