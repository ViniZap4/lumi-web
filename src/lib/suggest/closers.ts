// Closers (SPEC-PARTE2 §13, suggestions v2): offer the marker that
// closes the innermost inline opener left open on the caret line —
// `**bold` → "Fechar **", `[texto` → `]()` with the caret inside the
// parentheses. One left-to-right scan of the text before the caret;
// pure. The algorithm is pinned in spec/vectors/suggest/README.md.

import te from '../i18n/catalog/editor.ts';

export interface Closer {
  /** Text inserted at the caret. */
  insert: string;
  /** Caret after accepting, as an offset into `insert`. */
  caret: number;
  /** Name of the opener (in the active language). */
  detail: string;
  /** Line offset where the opener starts (Esc suppression anchor). */
  at: number;
}

type Kind = 'emph' | 'code' | 'math' | 'label' | 'dest' | 'foot' | 'wiki';

interface Opener {
  kind: Kind;
  /** The marker (emphasis token, backtick run). */
  marker: string;
  /** Offset of the opener's first character. */
  at: number;
  /** Offset just after the opener's marker. */
  end: number;
}

const FENCE_OPEN = /^\s{0,3}(?:`{3,}|~{3,})/;
const URL_START = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const TASK_SPOT = /^\s*(?:>\s?)*\s*(?:[-*+]|\d{1,9}[.)])\s+$/;
const ALNUM = /[\p{L}\p{N}]/u;
const WS = /\s/;

const isWS = (c: string | undefined) => c !== undefined && WS.test(c);
const isAlnum = (c: string | undefined) => c !== undefined && ALNUM.test(c);
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';

function popTo(stack: Opener[], pred: (o: Opener) => boolean): Opener | null {
  for (let k = stack.length - 1; k >= 0; k--) {
    if (pred(stack[k])) {
      const o = stack[k];
      stack.length = k;
      return o;
    }
  }
  return null;
}

/** Offset of the `$` closing an inline math span opened at `i`, or -1. */
function mathClose(s: string, i: number): number {
  for (let j = i + 2; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') {
      j++;
      continue;
    }
    if (c === '$' && !isWS(s[j - 1]) && !isDigit(s[j + 1])) return j;
  }
  return -1;
}

/** Scan `before` and return the stack of unclosed openers. */
export function openers(before: string): Opener[] {
  const stack: Opener[] = [];
  const n = before.length;
  let i = 0;
  while (i < n) {
    const c = before[i];
    const top = stack[stack.length - 1];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (top?.kind === 'dest') {
      if (c === ')') stack.pop();
      i++;
      continue;
    }
    if (c === '`') {
      let r = 1;
      while (before[i + r] === '`') r++;
      let j = i + r;
      let closed = -1;
      while (j < n) {
        if (before[j] !== '`') {
          j++;
          continue;
        }
        let rr = 1;
        while (before[j + rr] === '`') rr++;
        if (rr === r) {
          closed = j + rr;
          break;
        }
        j += rr;
      }
      if (closed >= 0) {
        i = closed;
        continue;
      }
      stack.push({ kind: 'code', marker: '`'.repeat(r), at: i, end: i + r });
      return stack;
    }
    if (c === '$') {
      if (before[i + 1] === '$') {
        while (before[i] === '$') i++;
        continue;
      }
      const next = before[i + 1];
      if (next === undefined || isWS(next) || isDigit(next)) {
        i++;
        continue;
      }
      const j = mathClose(before, i);
      if (j >= 0) {
        i = j + 1;
        continue;
      }
      stack.push({ kind: 'math', marker: '$', at: i, end: i + 1 });
      return stack;
    }
    if (c === '<') {
      const j = before.indexOf('>', i + 1);
      i = j >= 0 ? j + 1 : i + 1;
      continue;
    }
    if (/[A-Za-z]/.test(c) && !isAlnum(before[i - 1])) {
      const m = URL_START.exec(before.slice(i, i + 40));
      if (m) {
        i += m[0].length;
        while (i < n && !isWS(before[i])) i++;
        continue;
      }
    }
    if (c === '[') {
      if (before[i + 1] === '[') {
        stack.push({ kind: 'wiki', marker: '[[', at: i, end: i + 2 });
        i += 2;
        continue;
      }
      if (before[i + 1] === '^') {
        stack.push({ kind: 'foot', marker: '[^', at: i, end: i + 2 });
        i += 2;
        continue;
      }
      if (n - (i + 1) <= 1 && TASK_SPOT.test(before.slice(0, i))) {
        i++;
        continue;
      }
      const at = before[i - 1] === '!' ? i - 1 : i;
      stack.push({ kind: 'label', marker: '[', at, end: i + 1 });
      i++;
      continue;
    }
    if (c === ']') {
      if (before[i + 1] === ']' && stack.some((o) => o.kind === 'wiki')) {
        popTo(stack, (o) => o.kind === 'wiki');
        i += 2;
        continue;
      }
      const o = popTo(stack, (x) => x.kind === 'label' || x.kind === 'foot');
      if (o?.kind === 'label' && before[i + 1] === '(') {
        stack.push({ kind: 'dest', marker: '](', at: i, end: i + 2 });
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (c === '*' || c === '_' || c === '=' || c === '~') {
      let r = 1;
      while (before[i + r] === c) r++;
      let tokens: string[] | null = null;
      if (c === '=' || c === '~') tokens = r === 2 ? [c + c] : null;
      else if (r === 1) tokens = [c];
      else if (r === 2) tokens = [c + c];
      else if (r === 3) tokens = [c, c + c];
      if (!tokens) {
        i += r;
        continue;
      }
      const prev = before[i - 1];
      const next = before[i + r];
      let canClose = prev !== undefined && !isWS(prev);
      let canOpen = next !== undefined && !isWS(next);
      if (c === '_') {
        canClose &&= !isAlnum(next);
        canOpen &&= !isAlnum(prev);
      }
      let closed = false;
      if (canClose) {
        // r = 3 closes `*` first, then `**` (tokens are in that order).
        for (const t of tokens) {
          if (stack.some((o) => o.kind === 'emph' && o.marker === t)) {
            popTo(stack, (o) => o.kind === 'emph' && o.marker === t);
            closed = true;
          }
        }
      }
      if (!closed && canOpen) {
        // r = 3 opens `**`, then `*` (innermost).
        let off = 0;
        for (const t of [...tokens].reverse()) {
          stack.push({ kind: 'emph', marker: t, at: i + off, end: i + off + t.length });
          off += t.length;
        }
      }
      i += r;
      continue;
    }
    i++;
  }
  return stack;
}

const EMPH_NAME: Record<string, () => string> = {
  '**': () => te.closer.bold, __: () => te.closer.bold, '*': () => te.closer.italic, _: () => te.closer.italic, '==': () => te.closer.mark, '~~': () => te.closer.strike,
};

/** The closer for the caret, or null. */
export function closerAt(before: string, after: string): Closer | null {
  if (FENCE_OPEN.test(before)) return null;
  const stack = openers(before);
  const top = stack[stack.length - 1];
  if (!top || top.kind === 'wiki') return null;
  if (!/\S/.test(before.slice(top.end))) return null;
  let insert: string;
  let detail: string;
  switch (top.kind) {
    case 'emph':
      insert = top.marker;
      detail = EMPH_NAME[top.marker]();
      break;
    case 'code':
      insert = top.marker;
      detail = te.closer.code;
      break;
    case 'math':
      insert = '$';
      detail = te.closer.math;
      break;
    case 'label':
      insert = ']()';
      detail = te.closer.link;
      break;
    case 'dest':
      insert = ')';
      detail = te.closer.link;
      break;
    case 'foot':
      insert = ']';
      detail = te.closer.footnote;
      break;
    default:
      return null;
  }
  const caret = top.kind === 'label' ? 2 : insert.length;
  if (after.startsWith(insert[0])) return null;
  // Typing the closer by hand (`**bold*`): let it finish.
  for (let k = 1; k < insert.length; k++) if (before.endsWith(insert.slice(0, k))) return null;
  return { insert, caret, detail, at: top.at };
}
