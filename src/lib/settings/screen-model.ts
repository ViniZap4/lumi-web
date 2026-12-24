// Shared model of the settings screen and its palette entries: the
// registry joined with its labels, which rows the web shows, how each
// row is edited (switch, cycle, stepper, pointer, action) and the value
// helpers. Lazy chunk: imports the generated registry and labels.

import { SERVER_LOCKED } from '../fixed-server.ts';
import { books } from '../books.svelte.ts';
import t from '../i18n/catalog/settings.ts';
import { uiState } from '../uistate.svelte.ts';
import { validValue } from './core.ts';
import { bridgeFor, type Bridge } from './live.svelte.ts';
import { SETTINGS_REGISTRY } from './registry.gen.ts';
import { SETTINGS_META } from './registry.meta.gen.ts';
import { buildUI, type UIRow } from './ui.ts';

export const REG = buildUI(SETTINGS_REGISTRY.rows, SETTINGS_META);
// One server for good (LUMI-365): no "Entra em um servidor".
if (SERVER_LOCKED) REG.byId.get('accounts.add')!.help = { 'pt-BR': 'Entra com outra conta.', en: 'Sign in with another account.' };

/** Rows that exist for the registry but mean nothing on the web screen. */
const HIDDEN = new Set(['ai.banner-dismissed']);

export const WEB_ROWS: UIRow[] = REG.rows.filter((r) => r.platforms.includes('web') && !HIDDEN.has(r.id));

export type RowKind = 'bool' | 'enum' | 'number' | 'action' | 'pointer';

const bridges = new Map<string, Bridge | null>();
export function bridgeOf(r: UIRow): Bridge | null {
  if (!bridges.has(r.id)) bridges.set(r.id, bridgeFor(r.row));
  return bridges.get(r.id) ?? null;
}

export function kindOf(r: UIRow): RowKind {
  const row = r.row;
  if (row.type === 'action') return 'action';
  if (!bridgeOf(r)) return 'pointer';
  if (row.type === 'bool') return 'bool';
  if (row.type === 'enum') return 'enum';
  if (row.type === 'int' || row.type === 'float') return 'number';
  return 'pointer';
}

/** The row's own rows of a section, in registry order. */
export function rowsOf(section: string): UIRow[] {
  return WEB_ROWS.filter((r) => r.section === section);
}

/** Book-scope rows live in the book settings modal; the tab each one is on. */
export const BOOK_TAB: Record<string, string> = {
  'books.timezone': 'calendar',
  'books.daily.folder': 'calendar',
  'books.daily.format': 'calendar',
  'books.daily.template': 'calendar',
  'books.templates.folder': 'folders',
  'books.rules': 'folders',
  'books.task-statuses': 'tasks',
};

/** Rows whose rich editor is a detail panel of the screen. */
export const DETAIL_OF: Record<string, string> = {
  'appearance.theme-dark': 'themes',
  'appearance.theme-light': 'themes',
  'editor.escape-sequences': 'vim',
  'editor.mappings': 'vim',
  'editor.vimrc': 'vim',
  'ai.accounts': 'ai',
  'ai.token.create': 'ai',
  'accounts.sign-out': 'accounts',
};

export function valueLabel(r: UIRow, v: unknown): string {
  if (typeof v === 'boolean') return v ? t.screen.on : t.screen.off;
  if (typeof v === 'string') {
    const vals = t.screen.values as Record<string, string>;
    const last = r.id.slice(r.id.lastIndexOf('.') + 1);
    return vals[`${last}=${v}`] ?? vals[v] ?? v;
  }
  return String(v);
}

/** The next (dir 1) or previous enum value, wrapping. */
export function cycle(r: UIRow, v: unknown, dir = 1): unknown {
  const vals = r.row.values;
  if (!Array.isArray(vals) || vals.length === 0) return v;
  const i = (vals as unknown[]).indexOf(v);
  return vals[(i + dir + vals.length) % vals.length];
}

export function stepInfo(r: UIRow): { min: number; max: number; step: number } {
  const g = (!Array.isArray(r.row.values) && r.row.values) || {};
  return { min: g.min ?? -Infinity, max: g.max ?? Infinity, step: g.step ?? 1 };
}

/** value + n * step, clamped and rounded to the step's decimals; null when invalid. */
export function stepValue(r: UIRow, v: unknown, n: number): number | null {
  const { min, max, step } = stepInfo(r);
  const base = typeof v === 'number' ? v : 0;
  const dec = (String(step).split('.')[1] ?? '').length;
  let next = Number((base + n * step).toFixed(dec));
  next = Math.min(max, Math.max(min, next));
  return validValue(r.row, next) ? next : null;
}

/** The [start, end) range of the folded query `q` in `text`, in `text`'s own indices. */
export function matchRange(text: string, q: string): [number, number] | null {
  let folded = '';
  const at: number[] = []; // folded index -> original index
  for (let i = 0; i < text.length; i++) {
    const f = text[i]!.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (let k = 0; k < f.length; k++) {
      folded += f[k];
      at.push(i);
    }
  }
  const i = folded.indexOf(q);
  if (i < 0 || q === '') return null;
  return [at[i]!, at[i + q.length - 1]! + 1];
}

/**
 * Runs an action row: sign-in goes to the add-server dialog, sign-out to
 * the books manager (it lists every account), anything else (minting a
 * token) is done in its detail panel. `close` says whether it closed.
 */
export function runAction(id: string, close: () => boolean, goto: () => void): void {
  if (id === 'accounts.add') uiState.openAddServer();
  else if (id === 'accounts.sign-out') {
    if (!close()) return;
    uiState.signOutHere = true;
    books.openPicker();
  } else goto();
}
