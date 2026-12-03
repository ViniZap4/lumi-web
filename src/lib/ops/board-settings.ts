// board.settings.set: one allow-listed key of the Obsidian Kanban settings
// block (`%% kanban:settings ```{…}``` %%`), SPEC-OPS §7.5. Port of
// go/ops boardsettings.go: only the edited key's bytes change; other
// keys, their order, unknown keys and the file's JSON style are kept.

import { ErrInvalidArgs, ErrUnparseable, argsObj, errf, lineAt, type PlanCtx } from './core.ts';
import { diffRange } from './edits.ts';
import { parseKanban, type Board } from './kanban.ts';
import { needBoard } from './board.ts';
import type { Plan } from './plan.ts';

type SettingType = 'boolean' | 'number' | 'string';

/** The allow-list (owner decision 2026-12-03): the plugin's own key
 *  names, with their type and the value an absent key means. */
const boardSettingKeys: Record<string, { typ: SettingType; def: unknown }> = {
  // Show the `- [ ]` box on cards. Absent/false = hidden.
  'show-checkboxes': { typ: 'boolean', def: false },
};

export function boardSettingKeyList(): string[] {
  return Object.keys(boardSettingKeys).sort();
}

/** [o, c) of the JSON object inside the board's settings block. */
function settingsObject(b: Board): [number, number] | null {
  if (b.settings[0] < 0) return null;
  const t = b.text;
  const innerStart = lineAt(t, b.settings[0]).next;
  let innerEnd = b.settings[1];
  if (innerStart >= innerEnd) return null;
  const ls = lineAt(t, Math.max(innerStart, innerEnd - 1)).start;
  if (ls > innerStart) innerEnd = ls;
  const inner = t.slice(innerStart, innerEnd);
  const oi = inner.indexOf('{');
  const ci = inner.lastIndexOf('}');
  if (oi < 0 || ci <= oi) return null;
  return [innerStart + oi, innerStart + ci + 1];
}

/** The decoded settings block of a board, or null. */
export function boardSettings(b: Board): Record<string, unknown> | null {
  const r = settingsObject(b);
  if (!r) return null;
  try {
    const v = JSON.parse(b.text.slice(r[0], r[1]));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Whether a board's text turns the card checkbox on. Hidden by default. */
export function showCheckboxes(text: string): boolean {
  return boardSettings(parseKanban(text))?.['show-checkboxes'] === true;
}

interface Member {
  keyStart: number;
  valStart: number;
  valEnd: number;
  key: string;
}

const isWs = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

function skipWs(s: string, i: number): number {
  while (i < s.length && isWs(s[i])) i++;
  return i;
}

function scanString(s: string, i: number): number {
  if (s[i] !== '"') return -1;
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '"') return j + 1;
  }
  return -1;
}

function scanValue(s: string, i: number): number {
  if (i >= s.length) return -1;
  const c = s[i];
  if (c === '"') return scanString(s, i);
  if (c === '{' || c === '[') {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      const d = s[j];
      if (d === '"') {
        const e = scanString(s, j);
        if (e < 0) return -1;
        j = e - 1;
      } else if (d === '{' || d === '[') depth++;
      else if (d === '}' || d === ']') {
        depth--;
        if (depth === 0) return j + 1;
      }
    }
    return -1;
  }
  let j = i;
  while (j < s.length && !',}] \t\r\n'.includes(s[j])) j++;
  return j > i ? j : -1;
}

function objectMembers(s: string): Member[] | null {
  let i = skipWs(s, 0);
  if (s[i] !== '{') return null;
  i = skipWs(s, i + 1);
  const out: Member[] = [];
  if (s[i] === '}') return out;
  while (i < s.length) {
    const ks = i;
    const ke = scanString(s, i);
    if (ke < 0) return null;
    let key: string;
    try {
      key = JSON.parse(s.slice(ks, ke)) as string;
    } catch {
      return null;
    }
    i = skipWs(s, ke);
    if (s[i] !== ':') return null;
    const vs = skipWs(s, i + 1);
    const ve = scanValue(s, vs);
    if (ve < 0) return null;
    out.push({ keyStart: ks, valStart: vs, valEnd: ve, key });
    i = skipWs(s, ve);
    if (s[i] === ',') {
      i = skipWs(s, i + 1);
      continue;
    }
    if (s[i] === '}') return out;
    return null;
  }
  return null;
}

export function planBoardSettingsSet(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['key', 'value']);
  const key = typeof a.key === 'string' ? a.key : '';
  const spec = Object.prototype.hasOwnProperty.call(boardSettingKeys, key) ? boardSettingKeys[key] : undefined;
  if (!spec) {
    throw errf(ErrInvalidArgs, `key ${JSON.stringify(key)} is not an allowed board setting (allowed: ${boardSettingKeyList().join(', ')})`);
  }
  const v = a.value;
  if (v === undefined || v === null) throw errf(ErrInvalidArgs, 'value is required');
  if (typeof v !== spec.typ) throw errf(ErrInvalidArgs, `${key} takes a ${spec.typ}`);
  const b = needBoard(text, ctx);
  const plan: Plan = { edits: [], result: { key, value: v } };
  const lit = JSON.stringify(v);
  const t = b.text;
  const eol = b.eol;

  if (b.settings[0] < 0) {
    if (v === spec.def) return plan;
    const format = b.format || 'board';
    const obj = `{"kanban-plugin":${JSON.stringify(format)},${JSON.stringify(key)}:${lit}}`;
    let pre = '';
    if (t === '' || t.endsWith(eol + eol)) pre = '';
    else if (t.endsWith('\n')) pre = eol;
    else pre = eol + eol;
    const post = t.endsWith('\n') ? eol : '';
    const block = pre + '%% kanban:settings' + eol + '```' + eol + obj + eol + '```' + eol + '%%' + post;
    plan.edits = [{ from: t.length, to: t.length, insert: block }];
    return plan;
  }

  const r = settingsObject(b);
  const unparseable = () => errf(ErrUnparseable, 'the kanban:settings block holds no JSON object');
  if (!r) throw unparseable();
  const [o, c] = r;
  const obj = t.slice(o, c);
  try {
    JSON.parse(obj);
  } catch {
    throw unparseable();
  }
  const ms = objectMembers(obj);
  if (!ms) throw unparseable();
  // JSON.parse keeps the last duplicate: that is the effective one.
  let hit = -1;
  ms.forEach((m, i) => {
    if (m.key === key) hit = i;
  });
  if (hit >= 0) {
    const m = ms[hit];
    let cur: unknown;
    try {
      cur = JSON.parse(obj.slice(m.valStart, m.valEnd));
    } catch {
      cur = undefined;
    }
    if (cur === v) return plan;
    const e = diffRange(obj.slice(m.valStart, m.valEnd), lit, o + m.valStart);
    if (e) plan.edits = [e];
    return plan;
  }
  if (v === spec.def) return plan;
  if (ms.length === 0) {
    plan.edits = [{ from: o + 1, to: o + 1, insert: JSON.stringify(key) + ':' + lit }];
    return plan;
  }
  // Copy the file's style from its last member.
  const last = ms[ms.length - 1];
  const before = obj.slice(0, last.keyStart);
  const lead = before.slice(before.replace(/[ \t\r\n]+$/, '').length);
  const ke = scanString(obj, last.keyStart);
  const colon = obj.slice(ke, last.valStart);
  const at = o + last.valEnd;
  plan.edits = [{ from: at, to: at, insert: ',' + lead + JSON.stringify(key) + colon + lit }];
  return plan;
}
