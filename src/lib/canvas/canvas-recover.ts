// Invalid canvas JSON: where it breaks, and the repairs the view offers
// (pure, DOM-free; native clients can port it).
//
// `locateJsonError` is a strict RFC 8259 scanner that reports the first
// error as an offset + 1-based line/column with a localized message
// (engines word JSON.parse errors differently, and Safari gives no
// position at all). `splitJsonDocuments` recognises the one corruption
// a text CRDT produces on its own: two documents written concurrently
// at the same index, e.g. `{…}{…}` (canvas-merge.test.ts).

import { fmt } from '../i18n/core.svelte.ts';
import tv from '../i18n/catalog/canvas.ts';

export interface JsonErrorAt {
  offset: number;
  /** 1-based. */
  line: number;
  /** 1-based, in UTF-16 units. */
  column: number;
  /** In the active language (i18n catalog `canvas.json`). */
  message: string;
}

class ScanError {
  constructor(
    readonly offset: number,
    readonly message: string,
  ) {}
}

function isWs(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
}

function skipWs(s: string, i: number): number {
  while (i < s.length && isWs(s.charCodeAt(i))) i++;
  return i;
}

function describeAt(s: string, i: number): string {
  if (i >= s.length) return tv.json.endsEarly;
  const ch = s[i];
  const shown = ch === '\n' ? tv.json.lineBreak : ch === '\t' ? tv.json.tab : `“${ch}”`;
  return fmt(tv.json.unexpected, { char: shown });
}

function scanString(s: string, i: number): number {
  // s[i] === '"'
  i++;
  while (i < s.length) {
    const c = s.charCodeAt(i);
    if (c === 0x22) return i + 1;
    if (c === 0x5c) {
      const e = s[i + 1];
      if (e === 'u') {
        if (!/^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) throw new ScanError(i, tv.json.badUnicodeEscape);
        i += 6;
      } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
      else throw new ScanError(i, tv.json.badEscape);
      continue;
    }
    if (c < 0x20) throw new ScanError(i, c === 0x0a ? tv.json.unclosedString : tv.json.controlChar);
    i++;
  }
  throw new ScanError(s.length, tv.json.unclosedString);
}

function scanNumber(s: string, i: number): number {
  const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(s.slice(i, i + 400));
  if (!m) throw new ScanError(i, tv.json.badNumber);
  return i + m[0].length;
}

function scanValue(s: string, i: number, depth: number): number {
  if (depth > 512) throw new ScanError(i, tv.json.tooDeep);
  i = skipWs(s, i);
  const c = s[i];
  if (c === '{') {
    i = skipWs(s, i + 1);
    if (s[i] === '}') return i + 1;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] !== '"') throw new ScanError(i, s[i] === '}' ? tv.json.trailingCommaObject : fmt(tv.json.expectedKey, { found: describeAt(s, i) }));
      i = skipWs(s, scanString(s, i));
      if (s[i] !== ':') throw new ScanError(i, fmt(tv.json.expectedColon, { found: describeAt(s, i) }));
      i = skipWs(s, scanValue(s, i + 1, depth + 1));
      if (s[i] === ',') {
        i++;
        continue;
      }
      if (s[i] === '}') return i + 1;
      throw new ScanError(i, fmt(tv.json.expectedCommaObject, { found: describeAt(s, i) }));
    }
  }
  if (c === '[') {
    i = skipWs(s, i + 1);
    if (s[i] === ']') return i + 1;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] === ']') throw new ScanError(i, tv.json.trailingCommaArray);
      i = skipWs(s, scanValue(s, i, depth + 1));
      if (s[i] === ',') {
        i++;
        continue;
      }
      if (s[i] === ']') return i + 1;
      throw new ScanError(i, fmt(tv.json.expectedCommaArray, { found: describeAt(s, i) }));
    }
  }
  if (c === '"') return scanString(s, i);
  if (c === '-' || (c >= '0' && c <= '9')) return scanNumber(s, i);
  for (const lit of ['true', 'false', 'null']) if (s.startsWith(lit, i)) return i + lit.length;
  throw new ScanError(i, describeAt(s, i));
}

/** 1-based line/column of a UTF-16 offset. */
export function lineColumn(s: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  const end = Math.min(offset, s.length);
  for (let i = 0; i < end; i++) {
    if (s.charCodeAt(i) === 0x0a) {
      line++;
      start = i + 1;
    }
  }
  return { line, column: end - start + 1 };
}

function errorAt(s: string, offset: number, message: string): JsonErrorAt {
  return { offset, ...lineColumn(s, offset), message };
}

/** First JSON syntax error in `s` (one top-level value expected), or
 *  null when `s` is valid JSON. Empty/whitespace-only is an error. */
export function locateJsonError(s: string): JsonErrorAt | null {
  try {
    const end = skipWs(s, scanValue(s, 0, 0));
    if (end < s.length) return errorAt(s, end, tv.json.trailingContent);
    return null;
  } catch (e) {
    if (e instanceof ScanError) return errorAt(s, e.offset, e.message);
    throw e;
  }
}

export interface JsonDocument {
  /** The document's own text (no surrounding whitespace). */
  text: string;
  from: number;
  to: number;
}

/**
 * Exactly two valid top-level JSON objects one after the other (only
 * whitespace around and between them), else null.
 */
export function splitJsonDocuments(s: string): [JsonDocument, JsonDocument] | null {
  try {
    const out: JsonDocument[] = [];
    let i = skipWs(s, 0);
    while (i < s.length) {
      if (out.length === 2 || s[i] !== '{') return null;
      const end = scanValue(s, i, 0);
      out.push({ text: s.slice(i, end), from: i, to: end });
      i = skipWs(s, end);
    }
    return out.length === 2 ? [out[0], out[1]] : null;
  } catch {
    return null;
  }
}

/**
 * Which of two concatenated documents to keep as "the most recent":
 * the one that is not the last valid text this client saw (that one is
 * old state); when that does not decide it, the later one in the file.
 */
export function newerDocument(docs: readonly [JsonDocument, JsonDocument], lastValid: string | null): JsonDocument {
  const last = lastValid?.trim() ?? null;
  const [a, b] = docs;
  if (last != null && b.text === last && a.text !== last) return a;
  return b;
}

/** The full text that keeps only `doc`, preserving the trailing newline
 *  convention of the file. */
export function keepDocumentText(current: string, doc: JsonDocument): string {
  return doc.text + (/\n$/.test(current) ? '\n' : '');
}

/**
 * The one corruption tolerated on read: two array elements that are
 * objects with NO comma between them (`}` whitespace `{` inside an
 * array). Two replicas adding the first card to an empty multi-line
 * canvas at the same time merge exactly like that. Returns the text
 * with those commas added (a read-side view only; never written back
 * concurrently: the next local commit re-serialises valid JSON), or
 * null when there is nothing to heal. Nothing broader is accepted.
 */
export function healMissingCommas(s: string): string | null {
  const stack: number[] = [];
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) {
      // Skip a string (escapes included).
      for (i++; i < s.length; i++) {
        const d = s.charCodeAt(i);
        if (d === 0x5c) i++;
        else if (d === 0x22) break;
      }
      continue;
    }
    if (c === 0x7b || c === 0x5b) stack.push(c);
    else if (c === 0x7d || c === 0x5d) {
      stack.pop();
      if (c === 0x7d && stack[stack.length - 1] === 0x5b) {
        const j = skipWs(s, i + 1);
        if (s[j] === '{') at.push(i + 1);
      }
    }
  }
  if (!at.length) return null;
  let out = '';
  let prev = 0;
  for (const p of at) {
    out += s.slice(prev, p) + ',';
    prev = p;
  }
  return out + s.slice(prev);
}
