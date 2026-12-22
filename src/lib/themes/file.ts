// The lumi-theme/1 file: reader, the older terminal format, and writer
// (SPEC-THEMES §3, §7). Reference: spec/go/themes/{parse,write}.go. Files come
// from strangers: no YAML parser, and only a value that is #rrggbb becomes a
// colour. Pure, and lazy: it loads with the theme lists.
import { contrast, rgbToHex } from '../prose-palette.ts';
import { unpack, type Slot, type Theme } from '../themes.ts';
import { DEFAULT_PAIR } from './defaults.gen.ts';
import { findBuiltin } from './catalogue.ts';

export const MAX_BYTES = 8 * 1024;

/** An error (the file is not used) or a warning (it is). */
export interface Diag {
  code: string;
  line?: number;
  key?: string;
  value?: string;
  to?: string;
  ratio?: number;
  floor?: number;
}

export const FILE_SLOTS = ['background', 'overlay', 'selected', 'text', 'text-dim', 'muted', 'border', 'separator', 'primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info'] as const;
export type FileSlot = (typeof FILE_SLOTS)[number];
export const FILE_TONES = ['primary', 'secondary', 'accent', 'success', 'warning', 'danger', 'info'] as const;
export type FileTone = (typeof FILE_TONES)[number];
export type Slots = Partial<Record<FileSlot, string>>;

/** What the text says, before anything is derived. */
export interface ThemeFile {
  id: string;
  name: string;
  author?: string;
  appearance?: string;
  extends?: string;
  pair?: string;
  slots: Slots;
  logo: string[];
  strong: Partial<Record<FileTone, string>>;
  fill?: boolean;
  legacy?: boolean;
}
export interface Parsed {
  file?: ThemeFile;
  errors: Diag[];
  warnings: Diag[];
}

const APP_SLOT: Partial<Record<FileSlot, Slot>> = { overlay: 'overlayBg', selected: 'selectedBg', 'text-dim': 'textDim' };
export const appSlot = (k: FileSlot): Slot => APP_SLOT[k] ?? (k as Slot);
export const slotsOf = (t: Theme): Record<FileSlot, string> => Object.fromEntries(FILE_SLOTS.map((k) => [k, t[appSlot(k)]])) as Record<FileSlot, string>;

const isSlot = (k: string): k is FileSlot => (FILE_SLOTS as readonly string[]).includes(k);
const isTone = (k: string): k is FileTone => (FILE_TONES as readonly string[]).includes(k);

const KEY = /^([A-Za-z][A-Za-z0-9_-]*):(?:[ ]+([^\n]*))?$/;
export const HEX = /^#[0-9a-fA-F]{6}$/;
const BARE = /^(#[0-9a-fA-F]{6})(?:[\t\f\r ]+#[^\n]*)?$/;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LEGACY = /^(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|[0-9]{1,3})(?:["'][^\n]*|[\t\f\r ]+#[^\n]*)?$/;
const NEW = /(?:^|\n)lumi-theme *:/;
/** Control, line separator, invisible and bidirectional characters. */
const FORBIDDEN = /[\0-\x1f\x7f-\x9f\u2028\u2029\u200b\ufeff\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/;
export const FORBIDDEN_ALL = new RegExp(FORBIDDEN, 'g');
/** A character a person can see: any but those that draw nothing by themselves
 *  (§3.2, a fixed list: Unicode tables differ by version). */
const VISIBLE = /[^\t-\r \x85\xa0\xad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{1bca0}-\u{1bca3}\u{1d159}\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}]/u;
export const visible = (s: string): boolean => VISIBLE.test(s);

const SPACE = new Set('\t\n\v\f\r \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000');
/** Cuts the characters of `set` at both ends; no pattern, so no slow input. */
function strip(s: string, set: ReadonlySet<string>, left = true): string {
  let a = 0;
  let b = s.length;
  while (left && a < b && set.has(s[a])) a++;
  while (b > a && set.has(s[b - 1])) b--;
  return s.slice(a, b);
}
export const trim = (s: string): string => strip(s, SPACE);
const BLANK = new Set(' \t\r');
export const trimLine = (s: string): string => strip(s, BLANK, false);
const QUOTES = new Set('"\'');

/** True when the text is a lumi theme file, not one of another tool. */
export const isThemeFile = (text: string): boolean => NEW.test(text);

/** The id of a file that declares none (§3.2). */
export const slug = (stem: string): string => stem.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40).replace(/-$/, '');

const badText = (s: string, max: number): boolean => !s || [...s].length > max || FORBIDDEN.test(s);
const printable = (s: string): string => s.replace(FORBIDDEN_ALL, '\ufffd');
export function clip(s: string): string {
  const r = [...printable(s)];
  return r.length > 40 ? r.slice(0, 39).join('') + '…' : r.join('');
}

/** One value; null on anything outside the subset (§3.1). */
export function scalar(raw: string): string | null {
  let s = trim(raw);
  if (!s) return '';
  const bare = BARE.exec(s);
  if (bare) return bare[1];
  const q = s[0];
  if (q === '#') return ''; // a comment
  if (q === '"' || q === "'") {
    let out = '';
    for (let i = 1; i < s.length; i++) {
      const c = s[i];
      if (c === q && q === "'" && s[i + 1] === "'") {
        out += c;
        i++;
      } else if (c === q) {
        const rest = s.slice(i + 1);
        const tail = trim(rest);
        return !tail || (tail[0] === '#' && (rest[0] === ' ' || rest[0] === '\t')) ? out : null;
      } else if (c === '\\' && q === '"') {
        const next = s[++i];
        if (next !== '"' && next !== '\\') return null;
        out += next;
      } else out += c;
    }
    return null;
  }
  if ('&*!|>{}[]%@`,?-'.includes(q) && s !== '-') return null;
  const i = s.indexOf(' #');
  if (i >= 0) s = trim(s.slice(0, i));
  return s.includes(': ') ? null : s;
}

/** Reads a theme file. `stem` is the file name without its extension. */
export function parseTheme(raw: string, stem: string): Parsed {
  if (raw.length > MAX_BYTES || new TextEncoder().encode(raw).length > MAX_BYTES) return { errors: [{ code: 'too_large' }], warnings: [] };
  if (raw.includes('\0')) return { errors: [{ code: 'not_text' }], warnings: [] };
  const text = raw.replace(/^\ufeff/, '').replaceAll('\r\n', '\n');
  if (!isThemeFile(text)) return parseLegacy(text);

  const f: ThemeFile = { id: '', name: '', slots: {}, logo: [], strong: {} };
  const errors: Diag[] = [];
  const warnings: Diag[] = [];
  const fail = (code: string, line = 0, key = '', value = ''): void => void errors.push(diag({ code, line, key, value: clip(value) }));
  const skip = (code: string, line: number, key: string, value = ''): void => void warnings.push(diag({ code, line, key, value: clip(value) }));
  const colour = (line: number, key: string, v: string): string => {
    if (HEX.test(v)) return v.toLowerCase();
    fail('bad_color', line, key, v);
    return '';
  };
  const logo = (line: number, v: string | null): void => {
    if (v === null) return fail('syntax', line);
    const c = colour(line, 'logo', v);
    if (c) f.logo.push(c);
  };
  const seen = new Set<string>();
  let block = '';
  let blockIndent = 0;
  let version = '';

  text.split('\n').forEach((rawLine, i) => {
    const n = i + 1;
    const line = trimLine(rawLine);
    const body = line.replace(/^ +/, '');
    if (!body || body[0] === '#' || (n === 1 && line === '---')) return;
    if (body[0] === '\t') return fail('syntax', n);
    const indent = line.length - body.length;
    const item = body.startsWith('- ');
    if (!indent && !item) {
      block = '';
      blockIndent = 0;
    }
    if (item) {
      if (block === '?') return;
      if (block !== 'colors.logo') return fail('syntax', n);
      return logo(n, scalar(body.slice(2)));
    }
    if (block === '?') return;
    const m = KEY.exec(body);
    if (!m) return fail('syntax', n);
    const key = m[1];
    const rest = m[2] ?? '';
    if (block === 'colors.logo') block = 'colors';
    if (indent) {
      if (!block || (blockIndent && indent !== blockIndent)) return fail('syntax', n);
      blockIndent = indent;
    }
    const path = block ? `${block}.${key}` : key;
    if (seen.has(path)) return fail('duplicate_key', n, path);
    seen.add(path);
    if (path === 'colors.logo') {
      if (rest[0] === '[') {
        const list = trim(rest);
        if (!list.endsWith(']')) return fail('syntax', n);
        for (const it of list.slice(1, -1).split(',')) logo(n, scalar(it));
      } else if (!rest || rest[0] === '#') block = 'colors.logo';
      else fail('bad_color', n, 'logo', rest);
      return;
    }
    const v = scalar(rest);
    if (v === null) return fail('syntax', n);
    switch (path) {
      case 'lumi-theme':
        version = v;
        if (v !== '1') fail('version', n, key, v);
        return;
      case 'id':
        f.id = v;
        if (!ID.test(v)) fail('bad_id', n, key, v);
        return;
      case 'name':
        f.name = v;
        if (badText(v, 40) || !visible(v)) fail('bad_name', n, key, v);
        return;
      case 'author':
        if (badText(v, 80) || !visible(v)) skip('bad_value', n, key);
        else f.author = v;
        return;
      case 'appearance':
        f.appearance = v;
        if (v !== 'dark' && v !== 'light') fail('bad_value', n, key, v);
        return;
      case 'extends':
        f.extends = v;
        if (!findBuiltin(v)) fail('extends_unknown', n, key, v);
        return;
      case 'pair':
        if (ID.test(v)) f.pair = v;
        else skip('bad_value', n, key, v);
        return;
      case 'colors':
      case 'tones':
      case 'options':
        if (v) fail('syntax', n);
        block = key;
        return;
      case 'options.fill-background':
        if (v !== 'true' && v !== 'false') skip('bad_value', n, key, v);
        f.fill = v === 'true';
        return;
    }
    const tone = key.endsWith('-strong') ? key.slice(0, -7) : '';
    if (block === 'colors' && isSlot(key)) {
      const c = colour(n, key, v);
      if (c) f.slots[key] = c;
    } else if (block === 'tones' && isTone(tone)) {
      const c = colour(n, key, v);
      if (c) f.strong[tone] = c;
    } else {
      skip('unknown_key', n, path);
      if (!block && !v) block = '?';
    }
  });

  // A newer major is one message, not a list of the keys this version lacks.
  const newer = errors.find((e) => e.code === 'version');
  if (newer) return { errors: [newer], warnings: [] };
  if (version === '1') {
    if (!seen.has('name')) fail('missing_key', 0, 'name');
    if (!f.extends) for (const k of ['background', 'text', 'primary']) if (!seen.has(`colors.${k}`)) fail('missing_key', 0, `colors.${k}`);
    if (f.logo.length > 6) fail('bad_value', 0, 'logo', String(f.logo.length));
    if (!seen.has('id') && !(f.id = slug(stem))) fail('bad_id', 0, 'id', stem);
  }
  return errors.length ? { errors, warnings } : { file: f, errors, warnings };
}

/** Without the fields that say nothing. */
function diag(d: Diag): Diag {
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v)) as unknown as Diag;
}

const LEGACY_KEYS = new Map<string, FileSlot>([
  ...(['primary', 'secondary', 'accent', 'muted', 'background', 'text', 'border', 'separator', 'error', 'success', 'warning', 'info'] as const).map((k): [string, FileSlot] => [k, k]),
  ['selected_bg', 'selected'],
  ['overlay_bg', 'overlay'],
  ['text_dim', 'text-dim'],
]);
const ANSI16 = '000000 cd0000 00cd00 cdcd00 0000ee cd00cd 00cdcd e5e5e5 7f7f7f ff0000 00ff00 ffff00 5c5cff ff00ff 00ffff ffffff'.split(' ');
function xterm(n: number): string {
  if (n < 16) return '#' + ANSI16[n];
  if (n >= 232) {
    const g = 8 + 10 * (n - 232);
    return rgbToHex([g, g, g]);
  }
  const at = (i: number): number => [0, 95, 135, 175, 215, 255][i % 6];
  n -= 16;
  return rgbToHex([at(Math.floor(n / 36)), at(Math.floor(n / 6)), at(n)]);
}
/** What the terminal draws: #rrggbb, #rgb, or an ANSI number. */
function legacyColour(raw: string): string {
  const v = LEGACY.exec(raw)?.[1].toLowerCase();
  if (!v) return '';
  if (v[0] !== '#') return Number(v) < 256 ? xterm(Number(v)) : '';
  return v.length === 4 ? '#' + [...v.slice(1)].map((c) => c + c).join('') : v;
}

/** Terminal files from before the format: flat keys, indentation ignored (§7). */
function parseLegacy(text: string): Parsed {
  const f: ThemeFile = { id: '', name: '', slots: {}, logo: [], strong: {}, legacy: true };
  const warnings: Diag[] = [{ code: 'legacy_format' }];
  let dark = '';
  let inLogo = false;
  let nameLine = 0;
  const colour = (line: number, key: string, v: string): string => {
    const c = legacyColour(v);
    if (!c && v) warnings.push({ code: 'bad_color', line, key, value: clip(v) });
    return c;
  };
  const value = (s: string): string => strip(trim(s), QUOTES);
  text.split('\n').forEach((raw, i) => {
    const t = trim(raw);
    if (!t || t[0] === '#') {
      inLogo = inLogo && !!t;
      return;
    }
    if (inLogo && t.startsWith('- ')) {
      const c = colour(i + 1, 'logo_colors', value(t.slice(2)));
      if (c) f.logo.push(c);
      return;
    }
    inLogo = false;
    const at = t.indexOf(':');
    if (at < 0) return;
    const k = trim(t.slice(0, at));
    const v = value(t.slice(at + 1));
    const slot = LEGACY_KEYS.get(k);
    if (k === 'name') {
      f.name = f.id = v;
      nameLine = i + 1;
    } else if (k === 'is_dark') dark = v;
    else if (k === 'fill_background') f.fill = v === 'true';
    else if (k === 'logo_colors') {
      inLogo = true;
      f.logo = [];
    } else if (slot) {
      const c = colour(i + 1, k, v);
      if (c) f.slots[slot] = c;
    }
  });
  if (!f.name) return { errors: [{ code: 'missing_key', key: 'name' }], warnings: [] };
  // The id is this text and settings store it, so it may be long but never
  // hold control or bidirectional characters, and people must see something in
  // what is left of it on screen, before the "…".
  const chars = [...f.id];
  if (badText(f.id, MAX_BYTES) || !visible(chars.length > 40 ? chars.slice(0, 39).join('') : f.id)) return { errors: [{ code: 'bad_name', line: nameLine, key: 'name', value: clip(f.id) }], warnings: [] };
  f.name = clip(f.name);
  f.logo = f.logo.slice(0, 6);
  if (dark) f.appearance = dark === 'true' ? 'dark' : 'light';
  // Absent base colours come from the older default of the same appearance.
  const bg = f.slots.background;
  const light = f.appearance ? f.appearance === 'light' : !bg || contrast(bg, '#000000') > (0.18 + 0.05) / 0.05;
  const base = baseOf(light ? 'tokyo-day' : 'tokyo-night');
  for (const k of ['background', 'text', 'primary'] as const) f.slots[k] ||= base[appSlot(k)];
  return { file: f, errors: [], warnings };
}

/** A built-in's colours, by an id that is known to exist. */
export function baseOf(id: string): Theme {
  const t = findBuiltin(id) ?? DEFAULT_PAIR.dark;
  return unpack(t.id, t.colors);
}

/** The canonical text of a theme file (§3.4): reading it gives `f` back. */
export function writeTheme(f: ThemeFile): string {
  const quoted = (s: string): string => `"${s.replace(/[\\"]/g, '\\$&')}"`;
  const out = ['lumi-theme: 1', `id: ${f.id}`, `name: ${quoted(f.name)}`];
  if (f.author) out.push(`author: ${quoted(f.author)}`);
  for (const k of ['appearance', 'extends', 'pair'] as const) if (f[k]) out.push(`${k}: ${f[k]}`);
  const slots = FILE_SLOTS.filter((k) => f.slots[k]);
  if (slots.length || f.logo.length) out.push('colors:', ...slots.map((k) => `  ${k}: "${f.slots[k]}"`));
  if (f.logo.length) out.push(`  logo: [${f.logo.map((c) => `"${c}"`).join(', ')}]`);
  const tones = FILE_TONES.filter((t) => f.strong[t]);
  if (tones.length) out.push('tones:', ...tones.map((t) => `  ${t}-strong: "${f.strong[t]}"`));
  if (f.fill) out.push('options:', '  fill-background: true');
  return out.join('\n') + '\n';
}
