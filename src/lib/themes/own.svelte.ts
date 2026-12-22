// The person's own themes in this browser (SPEC-THEMES §8.1, §8.4): one
// localStorage entry per file, `{v: 1, src, resolved: {colors}, derive, rev}`.
// `src` is what they added; `resolved` is only what the next start draws
// first, so everything here is read again from `src`. Nothing is uploaded, and
// no id, name or content goes to a log. Lazy: it loads with the theme lists.
import { DERIVE, FILE_KEY, theme } from '../theme.svelte.ts';
import { BUILTINS, findBuiltin, type Builtin } from './catalogue.ts';
import { REV } from './defaults.gen.ts';
import { MAX_BYTES, clip, isThemeFile, slotsOf, slug, visible, writeTheme, type Diag } from './file.ts';
import type { ImportFormat, Imported } from './import.ts';
import { loadTheme, type Loaded, type Resolved } from './resolve.ts';
import { unpack } from '../themes.ts';

export const MAX_THEMES = 50;
const MAX_SOURCE = 1024 * 1024;

export interface OwnTheme {
  id: string;
  src: string;
  /** False: the storage was full or blocked, so it is this tab's only. */
  saved: boolean;
  theme?: Resolved;
  errors: Diag[];
  warnings: Diag[];
}

/** A theme read from a file, before the person decides to keep it. */
export interface Candidate {
  /** The name of the file it came from, fit to show. */
  source: string;
  text: string;
  stem: string;
  theme?: Resolved;
  errors: Diag[];
  warnings: Diag[];
  format?: ImportFormat;
  from?: Imported['from'];
}

/** The id a new theme is saved under: adding never replaces (§8.1). */
export function freeId(id: string, taken: (id: string) => boolean): string {
  let free = id;
  for (let n = 2; taken(free); n++) {
    const end = `-${n}`;
    free = [...id].slice(0, 40 - end.length).join('') + end;
  }
  return free;
}

function read(id: string, src: string, saved: boolean): OwnTheme {
  const r = loadTheme(src, id);
  // It is known by the id it was saved under, which its text may not have.
  return { id, src, saved, errors: r.errors, warnings: r.warnings, ...(r.theme ? { theme: { ...r.theme, id } } : {}) };
}

class OwnThemes {
  list = $state.raw<readonly OwnTheme[]>([]);
  /** The usable ones, as the lists show them. */
  readonly choices: readonly Builtin[] = $derived(
    this.list.flatMap(({ theme: t }) => (t ? [{ id: t.id, colors: t.colors, dark: t.appearance === 'dark', family: 'own', name: { 'pt-BR': this.label(t.id), en: this.label(t.id) } }] : [])),
  );
  private listening = false;

  /** Reads every entry. `renew`: writes again what another version resolved.
   *  Never on a storage event: two versions would answer each other forever. */
  load(renew = false): void {
    if (!this.listening) {
      this.listening = true;
      window.addEventListener('storage', (e) => {
        if (e.key === null || e.key.startsWith(FILE_KEY)) this.load();
      });
    }
    const out: OwnTheme[] = [];
    const changed: string[] = [];
    for (const id of this.stored()) {
      const e = this.entry(id);
      const t: OwnTheme = typeof e?.src === 'string' ? read(id, e.src, true) : { id, src: '', saved: true, errors: [{ code: 'unreadable' }], warnings: [] };
      out.push(t);
      const colors = (e?.resolved as { colors?: unknown } | undefined)?.colors;
      if (renew && t.theme && (colors !== t.theme.colors || e?.derive !== DERIVE || e.rev !== REV) && this.write(t)) changed.push(id);
    }
    const saved = new Set(out.map((t) => t.id));
    this.show([...out, ...this.list.filter((t) => !t.saved && !saved.has(t.id))]);
    for (const id of changed) theme.reload(id);
  }

  /** Not free for a new theme (§8.1): also an id that a setting names and no
   *  theme here has, or a file could switch itself on by carrying it. */
  taken = (id: string): boolean => this.has(id) || !!findBuiltin(id) || theme.named().includes(id);
  has = (id: string): boolean => this.list.some((t) => t.id === id);

  /** The name a list shows: with the id when another theme has that name. */
  label(id: string): string {
    const t = this.list.find((x) => x.id === id);
    if (!t?.theme) return clip(id);
    const same = plain(t.theme.name);
    const twice = this.list.some((x) => x !== t && x.theme && plain(x.theme.name) === same) || BUILTINS.some((b) => plain(b.name['pt-BR']) === same || plain(b.name.en) === same);
    return twice ? `${t.theme.name} (${clip(id)})` : t.theme.name;
  }

  /** Keeps a theme under a free id, or in place of the person's own with its
   *  id. Null, and nothing changed: they have MAX_THEMES already, or there is
   *  no room in the storage to replace the one there. */
  add(c: Pick<Candidate, 'text' | 'theme'>, replace = false): OwnTheme | null {
    this.load(); // another tab may have added or removed one since
    const own = c.theme!.id;
    const id = replace && this.has(own) ? own : freeId(own, this.taken);
    if (!this.has(id) && this.list.length >= MAX_THEMES) return null;
    return this.put(id, c.text);
  }

  /** The undo of `remove`: under a free id when another took its own since.
   *  It may pass MAX_THEMES when others came in meanwhile: an undo never loses
   *  a theme, and `add` stays closed until there is room. */
  restore(x: Pick<OwnTheme, 'id' | 'src'>): OwnTheme | null {
    this.load();
    return this.put(this.has(x.id) ? freeId(x.id, this.taken) : x.id, x.src);
  }

  /** Saves `src` as `id`. Null when the storage has no room for it and holds
   *  another under that id: that one stays, here and on the next start. */
  put(id: string, src: string): OwnTheme | null {
    const t = read(id, src, true);
    t.saved = this.write(t);
    if (!t.saved && this.holds(id)) return null;
    this.show([...this.list.filter((x) => x.id !== id), t]);
    theme.reload(id, t.saved ? undefined : t.theme?.colors);
    return t;
  }

  /** A setting that names it stays: the default is drawn, and the theme is
   *  back when the file is (§8.2). */
  remove(id: string): void {
    try {
      localStorage.removeItem(FILE_KEY + id);
    } catch {
      /* blocked: it was this tab's only */
    }
    this.show(this.list.filter((t) => t.id !== id));
    theme.reload(id);
  }

  private show(list: OwnTheme[]): void {
    const name = (t: OwnTheme): string => t.theme?.name ?? t.id;
    this.list = list.sort((a, b) => name(a).localeCompare(name(b)) || a.id.localeCompare(b.id));
  }

  private stored(): string[] {
    try {
      return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)
        .filter((k) => k.startsWith(FILE_KEY))
        .map((k) => k.slice(FILE_KEY.length));
    } catch {
      return [];
    }
  }
  private holds(id: string): boolean {
    try {
      return localStorage.getItem(FILE_KEY + id) !== null;
    } catch {
      return false;
    }
  }
  private entry(id: string): Record<string, unknown> | null {
    try {
      const e = JSON.parse(localStorage.getItem(FILE_KEY + id) ?? 'null') as unknown;
      return e && typeof e === 'object' ? (e as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  private write(t: OwnTheme): boolean {
    try {
      localStorage.setItem(FILE_KEY + t.id, JSON.stringify({ v: 1, src: t.src, resolved: { colors: t.theme?.colors }, derive: DERIVE, rev: REV }));
      return true;
    } catch {
      return false;
    }
  }
}

/** A name as people tell it apart: case, form and what draws nothing aside. */
const plain = (s: string): string => [...s.normalize('NFKC').toLowerCase()].filter(visible).join('');

export const ownThemes = new OwnThemes();

const extension = /\.[^.]*$/;

/** What a file holds: themes to add, or one entry with its errors. */
export async function readThemeFile(file: File): Promise<Candidate[]> {
  const stem = file.name.replace(extension, '');
  const one = (r: Loaded | { errors: Diag[]; warnings: Diag[]; theme?: Resolved }, text = '', more: Partial<Candidate> = {}): Candidate => ({ source: clip(file.name), stem, text, theme: r.theme, errors: r.errors, warnings: r.warnings, ...more });
  const failed = (code: string): Candidate[] => [one({ errors: [{ code }], warnings: [] })];
  if (file.size > MAX_SOURCE) return failed('import_too_large');
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return failed('unreadable');
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return failed('not_text');
  }
  if (isThemeFile(text)) return [one(loadTheme(text, stem), text)];
  const { importTheme } = await import('./import.ts');
  const { format, themes, error } = importTheme(text, file.name);
  if (themes.length) return themes.map((t) => one(loadTheme(t.text, stem), t.text, { format, from: t.from }));
  // None of the other tools': maybe a terminal theme from before the format (§7).
  const older = !format && bytes.byteLength <= MAX_BYTES ? loadTheme(text, stem) : null;
  if (older && !older.errors.some((e) => e.code === 'missing_key')) return [one(older, text)];
  return [one({ errors: [error!], warnings: [] }, '', { format })];
}

/** The file to save elsewhere: this format, with the id it has here (§3.4). */
export function exportTheme(t: OwnTheme): { name: string; text: string } {
  const { file } = loadTheme(t.src, t.id);
  const id = slug(t.id) || 'theme';
  // An older terminal file has values this format has no word for: write what
  // they resolve to.
  const c = t.theme && unpack(t.id, t.theme.colors);
  const now = file?.legacy && c ? { ...file, slots: slotsOf(c), logo: c.logoColors, legacy: false } : file;
  // Names that Windows keeps for devices.
  const name = /^(?:con|prn|aux|nul|com\d|lpt\d)$/.test(id) ? `${id}-theme` : id;
  return { name: `${name}.yaml`, text: now ? writeTheme({ ...now, id }) : t.src };
}
