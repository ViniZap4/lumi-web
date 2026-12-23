// Wipes of an account, or of one of its books, that began and did not end:
// storage that did not open, a part of the app that did not load, a tab closed
// halfway. Each wipe has a marker of its own, `<scope>[|<book>]#<id>`: done, it
// takes away that one and no other tab's. Signing in again, or access that
// comes back, takes away all of them: a wipe whose marker is gone was called
// off, and from then on what is stored is the person's again. The tab tries
// again, and so does the next start (offline-sweep.ts). Kept apart from
// IndexedDB, which may be what failed. Eager, so small.
//
// Known limit: localStorage may reach another tab a moment late, so a wipe can
// still see its marker just after a sign-in elsewhere. Only a lock (Web Locks)
// held by both would close that.

import { tabText } from './tab-text.ts';

const KEY = 'lumi.wipe:';

export interface WipeDebt {
  at: number;
  /** What the person is told: a rescue's reason, or nothing. */
  say: string | null;
  failed?: boolean;
  /** The offline store is done: what it holds by now was written since. */
  stored?: boolean;
  /** The storage refused the marker: only this tab knows. */
  only?: boolean;
}
export interface WipeLeft extends WipeDebt {
  key: string;
  scope: string;
  vaultID?: string;
}

/** The wipes this tab does, until they end or are called off here. */
const here = new Map<string, WipeDebt>();

function keysOf(prefix: string, more: Iterable<string>): string[] {
  const out = new Set(more);
  try {
    for (let i = 0; i < localStorage.length; i++) out.add(localStorage.key(i)!);
  } catch {
    /* blocked */
  }
  return [...out].filter((k) => k.startsWith(prefix));
}
function drop(k: string): void {
  try {
    localStorage.removeItem(k);
  } catch {
    /* blocked */
  }
}

function keep(k: string, d: WipeDebt): void {
  here.set(k, d);
  try {
    localStorage.setItem(k, JSON.stringify({ ...d, only: false }));
    d.only = false;
  } catch {
    d.only ??= true;
  }
}

/** Written before anything is erased. Returns the marker's key. */
export function startWipe(scope: string, vaultID: string | undefined, say: string | null): string {
  const k = `${KEY}${scope}${vaultID == null ? '' : `|${encodeURIComponent(vaultID)}`}#${Math.random().toString(36).slice(2)}`;
  keep(k, { at: Date.now(), say });
  return k;
}
/** One of an earlier page goes on here. */
export const adoptWipe = ({ key, scope: _, vaultID: __, ...d }: WipeLeft): void => void here.set(key, d);

/** Not called off in this tab: what is in its memory is still to go. */
export const wipeHere = (k: string): boolean => here.has(k);
/** Nor in any other: what is stored is still to go. */
export function wipeOn(k: string): boolean {
  try {
    return here.has(k) && (!!here.get(k)!.only || localStorage.getItem(k) != null);
  } catch {
    return true;
  }
}
export function endWipe(k: string): void {
  here.delete(k);
  drop(k);
}
/** Not all erased. False: closing this tab forgets it. */
export function wipeFailed(k: string, stored: boolean): boolean {
  if (wipeOn(k)) keep(k, { ...here.get(k)!, failed: true, stored });
  return !here.get(k)?.only;
}

function all(): WipeLeft[] {
  return keysOf(KEY, here.keys()).flatMap((key) => {
    let d = here.get(key);
    try {
      d ??= JSON.parse(localStorage.getItem(key)!) as WipeDebt;
    } catch {
      /* blocked, or not JSON */
    }
    const [origin, user, vault] = key.slice(KEY.length).split('#')[0].split('|');
    return d && user ? [{ ...d, key, scope: `${origin}|${user}`, ...(vault != null && { vaultID: decodeURIComponent(vault) }) }] : [];
  });
}

/** Those not done nor called off. */
export const wipesLeft = (): WipeLeft[] => all().filter((w) => !here.has(w.key) || wipeOn(w.key));

/** True: there was one, and nobody had called it off. */
function callOff(scope: string, match: (w: WipeLeft) => boolean): boolean {
  const off = all().filter((w) => w.scope === scope && match(w));
  const were = off.some((w) => !here.has(w.key) || wipeOn(w.key));
  for (const w of off) endWipe(w.key);
  return were;
}
/** The account signed in. True: a wipe of it had not ended. */
export function signedIn(scope: string): boolean {
  dropWaiting(scope);
  return callOff(scope, (w) => w.vaultID == null);
}
/** A session of the account works and reads these books, by an answer asked
 *  for at `asked`. Says nothing of a later wipe, nor of a sign-out. */
export function sessionWorks(scope: string, books: readonly string[], asked = Infinity): void {
  callOff(scope, (w) => w.say !== 'signed_out' && w.at < asked && (w.vaultID == null || books.includes(w.vaultID)));
}

/** Comments and captures that waited to be sent, of accounts that signed out:
 *  they were said to be erased, so nothing may send them. At once, without the
 *  parts of the app that write them (conv-local.ts, projects2/pending.ts). */
export function dropWaiting(scope?: string): void {
  for (const w of wipesLeft()) {
    if (w.say !== 'signed_out' || (scope ?? w.scope) !== w.scope) continue;
    for (const p of ['lumi.conv.pending:', 'lumi.p2.captures:']) {
      for (const k of keysOf(`${p}${w.scope}|`, tabText.keys())) {
        tabText.delete(k);
        drop(k);
      }
    }
  }
}
