// External links on issues (docs/SPEC-PROJECTS.md §3.4, registry 1.12.0,
// LUMI-345): a port of lumi-spec go/ops/issuelinks.go, held to the shared
// vectors in ops/vectors/issue-links.json. The issue frontmatter key
// `links` is a flat list of strings, each one https URL, written bare or
// as `[title](url)`. The kind (commit, pr, repo, url), the repository and
// the short ref are derived from the URL's path shape, never stored and
// never fetched. Readers validate every item again: an item that breaks a
// rule shows as inert text and is never linked.

import { ErrInvalidArgs, ErrWrongKind, argStr, argStrPtr, argsObj, errf, trimSpace, utf8Len, type OpError, type PlanCtx } from './core.ts';
import { currentMeta, renderMetaKey, validateMetaPatch, withMeta, type MetaPatch } from './meta.ts';
import type { Plan } from './plan.ts';

/** The issue frontmatter key holding the links. */
export const IssueLinksKey = 'links';
/** The most links one issue holds. */
export const IssueLinksMax = 32;
/** The longest URL (bytes; a valid URL is ASCII). */
export const IssueLinkURLMax = 1024;
/** The longest title (UTF-16 code units). */
export const IssueLinkTitleMax = 120;

export type IssueLinkKind = 'commit' | 'pr' | 'repo' | 'url';

/** Refusal reasons (details.reason of invalid_args). */
export type IssueLinkError =
  | 'url_scheme'
  | 'url_credentials'
  | 'url_malformed'
  | 'url_too_long'
  | 'title_invalid'
  | 'too_many'
  | 'too_large'
  | 'not_issue'
  | 'links_unreadable';

/** The display view of one stored item. */
export interface IssueLink {
  url: string;
  kind: IssueLinkKind;
  host: string;
  repo?: string;
  ref?: string;
  title?: string;
  label: string;
}

const reLinkScheme = /^[A-Za-z][A-Za-z0-9+.-]*$/;
const reLinkLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const reLinkIPv6 = /^\[[0-9a-f:.]+\]$/;
const reLinkPort = /^[0-9]{1,5}$/;
const reLinkPct = /%(?:[0-9A-Fa-f]{2})?/g;
const reLinkToken = /lp[acks]_[A-Za-z0-9_-]{16,}/;
const reLinkSHA = /^[0-9A-Fa-f]{7,64}$/;
const reLinkNumber = /^[1-9][0-9]{0,8}$/;

/** Query or fragment parameter names that carry a credential (lowercased, exact). */
const SECRET_PARAMS = new Set([
  'access_token', 'token', 'private_token', 'id_token', 'refresh_token',
  'password', 'passwd', 'pwd', 'secret', 'client_secret',
  'api_key', 'apikey', 'auth', 'sig', 'signature',
  'x-amz-signature', 'x-amz-credential', 'x-goog-signature', 'x-goog-credential',
]);
const COMMIT_SEGS = new Set(['commit', 'commits']);
const PR_SEGS = new Set(['pull', 'pulls', 'merge_requests', 'pull-requests']);

type Canon = { url: string; reason: '' } | { url: ''; reason: IssueLinkError };
const refuse = (reason: IssueLinkError): Canon => ({ url: '', reason });

/**
 * Validates s and returns its canonical form, or the refusal reason. Rules, in order: trimmed; at most 1024 bytes;
 * printable ASCII without space, `"`, `<`, `>`, `\`, `^`, "`", `{`, `|`, `}`; scheme https (any case); no userinfo; a
 * DNS name (case-folded) or an IPv6 literal; an optional port 1–65535 (443 dropped); every `%` followed by two hex
 * digits; no credential parameter in the query or fragment and no lumi token anywhere.
 */
export function canonicalLinkURL(input: string): Canon {
  const s = trimSpace(input);
  if (s === '') return refuse('url_malformed');
  if (utf8Len(s) > IssueLinkURLMax) return refuse('url_too_long');
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 0x20 || c >= 0x7f || '"<>\\^`{|}'.includes(s[i])) return refuse('url_malformed');
  }
  const colon = s.indexOf(':');
  if (colon <= 0 || !reLinkScheme.test(s.slice(0, colon))) return refuse('url_malformed');
  if (s.slice(0, colon).toLowerCase() !== 'https') return refuse('url_scheme');
  let rest = s.slice(colon + 1);
  if (!rest.startsWith('//')) return refuse('url_malformed');
  rest = rest.slice(2);
  let end = rest.search(/[/?#]/);
  if (end < 0) end = rest.length;
  const auth = rest.slice(0, end);
  let tail = rest.slice(end);
  if (auth.includes('@')) return refuse('url_credentials');
  let host = auth.toLowerCase();
  let port = '';
  if (host.startsWith('[')) {
    const i = host.indexOf(']');
    if (i > 0 && i + 1 < host.length) {
      if (host[i + 1] !== ':') return refuse('url_malformed');
      port = host.slice(i + 2);
      host = host.slice(0, i + 1);
    }
    if (!reLinkIPv6.test(host)) return refuse('url_malformed');
  } else {
    const i = host.lastIndexOf(':');
    if (i >= 0) {
      port = host.slice(i + 1);
      host = host.slice(0, i);
    }
    if (host === '') return refuse('url_malformed');
    for (const l of host.split('.')) if (!reLinkLabel.test(l)) return refuse('url_malformed');
  }
  if (port !== '' || auth.endsWith(':')) {
    if (!reLinkPort.test(port)) return refuse('url_malformed');
    const n = Number(port);
    if (n < 1 || n > 65535) return refuse('url_malformed');
    port = n === 443 ? '' : String(n);
  }
  for (const m of tail.match(reLinkPct) ?? []) if (m.length !== 3) return refuse('url_malformed');
  if (tail === '' || tail[0] !== '/') tail = '/' + tail;
  const norm = tail;
  let q = '';
  let frag = '';
  let path = tail;
  const hash = path.indexOf('#');
  if (hash >= 0) {
    frag = path.slice(hash + 1);
    path = path.slice(0, hash);
  }
  const qi = path.indexOf('?');
  if (qi >= 0) q = path.slice(qi + 1);
  if (hasSecret(q) || hasSecret(frag) || reLinkToken.test(s)) return refuse('url_credentials');
  return { url: 'https://' + host + (port ? ':' + port : '') + norm, reason: '' };
}

function hasSecret(s: string): boolean {
  if (s === '') return false;
  for (const p of s.split(/[&;]/)) {
    if (p === '') continue;
    const eq = p.indexOf('=');
    if (SECRET_PARAMS.has((eq >= 0 ? p.slice(0, eq) : p).toLowerCase())) return true;
  }
  return false;
}

/** Splits `[title](url)` (title with `\\`, `\[`, `\]` escapes) or returns a bare item as the URL. */
function splitLinkItem(s: string): { title: string; url: string } | null {
  if (!s.startsWith('[')) return s !== '' ? { title: '', url: s } : null;
  let b = '';
  for (let i = 1; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length && '\\[]'.includes(s[i + 1])) {
      b += s[i + 1];
      i++;
    } else if (c === '[') {
      return null;
    } else if (c === ']') {
      if (!s.startsWith('](', i) || !s.endsWith(')') || i + 2 > s.length - 1) return null;
      return b.length > 0 ? { title: b, url: s.slice(i + 2, s.length - 1) } : null;
    } else {
      b += c;
    }
  }
  return null;
}

/** The URL part of a stored item as written (what issue.link.remove matches exactly for an item that breaks the rules). */
export function linkItemURL(item: string): string {
  const s = trimSpace(item);
  return splitLinkItem(s)?.url ?? s;
}

/** Go unicode.IsControl, U+2028, U+2029 and U+FFFD. */
const reTitleBad = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufffd]/;

/** A title's refusal reason, or '' when it is fine: trimmed, non-empty, no control or line-separator character, at most 120 UTF-16 units. */
export function linkTitleReason(t: string): '' | 'title_invalid' {
  if (t === '' || t !== trimSpace(t) || t.length > IssueLinkTitleMax || reTitleBad.test(t)) return 'title_invalid';
  return '';
}

/** The stored form of a link. */
export function renderLinkItem(url: string, title: string): string {
  if (title === '') return url;
  return '[' + title.replace(/[\\[\]]/g, (c) => '\\' + c) + '](' + url + ')';
}

/** Parses one stored item and derives its view; null when it breaks a rule (shown as inert text, never linked). */
export function issueLinkOf(item: string): IssueLink | null {
  const parts = splitLinkItem(trimSpace(item));
  if (!parts) return null;
  if (parts.title !== '' && linkTitleReason(parts.title) !== '') return null;
  const c = canonicalLinkURL(parts.url);
  if (c.reason !== '') return null;
  return classifyLink(c.url, parts.title);
}

/** Derives kind, repo and ref from a canonical URL's path segments (SPEC-PROJECTS §3.4). */
export function classifyLink(u: string, title: string): IssueLink {
  const rest = u.slice('https://'.length);
  const slash = rest.indexOf('/');
  const host = rest.slice(0, slash);
  let path = rest.slice(slash);
  const cut = path.search(/[?#]/);
  if (cut >= 0) path = path.slice(0, cut);
  const segs = path.split('/').filter((s) => s !== '');
  let kind: IssueLinkKind = 'url';
  let repo = '';
  let ref = '';
  const repoOf = (n: number): string => {
    let r = segs.slice(0, n);
    if (r.length > 0 && r[r.length - 1] === '-') r = r.slice(0, -1);
    if (r.includes('-') || r.length < 2) return '';
    return r.join('/');
  };
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (COMMIT_SEGS.has(s) && i + 2 === segs.length && reLinkSHA.test(segs[i + 1])) {
      const r = repoOf(i);
      if (r !== '') [kind, repo, ref] = ['commit', r, segs[i + 1].slice(0, 7).toLowerCase()];
    } else if (PR_SEGS.has(s) && (i + 2 === segs.length || i + 3 === segs.length) && reLinkNumber.test(segs[i + 1])) {
      const r = repoOf(i);
      if (r !== '') [kind, repo, ref] = ['pr', r, '#' + segs[i + 1]];
    }
    if (kind !== 'url') break;
  }
  if (kind === 'url' && segs.length >= 2) {
    const last = segs[segs.length - 1];
    if (last.endsWith('.git') && last.length > 4) {
      segs[segs.length - 1] = last.slice(0, -4);
      const r = repoOf(segs.length);
      if (r !== '') [kind, repo] = ['repo', r];
    }
  }
  let label: string;
  if (title !== '') label = title;
  else if (kind === 'commit') label = repo + '@' + ref;
  else if (kind === 'pr') label = repo + ref;
  else if (kind === 'repo') label = repo;
  else label = host + (path.endsWith('/') ? path.slice(0, -1) : path);
  return { url: u, kind, host, ...(repo ? { repo } : {}), ...(ref ? { ref } : {}), ...(title ? { title } : {}), label };
}

/** The stored list: absent → empty, a lone string → one item, a list → its items. A map (or any other value) is unreadable. */
export function linkItems(v: unknown): unknown[] | null {
  if (v == null) return [];
  if (typeof v === 'string') return trimSpace(v) === '' ? [] : [v];
  if (Array.isArray(v)) return [...v];
  return null;
}

/** One stored item as the issue panel shows it: the view, or the raw text of an item that breaks a rule. */
export type IssueLinkRow = { item: string; link: IssueLink } | { item: string; link: null };

/** Every item of an issue's `links`, in order, each with its view or null (inert text). Non-strings are skipped. */
export function issueLinkRows(v: unknown): IssueLinkRow[] {
  const out: IssueLinkRow[] = [];
  for (const it of linkItems(v) ?? []) {
    if (typeof it !== 'string') continue;
    out.push({ item: it, link: issueLinkOf(it) });
  }
  return out;
}

/** The views of the valid items, in order. */
export function issueLinks(v: unknown): IssueLink[] {
  return issueLinkRows(v).flatMap((r) => (r.link ? [r.link] : []));
}

function linkErr(reason: IssueLinkError | 'issue_links_op', message: string): OpError {
  return errf(ErrInvalidArgs, message, { reason });
}

function linkIssueMeta(text: string, ctx: PlanCtx): unknown[] {
  if (ctx.kind !== '' && ctx.kind !== 'markdown') throw errf(ErrWrongKind, 'issue links live on markdown issue notes');
  const meta = currentMeta(text, ctx) ?? {};
  if (meta.lumi !== 'issue') throw linkErr('not_issue', 'the note is not an issue (lumi: issue)');
  const items = linkItems(meta[IssueLinksKey]);
  if (!items) throw linkErr('links_unreadable', 'links is not a list');
  return items;
}

function linkPatch(items: unknown[]): MetaPatch {
  if (items.length === 0) return { unset: [IssueLinksKey] };
  const s = renderMetaKey(IssueLinksKey, items, '\n');
  if (s == null || utf8Len(s) > 4096) throw linkErr('too_large', 'links exceed 4 KB');
  const p: MetaPatch = { set: { [IssueLinksKey]: items } };
  validateMetaPatch(p);
  return p;
}

/**
 * issue.link.add {url, title?}. Idempotent by the canonical URL: a link already there keeps its place; `title`
 * replaces its title ("" clears it, absent keeps it). A new link goes last. Result {link, index, outcome, count}.
 */
export function planIssueLinkAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['url', 'title']);
  const urlArg = argStr(a, 'url');
  const titleArg = argStrPtr(a, 'title');
  const c = canonicalLinkURL(urlArg);
  if (c.reason !== '') throw linkErr(c.reason, `url refused: ${c.reason}`);
  const u = c.url;
  let title = '';
  if (titleArg !== undefined) {
    title = trimSpace(titleArg);
    if (title !== '' && linkTitleReason(title) !== '') throw linkErr('title_invalid', 'title refused');
  }
  let items = linkIssueMeta(text, ctx);
  let idx = -1;
  let cur: IssueLink | null = null;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (typeof it !== 'string') continue;
    const l = issueLinkOf(it);
    if (l && l.url === u) {
      idx = i;
      cur = l;
      break;
    }
  }
  let outcome = 'added';
  if (idx >= 0 && cur && (titleArg === undefined || title === (cur.title ?? ''))) {
    return { edits: [], result: { link: cur, index: idx, outcome: 'unchanged', count: items.length } };
  } else if (idx >= 0) {
    outcome = 'retitled';
    items[idx] = renderLinkItem(u, title);
  } else {
    if (items.length >= IssueLinksMax) throw linkErr('too_many', `an issue holds at most ${IssueLinksMax} links`);
    idx = items.length;
    items = [...items, renderLinkItem(u, title)];
  }
  const p = linkPatch(items);
  const plan: Plan = { edits: [], result: { link: classifyLink(u, title), index: idx, outcome, count: items.length } };
  withMeta(text, ctx, plan, p);
  return plan;
}

/**
 * issue.link.remove {url}. Removes every item whose URL is the argument's canonical form, or whose URL part is the
 * argument exactly (so a hand-written item that breaks the rules can still be removed). Missing: no edits, removed 0.
 * The last one unsets the key. Result {removed, count}.
 */
export function planIssueLinkRemove(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['url']);
  const want = trimSpace(argStr(a, 'url'));
  if (want === '' || utf8Len(want) > 2 * IssueLinkURLMax) throw linkErr('url_malformed', 'url is required');
  const canon = canonicalLinkURL(want).url;
  const items = linkIssueMeta(text, ctx);
  const kept: unknown[] = [];
  let removed = 0;
  for (const it of items) {
    if (typeof it === 'string') {
      const part = splitLinkItem(trimSpace(it))?.url ?? '';
      const l = issueLinkOf(it);
      if (part === want || (canon !== '' && l && l.url === canon)) {
        removed++;
        continue;
      }
    }
    kept.push(it);
  }
  const result = { removed, count: kept.length };
  if (removed === 0) return { edits: [], result };
  const p = linkPatch(kept);
  const plan: Plan = { edits: [], result };
  withMeta(text, ctx, plan, p);
  return plan;
}

/**
 * (1.12.0, SPEC-PROJECTS §3.4) On an issue, `links` is written only by issue.link.add / issue.link.remove, which
 * validate each URL; note.meta.set may unset it but not set it (invalid_args, reason issue_links_op). On any other
 * note `links` stays a user property.
 */
export function checkIssueLinks(text: string, ctx: PlanCtx, p: MetaPatch): void {
  const set = p.set;
  if (!set || !Object.prototype.hasOwnProperty.call(set, IssueLinksKey)) return;
  let lumi = currentMeta(text, ctx)?.lumi;
  if (typeof set.lumi === 'string') lumi = set.lumi;
  if (lumi !== 'issue') return;
  throw linkErr('issue_links_op', "an issue's links are written by issue.link.add / issue.link.remove");
}
