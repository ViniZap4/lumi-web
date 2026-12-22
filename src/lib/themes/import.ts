// Themes of other tools as lumi-theme/1 files (SPEC-THEMES §9): iTerm,
// Alacritty, base16 and base24, VS Code. Reference: spec/go/themes/import.go.
// The source is hostile: nothing it names is opened, no XML, YAML or TOML
// library reads it, nesting is bounded and every scan is linear. Lazy: it
// loads when a file that is not lumi's is added.
import { contrast, mix, rgbToHex } from '../prose-palette.ts';
import { fromLinear, toLCH, toLinear } from './color.ts';
import { FORBIDDEN_ALL, clip, isThemeFile, scalar, slug, trim, trimLine, visible, writeTheme, type Diag, type FileSlot, type ThemeFile } from './file.ts';

export const MAX_IMPORT_BYTES = 1024 * 1024;
const MAX_DEPTH = 32;

export type ImportFormat = 'itermcolors' | 'alacritty' | 'base16' | 'base24' | 'vscode';
export interface Imported {
  /** The lumi-theme/1 file to save. */
  text: string;
  /** Slot → where its colour came from. */
  from: Partial<Record<FileSlot, string>>;
}
export interface ImportResult {
  format?: ImportFormat;
  themes: Imported[];
  error?: Diag;
}

class Refused extends Error {
  readonly diag: Diag;
  constructor(code: string, value?: string) {
    super(code);
    this.diag = value === undefined ? { code } : { code, value: clip(value) };
  }
}
const damaged = (): Refused => new Refused('import_invalid');
const noColours = (): Refused => new Refused('import_unsupported');

interface Draft {
  file: ThemeFile;
  from: Partial<Record<FileSlot, string>>;
}
const draft = (name = ''): Draft => ({ file: { id: '', name, slots: {}, logo: [], strong: {} }, from: {} });
function put(d: Draft, slot: FileSlot, colour: string, from: string): void {
  d.file.slots[slot] = colour;
  d.from[slot] = from;
}

// Anchored at a line, and only blanks of that line before the key.
const BASE_KEY = /(?:^|\n)[\t\r\f ]*["']?base0[0-9A-Fa-f]["']?[\t\r\f\n ]*:/;
const TOML_COLOURS = /(?:^|\n)[\t\r\f ]*(?:\[[\t\r\f\n ]*colors[\t\r\f\n .\]]|colors[\t\r\f\n ]*[.=])/;
const YAML_COLOURS = /(?:^|\n)colors[\t\r\f\n ]*:/;

/** The format of a theme file by its content (§9.1), '' when unknown. The
 *  `lumi-theme:` line is looked for first: lumi's own files also have a
 *  `colors:` block, which is all that tells the older Alacritty files. */
export function detect(raw: string): 'lumi-theme' | Exclude<ImportFormat, 'base24'> | '' {
  const text = raw.replace(/^\ufeff/, '');
  const first = trim(text)[0];
  if (isThemeFile(text)) return 'lumi-theme';
  if (first === '<') return 'itermcolors';
  if (first === '{' || first === '/') return 'vscode';
  if (BASE_KEY.test(text)) return 'base16';
  return TOML_COLOURS.test(text) || YAML_COLOURS.test(text) ? 'alacritty' : '';
}

/** Recognises the format by content and maps it to slots; or one error. */
export function importTheme(raw: string, filename: string): ImportResult {
  if (raw.length > MAX_IMPORT_BYTES || new TextEncoder().encode(raw).length > MAX_IMPORT_BYTES) return { themes: [], error: { code: 'import_too_large' } };
  const text = raw.replace(/^\ufeff/, '');
  if (text.includes('\0')) return { themes: [], error: { code: 'import_unsupported' } };
  const base = filename.replaceAll('\\', '/').split('/').pop()!;
  const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
  const head = trim(text);
  const known = detect(text);
  if (!known || known === 'lumi-theme') return { themes: [], error: { code: 'import_unsupported' } };
  let format: ImportFormat = known;
  const read = (): Draft[] => {
    if (known === 'itermcolors') return iterm(head);
    if (known === 'vscode') return vscode(head);
    if (known === 'base16') return base16(text);
    return alacritty(TOML_COLOURS.test(text) ? readTOML(text) : readNested(text));
  };

  let found: Draft[];
  try {
    found = read();
  } catch (e) {
    // JSON.parse throws its own; whatever it is, one message and no detail.
    return { format, themes: [], error: e instanceof Refused ? e.diag : { code: 'import_invalid' } };
  }
  if (format === 'base16' && found[0].from.overlay) format = 'base24';
  for (const { file } of found) {
    const suffix = found.length === 2 ? (file.appearance === 'dark' ? ' Dark' : ' Light') : '';
    const room = 40 - suffix.length;
    file.name = (cleanName(file.name, room) || cleanName(stem, room) || 'Theme') + suffix;
    file.id = slug(file.name) || 'theme';
    file.author = file.author && cleanName(file.author, 80);
  }
  if (found.length === 2) [found[0].file.pair, found[1].file.pair] = [found[1].file.id, found[0].file.id];
  return { format, themes: found.map((d) => ({ text: writeTheme(d.file), from: d.from })) };
}

/** Without what a name may not hold, and cut; '' when nothing a person can
 *  see is left, which counts as no name. */
function cleanName(s: string, limit: number): string {
  const clean = trim(s.replace(/\p{Surrogate}/gu, '\ufffd').replace(FORBIDDEN_ALL, ''));
  const cut = trim([...clean.slice(0, limit * 2)].slice(0, limit).join(''));
  return visible(cut) ? cut : '';
}

// ---- mapping (§9.2, §9.3) ----

interface Terminal {
  background: string;
  foreground: string;
  selection: string;
  ansi: string[];
}
const coloured = (c: string): boolean => toLCH(c)[1] >= 0.05;
function hueGap(a: string, b: string): number {
  const d = Math.abs(toLCH(a)[2] - toLCH(b)[2]);
  return Math.min(d, 360 - d);
}

function fromTerminal(t: Terminal): Draft {
  if (!t.background || !t.foreground) throw noColours();
  const bg = t.background;
  const d = draft();
  put(d, 'background', bg, 'background');
  put(d, 'text', t.foreground, 'foreground');
  const ansi = (slot: FileSlot, n: number): void => put(d, slot, t.ansi[n], `ansi ${n}`);
  (['error', 'success', 'warning', 'primary', 'secondary', 'accent'] as const).forEach((slot, i) => {
    const n = i + 1;
    const [x, y] = [t.ansi[n], t.ansi[n + 8]];
    // The bright one only when it reads and keeps the hue: some palettes keep greys there.
    if (y && (!x || (contrast(x, bg) < 3 && contrast(y, bg) >= 3 && coloured(y) && hueGap(x, y) <= 40))) ansi(slot, n + 8);
    else if (x) ansi(slot, n);
  });
  const { primary, accent } = d.file.slots;
  const blue = t.ansi[12];
  if (blue && blue !== primary && coloured(blue) && contrast(blue, bg) >= 3) ansi('info', 12);
  else if (accent) put(d, 'info', accent, d.from.accent!);
  const dim = t.ansi[8];
  if (dim && contrast(dim, bg) >= 2 && contrast(dim, bg) < contrast(t.foreground, bg)) ansi('text-dim', 8);
  if (t.selection && contrast(t.foreground, t.selection) >= 4.5) put(d, 'selected', t.selection, 'selection');
  return complete(d);
}

function complete(d: Draft): Draft {
  const { background, text, primary } = d.file.slots;
  if (!background || !text) throw noColours();
  if (!primary) put(d, 'primary', text, d.from.text!);
  return d;
}

const BASE_SLOTS: [FileSlot, string][] = [
  ['background', '00'], ['separator', '01'], ['selected', '02'], ['text-dim', '03'], ['muted', '04'], ['text', '05'], ['error', '08'],
  ['warning', '0A'], ['success', '0B'], ['accent', '0C'], ['primary', '0D'], ['secondary', '0E'], ['info', '0C'],
];

function base16(text: string): Draft[] {
  const v = readNested(text);
  const get = (n: string): string => {
    const key = [`palette.base${n}`, `base${n}`, `palette.base${n.toLowerCase()}`, `base${n.toLowerCase()}`].find((k) => v.has(k));
    return key ? sourceColour(v.get(key)!, '', true) : '';
  };
  for (let i = 0; i < 16; i++) if (!get('0' + i.toString(16).toUpperCase())) throw damaged();
  const d = draft(v.get('name') || v.get('scheme'));
  const more: typeof BASE_SLOTS = get('10') && get('16') ? [['overlay', '10'], ['info', '16']] : [];
  for (const [slot, n] of [...BASE_SLOTS, ...more]) put(d, slot, get(n), `base${n}`);
  d.file.author = v.get('author');
  const variant = v.get('variant');
  if (variant === 'dark' || variant === 'light') d.file.appearance = variant;
  return [d];
}

const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

function alacritty(v: Map<string, string>): Draft[] {
  const get = (k: string): string => {
    const s = v.get(`colors.${k}`);
    if (s === undefined || s.startsWith('Cell')) return '';
    const c = sourceColour(s);
    if (!c) throw damaged();
    return c;
  };
  return [
    fromTerminal({
      background: get('primary.background'),
      foreground: get('primary.foreground'),
      selection: get('selection.background'),
      ansi: ['normal', 'bright'].flatMap((row) => ANSI.map((n) => get(`${row}.${n}`))),
    }),
  ];
}

// ---- colours ----

/** #rgb, #rgba, #rrggbb, #rrggbbaa and 0xrrggbb; bare hex only for base16.
 *  Alpha is composited over `over`, or dropped. '' is not a colour. */
function sourceColour(raw: string, over = '', bare = false): string {
  const s = trim(raw);
  const m = /^(#|0[xX])?([0-9a-fA-F]{3,8})$/.exec(s);
  if (!m || (!bare && !m[1])) return '';
  let h = m[2].toLowerCase();
  if (h.length < 5) h = [...h].map((c) => c + c).join('');
  const c = '#' + h.slice(0, 6);
  if (h.length === 6) return c;
  if (h.length !== 8) return '';
  return over ? mix(c, over, parseInt(h.slice(6), 16) / 255) : c;
}

// ---- .itermcolors ----

/** The colour dictionaries of a property list: `name → component → value`.
 *  Only plist, dict, key, real, integer and string are read. */
function readPlist(text: string): Map<string, Map<string, string>> {
  if (/<!entity/i.test(text)) throw damaged();
  const out = new Map<string, Map<string, string>>();
  const stack: string[] = [];
  const key = ['', ''];
  let dict = 0;
  let chars = '';
  let i = 0;
  const upTo = (mark: string, from: number): number => {
    const at = text.indexOf(mark, from);
    if (at < 0) throw damaged();
    return at;
  };
  while (i < text.length) {
    if (text[i] !== '<') {
      const at = text.indexOf('<', i);
      const stop = at < 0 ? text.length : at;
      if (chars.length < 256) chars += decode(text.slice(i, Math.min(stop, i + 256)));
      i = stop;
    } else if (text.startsWith('<!--', i)) i = upTo('-->', i + 4) + 3;
    else if (text.startsWith('<?', i)) i = upTo('?>', i) + 2;
    else if (text.startsWith('<!', i)) {
      i = afterDoctype(text, i);
    } else {
      const close = upTo('>', i);
      // A colour file has no attribute with ">" in it, and no long tag.
      const m = close - i < 200 ? /^(\/?)([A-Za-z]+)(?:[\t\r\n ][^<]*?)?(\/?)$/.exec(text.slice(i + 1, close)) : null;
      if (!m) throw stack.length ? damaged() : noColours();
      const [, ending, name, empty] = m;
      i = close + 1;
      if (!ending) {
        if (!stack.length && name !== 'plist') throw noColours();
        stack.push(name);
        if (stack.length > MAX_DEPTH) throw damaged();
        chars = '';
        if (name === 'dict' && ++dict === 2) out.set(key[0], new Map());
        if (!empty) continue;
      } else if (stack.at(-1) !== name) throw damaged();
      if (name === 'dict') dict--;
      else if (name === 'key') {
        if (dict === 1 || dict === 2) key[dict - 1] = trim(chars);
      } else if (dict === 2 && (name === 'real' || name === 'integer' || name === 'string')) out.get(key[0])!.set(key[1], trim(chars));
      stack.pop();
      chars = '';
    }
  }
  if (stack.length) throw damaged();
  return out;
}

/** The place after the DOCTYPE at `i`. A quoted address may hold any
 *  character; outside quotes a "[" would open an internal subset. */
function afterDoctype(text: string, i: number): number {
  if (!/^<!doctype/i.test(text.slice(i, i + 9))) throw damaged(); // CDATA has no place in a colour file
  let quote = '';
  for (i += 9; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i + 1;
    else if (c === '[' || c === '<') break;
  }
  throw damaged();
}
const XML = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);
function decode(s: string): string {
  return s.replace(/&([a-z]{1,8});|&/g, (_, name?: string) => {
    const c = name && XML.get(name);
    if (!c) throw damaged();
    return c;
  });
}
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?$/;

function iterm(text: string): Draft[] {
  const colours = readPlist(text);
  const number = (s = ''): number => (NUMBER.test(s) ? Number(s) : NaN);
  const unit = (x: number): number => Math.max(0, Math.min(1, x));
  const read = (name: string, over: string): string => {
    const c = colours.get(name);
    if (!c) return '';
    let v = ['Red', 'Green', 'Blue'].map((k) => number(c.get(`${k} Component`)));
    if (!v.every(Number.isFinite)) throw damaged();
    v = v.map(unit);
    if (c.get('Color Space') === 'P3') v = p3ToSRGB(v);
    const hex = rgbToHex(v.map((x) => x * 255) as [number, number, number]);
    const a = number(c.get('Alpha Component'));
    return over && a >= 0 && a < 1 ? mix(hex, over, a) : hex;
  };
  const variant = (appearance?: 'dark' | 'light'): Draft => {
    const suffix = appearance ? (appearance === 'dark' ? ' (Dark)' : ' (Light)') : '';
    const at = (n: string, over: string): string => read(colours.has(n + suffix) ? n + suffix : n, over);
    const background = at('Background Color', '');
    const d = fromTerminal({
      background,
      foreground: at('Foreground Color', background),
      selection: at('Selection Color', background),
      ansi: Array.from({ length: 16 }, (_, i) => at(`Ansi ${i} Color`, background)),
    });
    if (appearance) d.file.appearance = appearance;
    return d;
  };
  return colours.has('Background Color (Dark)') && colours.has('Background Color (Light)') ? [variant('dark'), variant('light')] : [variant()];
}

/** Display P3 (the same transfer curve) to sRGB, clipped. */
function p3ToSRGB(c: number[]): number[] {
  const [r, g, b] = c.map(toLinear);
  return [1.2249401763 * r - 0.2249401763 * g, -0.0420569547 * r + 1.0420569547 * g, -0.0196375546 * r - 0.0786360456 * g + 1.0982736001 * b].map((x) => fromLinear(Math.max(0, Math.min(1, x))));
}

// ---- VS Code ----

const VSCODE: [FileSlot, string[]][] = [
  ['text', ['editor.foreground', 'foreground']],
  ['overlay', ['editorWidget.background', 'sideBar.background']],
  ['selected', ['list.activeSelectionBackground', 'editor.selectionBackground']],
  ['text-dim', ['descriptionForeground', 'editorLineNumber.foreground']],
  ['border', ['editorWidget.border', 'panel.border', 'sideBar.border']],
  ['primary', ['textLink.foreground', 'terminal.ansiBlue', 'focusBorder', 'button.background']],
  ['secondary', ['terminal.ansiMagenta']],
  ['accent', ['terminal.ansiCyan']],
  ['error', ['editorError.foreground', 'errorForeground', 'terminal.ansiRed']],
  ['warning', ['editorWarning.foreground', 'terminal.ansiYellow']],
  ['success', ['gitDecoration.addedResourceForeground', 'terminal.ansiGreen']],
  ['info', ['editorInfo.foreground', 'terminal.ansiBrightBlue', 'terminal.ansiCyan']],
];

function vscode(text: string): Draft[] {
  const doc = JSON.parse(stripJSONC(text)) as unknown;
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw damaged();
  const field = (k: string): string => {
    const v = Object.hasOwn(doc, k) ? (doc as Record<string, unknown>)[k] : null;
    if (v !== null && typeof v !== 'string') throw damaged();
    return v ?? '';
  };
  const colors = Object.hasOwn(doc, 'colors') ? (doc as { colors: unknown }).colors : null;
  if (typeof colors !== 'object' || Array.isArray(colors)) throw damaged();
  const get = (k: string, over = ''): string => {
    const v = colors && Object.hasOwn(colors, k) ? (colors as Record<string, unknown>)[k] : null;
    return typeof v === 'string' ? sourceColour(v, over) : ''; // null: "use the default"
  };
  const d = draft(field('name'));
  const type = field('type');
  const include = field('include');
  const bg = get('editor.background');
  if (bg) put(d, 'background', bg, 'editor.background');
  for (const [slot, keys] of VSCODE) {
    const key = keys.find((k) => get(k, bg) && (slot !== 'info' || coloured(get(k, bg))));
    if (key) put(d, slot, get(key, bg), key);
  }
  if (type === 'dark' || type === 'light') d.file.appearance = type;
  if (include && !(bg && d.file.slots.text)) throw new Refused('import_include', include);
  return [complete(d)];
}

/** Without comments and trailing commas; refuses deep nesting. */
function stripJSONC(s: string): string {
  const out: string[] = [];
  let comma = -1; // the place in `out` of a comma with nothing after it yet
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
      if (j >= s.length) throw damaged();
      out.push(s.slice(i, j + 1));
      i = j;
      comma = -1;
    } else if (c === '/' && s[i + 1] === '/') {
      const at = s.indexOf('\n', i);
      i = at < 0 ? s.length : at;
      out.push('\n');
    } else if (c === '/' && s[i + 1] === '*') {
      const at = s.indexOf('*/', i + 2);
      if (at < 0) throw damaged();
      i = at + 1;
      out.push(' ');
    } else if (c === ' ' || c === '\t' || c === '\n' || c === '\r') out.push(c);
    else {
      if ((c === '{' || c === '[') && ++depth > MAX_DEPTH) throw damaged();
      if (c === '}' || c === ']') {
        depth--;
        if (comma >= 0) out[comma] = ' ';
      }
      comma = c === ',' ? out.length : -1;
      out.push(c);
    }
  }
  return out.join('');
}

// ---- key and value readers ----

/** The longest key, and the longest full path of a key, in UTF-8 bytes
 *  (§9.1). Every child repeats its parent's path: without a limit one long
 *  key with many children would take a great deal of memory. */
const MAX_PATH = 256;
/** Marks the path of a TOML [[table]], which is never one of ours. */
const IN_ARRAY = '[]';
const utf8 = new TextEncoder();

function join(path: string, key: string): string {
  const whole = path ? `${path.startsWith(IN_ARRAY) ? path.slice(IN_ARRAY.length) : path}.${key}` : key;
  // Never fewer bytes than UTF-16 units: a huge key is not encoded.
  if (whole.length > MAX_PATH || utf8.encode(whole).length > MAX_PATH) throw damaged();
  return path ? `${path}.${key}` : key;
}

/** The paths an importer reads; the readers keep no other. */
const WANTED = /^(?:(?:name|scheme|author|variant)$|colors\.|palette\.base|base)/;

class Values extends Map<string, string> {
  add(path: string, v: string): void {
    if (!WANTED.test(path)) return;
    if (this.has(path)) throw damaged();
    this.set(path, v);
  }
}

const NESTED_KEY = /^["']?([A-Za-z0-9_.-]+)["']?[\t\f ]*:(?:[\t\f ]+([^\n]*))?$/;

/** The maps of scalars of a YAML file, as dotted paths, with the values of
 *  §3.1. Lists are skipped; anchors, aliases, tags and merges are refused. */
function readNested(text: string): Values {
  const out = new Values();
  const stack: { indent: number; path: string }[] = [];
  text.replaceAll('\r\n', '\n').split('\n').forEach((raw, n) => {
    const line = trimLine(raw);
    let indent = 0;
    while (line[indent] === ' ') indent++;
    const body = line.slice(indent);
    if (!body || body[0] === '#' || (body === '---' && n < 4) || body.startsWith('- ') || body === '-') return;
    const m = NESTED_KEY.exec(body);
    if (!m) throw damaged(); // a tab too
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    const path = join(stack.length ? stack.at(-1)!.path : '', m[1]);
    const rest = trim(m[2] ?? '');
    const v = scalar(rest);
    if (v === null) {
      if ('&*!'.includes(rest[0])) throw damaged();
      return; // a value this reader does not need
    }
    if (!rest || (rest[0] === '#' && !v)) {
      stack.push({ indent, path });
      if (stack.length > MAX_DEPTH) throw damaged();
      return;
    }
    out.add(path, v);
  });
  return out;
}

/** The string values of a TOML file, as dotted paths; others are skipped. */
function readTOML(s: string): Values {
  const out = new Values();
  let i = 0;
  const space = (lines: boolean): void => {
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === '#' && lines) {
        const at = s.indexOf('\n', i);
        i = (at < 0 ? s.length : at) - 1;
      } else if (c !== ' ' && c !== '\t' && c !== '\r' && !(lines && c === '\n')) return;
    }
  };
  const take = (c: string): boolean => {
    space(false);
    if (s[i] !== c) return false;
    i++;
    return true;
  };
  const need = (c: string): void => {
    if (!take(c)) throw damaged();
  };
  const string = (): string => {
    const q = s[i];
    if (s.startsWith(q.repeat(3), i)) {
      const at = s.indexOf(q.repeat(3), i + 3);
      if (at < 0) throw damaged();
      const v = s.slice(i + 3, at);
      i = at + 3;
      return v;
    }
    let v = '';
    for (i++; i < s.length && s[i] !== '\n'; i++) {
      if (s[i] === q) {
        i++;
        return v;
      }
      if (s[i] === '\\' && q === '"') i++; // no colour or name read here needs more
      v += s[i] ?? '';
    }
    throw damaged();
  };
  const word = /[A-Za-z0-9_-]*/y;
  const key = (): string => {
    let path = '';
    for (let n = 1; ; n++) {
      space(false);
      let part: string;
      if (s[i] === '"' || s[i] === "'") part = string();
      else {
        word.lastIndex = i;
        part = word.exec(s)![0];
        if (!part) throw damaged();
        i += part.length;
      }
      if (n > MAX_DEPTH) throw damaged();
      path = join(path, part);
      if (!take('.')) return path;
    }
  };
  const array = (): void => {
    let depth = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '"' || c === "'") string();
      else if (c === '#') space(true);
      else {
        i++;
        if (c === '[' && ++depth > MAX_DEPTH) break;
        if (c === ']' && !--depth) return;
      }
    }
    throw damaged();
  };
  const pair = (table: string, depth: number): void => {
    const path = join(table, key());
    need('=');
    if (depth > MAX_DEPTH) throw damaged();
    space(false);
    const c = s[i];
    if (c === '"' || c === "'") return out.add(path, string());
    if (c === '[') return array();
    if (c === '{') {
      i++;
      for (;;) {
        space(true);
        if (take('}')) return;
        pair(path, depth + 1);
        space(true);
        if (!take(',')) return need('}');
      }
    }
    const start = i;
    while (i < s.length && !',}\n#'.includes(s[i])) i++;
    if (!trim(s.slice(start, i))) throw damaged();
  };
  let table = '';
  for (;;) {
    space(true);
    if (i >= s.length) return out;
    if (s[i] !== '[') {
      pair(table, 0);
      continue;
    }
    const list = s[i + 1] === '[';
    i += list ? 2 : 1;
    table = key();
    need(']');
    if (list) {
      need(']');
      table = IN_ARRAY + table;
    }
  }
}
