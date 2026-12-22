// lumi-ops/1 planners, TypeScript port of the Go reference planners in
// lumi-spec `go/ops` (docs/SPEC-OPS.md). Pure and deterministic: a
// planner reads a note's text plus typed args and returns the minimal
// ranged edits, their inverse and a typed result. The shared vectors in
// lumi-spec `ops/vectors` hold Go, TS and Swift to the same bytes.
//
// Offsets. Go works on byte offsets and converts to UTF-16 at the wire;
// this port works on JS strings, whose indices already are UTF-16 code
// units (the wire and Yjs unit). Everything that is byte-sensitive in Go
// is reproduced explicitly: the FNV-1a address hash runs over UTF-8
// bytes, the 4 KB meta limit counts UTF-8 bytes, Go's ASCII-only `\s`
// and Unicode `strings.TrimSpace` / `strings.Fields` have helpers here,
// and sorting follows Go's byte order (code point order).
//
// Failures are thrown as `OpError` and caught by `runOp` / `runMulti`.

import { statusSetOf, type StatusSet, type TaskStatus } from '@lumi/lfm/status';

/** Error codes (SPEC-OPS §6). */
export const ErrInvalidArgs = 'invalid_args';
export const ErrWrongKind = 'wrong_kind';
export const ErrStaleAddress = 'stale_address';
export const ErrAmbiguous = 'ambiguous';
export const ErrUnparseable = 'unparseable';
export const ErrNotFound = 'not_found';
export const ErrConflict = 'conflict';
export const ErrUnknownOp = 'unknown_op';
export const ErrImmutable = 'immutable_key';
export const ErrUnsupportedModel = 'unsupported_model';

/** pt-BR message per code: the executor's wording (server
 *  internal/notes/ops_types.go opMessagePT), so local and headless
 *  failures read the same. Never parsed. */
export function messagePt(code: string): string {
  switch (code) {
    case ErrInvalidArgs:
      return 'Argumentos inválidos para a operação.';
    case ErrImmutable:
      return 'Esta chave do cabeçalho não pode ser alterada.';
    case ErrWrongKind:
      return 'Esta operação não se aplica a este tipo de nota.';
    case ErrUnknownOp:
      return 'Operação desconhecida.';
    case ErrUnsupportedModel:
      return 'Este livro usa o modelo de projetos 2 (ou esta operação é do modelo 2).';
    case ErrStaleAddress:
      return 'O alvo mudou desde a última leitura. Leia de novo.';
    case ErrAmbiguous:
      return 'O endereço aponta para mais de um alvo. Leia de novo.';
    case ErrConflict:
      return 'Já existe algo com esse nome ou caminho.';
    case ErrUnparseable:
      return 'Não foi possível interpretar o conteúdo desta nota.';
    case ErrNotFound:
      return 'Nota não encontrada.';
    case 'lineage_changed':
      return 'A nota foi recriada desde a última leitura.';
    case 'forbidden':
      return 'Você não tem permissão para esta operação.';
    case 'mirror_read_only':
      return 'Este livro é um espelho somente leitura.';
    case 'sealed_client_only':
      return 'Livro selado: faça a operação no aplicativo.';
    case 'needs_confirmation':
      return 'Esta operação precisa de confirmação.';
    case 'idempotency_mismatch':
      return 'Esta chave de idempotência já foi usada com outro pedido.';
    case 'rate_limited':
      return 'Muitas operações seguidas. Tente de novo em instantes.';
  }
  return 'Erro interno.';
}

/** A planner failure. A failed plan never yields edits. */
export class OpError extends Error {
  readonly code: string;
  readonly message_pt: string;
  details?: Record<string, unknown>;
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.message_pt = messagePt(code);
    if (details) this.details = details;
  }
}

export function errf(code: string, message: string, details?: Record<string, unknown>): OpError {
  return new OpError(code, message, details);
}

export const FrontmatterExternal = 'external';
export const FrontmatterInline = 'inline';

/** The planning context (SPEC-OPS §4.2), as the vectors and the
 *  executor spell it. */
export interface Ctx {
  kind?: string;
  frontmatter?: string;
  meta?: Record<string, unknown> | null;
  today?: string;
  seed?: string;
  stamp?: boolean | null;
  path?: string;
  /** How planners write links (card.promote): markdown (default) | wiki. */
  link_style?: string;
  /** The book's daily-note setting (daily.open, agenda.read; SPEC-DATES §5). */
  daily?: { folder?: string; format?: string; template?: string } | null;
  /** SPEC-TEMPLATES: the wall clock in the book's zone, `YYYY-MM-DDTHH:MM[:SS]`. */
  now?: string;
  /** The book's name ({{book}}). */
  book?: string;
  /** The book setting `templates` (absent = folder "Modelos"). */
  templates?: { folder?: string } | null;
  /** The book's folder rules (SPEC-TEMPLATES §3). */
  rules?: CtxRule[] | null;
  /** The template a single-note op names (template.insert), read by the runner. */
  template?: CtxTemplate | null;
  /** The book's task-status registry (SPEC-PROJECTS §2); empty = defaults. */
  task_statuses?: TaskStatus[] | null;
  /** Projects v2 (SPEC-PROJECTS-V2): the book's configuration, registries and the signed-in user. */
  projects?: ProjectsConfig | null;
  issue_statuses?: IssueStatus[] | null;
  issue_types?: IssueType[] | null;
  me?: string;
  neighbors?: { before_rank?: string; after_rank?: string } | null;
  /** The book timezone (IANA; empty or invalid = America/Sao_Paulo): it
   *  resolves an instant in `now` (Z / ±hh:mm) to the book's wall clock. */
  tz?: string;
  /** Quadro vivo (SPEC-QUADRO-VIVO §14): the session's username (comment.*
   *  writes it, never from args), whether the origin is an agent, the
   *  book's issues.flow_policy (planners enforce only block), the issue's
   *  resolved follow rule (null = the book default, false = off),
   *  issues.trail (null = on) and comments.heading. */
  author?: string;
  agent?: boolean;
  flow_policy?: string;
  follow?: FollowRule | false | null;
  trail?: boolean | null;
  /** The note.move calls with relink own that already ran in the same
   *  request, in order (§7.8). */
  moved?: NoteMove[];
  comments_heading?: string;
}

/** A follow rule (SPEC-QUADRO-VIVO §8): the target of each trigger (null
 *  or absent disables it). */
export interface FollowRule {
  started?: string | null;
  all_done?: string | null;
  reopened?: string | null;
}

export interface ProjectsConfig {
  model?: number;
  folders?: { projects?: string; issues?: string; cycles?: string; releases?: string } | null;
  overview?: boolean;
  prefix?: string;
  seq?: number;
}

export interface IssueStatus {
  id: string;
  name: string;
  category: string;
  default?: boolean;
  icon?: string;
  tone?: string;
  /** Flow keys (SPEC-QUADRO-VIVO §2.1): the column (0–11) and the
   *  transitions from this entry (absent = none declared; [] = none). */
  step?: number;
  to?: string[];
}

export interface IssueType {
  id: string;
  name: string;
  level: number;
  default?: boolean;
  icon?: string;
  tone?: string;
}

/** One move of a note, as note.move's result names it. */
export interface NoteMove {
  from: string;
  to: string;
}

/** A folder rule as ctx carries it (template-render.ts FolderRule). */
export interface CtxRule {
  folder: string;
  template?: string;
  name?: string;
  kind?: string;
  promote_target?: boolean;
}

/** ctx.template: the note template.insert names. */
export interface CtxTemplate {
  path: string;
  text: string;
  kind?: string;
  meta?: Record<string, unknown> | null;
}

/** readFrontmatter (meta.ts registers it: meta.ts imports this module). */
let frontmatterReader: ((t: string) => Record<string, unknown> | null) | null = null;

export function registerFrontmatterReader(f: (t: string) => Record<string, unknown> | null): void {
  frontmatterReader = f;
}

/** Ctx plus the id counter of one plan (Go's unexported `idn`). */
export class PlanCtx {
  kind: string;
  frontmatter: string;
  meta: Record<string, unknown> | null;
  todayArg: string;
  seed: string;
  stampArg: boolean | null;
  path: string;
  linkStyle: string;
  dailyArg: { folder?: string; format?: string; template?: string } | null;
  taskStatuses: TaskStatus[] | null;
  now: string;
  book: string;
  templatesArg: { folder?: string } | null;
  rules: CtxRule[];
  template: CtxTemplate | null;
  projects: ProjectsConfig | null;
  issueStatuses: IssueStatus[];
  issueTypes: IssueType[];
  me: string;
  neighbors: { before_rank?: string; after_rank?: string } | null;
  tz: string;
  author: string;
  agent: boolean;
  flowPolicy: string;
  follow: FollowRule | false | null;
  trail: boolean | null;
  commentsHeading: string;
  moved: NoteMove[];
  idn = 0;
  /** The note's whole text in inline mode (its frontmatter is what meta
   *  is in external mode, for stamp). */
  text = '';

  constructor(c: Ctx = {}) {
    this.kind = c.kind ?? '';
    this.frontmatter = c.frontmatter ?? '';
    this.meta = c.meta ?? null;
    this.todayArg = c.today ?? '';
    this.seed = c.seed ?? '';
    this.stampArg = c.stamp ?? null;
    this.path = c.path ?? '';
    this.linkStyle = c.link_style ?? '';
    this.dailyArg = c.daily ?? null;
    this.taskStatuses = c.task_statuses ?? null;
    this.now = c.now ?? '';
    this.book = c.book ?? '';
    this.templatesArg = c.templates ?? null;
    this.rules = c.rules ?? [];
    this.template = c.template ?? null;
    this.projects = c.projects ?? null;
    this.issueStatuses = c.issue_statuses ?? [];
    this.issueTypes = c.issue_types ?? [];
    this.me = c.me ?? '';
    this.neighbors = c.neighbors ?? null;
    this.tz = c.tz ?? '';
    this.author = c.author ?? '';
    this.agent = c.agent ?? false;
    this.flowPolicy = c.flow_policy ?? '';
    this.follow = c.follow ?? null;
    this.trail = c.trail ?? null;
    this.commentsHeading = c.comments_heading ?? '';
    this.moved = c.moved ?? [];
  }

  /** The registry of the planning context (Go ctx.statuses()). */
  statuses(): StatusSet {
    return statusSetOf(this.taskStatuses);
  }

  /** The templates folder (default Modelos). */
  templatesFolder(): string {
    const f = trimSpace(this.templatesArg?.folder ?? '').replace(/^\/+|\/+$/g, '');
    return f !== '' ? f : 'Modelos';
  }

  /** The daily-note setting with defaults (Go ctx.daily()). */
  daily(): { folder: string; format: string; template?: string } {
    if (!this.dailyArg) return { folder: 'Diário', format: 'YYYY-MM-DD' };
    const d = this.dailyArg;
    return { folder: (d.folder ?? '').replace(/^\/+|\/+$/g, ''), format: d.format || 'YYYY-MM-DD', ...(d.template ? { template: d.template } : {}) };
  }

  /** A value copy (Go `c := *ctx`), the id counter included. */
  copy(): PlanCtx {
    const c = new PlanCtx();
    Object.assign(c, this);
    return c;
  }

  inline(): boolean {
    return this.frontmatter === FrontmatterInline;
  }

  stamp(): boolean {
    if (this.stampArg != null) return this.stampArg;
    let meta = this.meta;
    if (meta == null && this.inline() && this.text !== '' && frontmatterReader) meta = frontmatterReader(this.text);
    return meta?.lumi === 'sprint';
  }

  /** ctx with stamps on: a recurring item that enters DONE is always
   *  stamped ✅ (SPEC-DATES §3.4), whatever ctx.stamp says. */
  stamped(): PlanCtx {
    if (this.stamp()) return this;
    const c = this.copy();
    c.stampArg = true;
    return c;
  }

  today(): string {
    if (this.todayArg) return this.todayArg;
    const m = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}/.exec(this.now);
    if (m && isoDate(m[1])) return m[1];
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  /** The next deterministic 6-char base-36 `^id` (SPEC-OPS §4.2). */
  nextBlockID(): string {
    this.idn++;
    let h = fnv1a32(this.seed + '#' + this.idn);
    let out = '';
    for (let i = 0; i < 6; i++) {
      out = BASE36[h % 36] + out;
      h = Math.floor(h / 36);
    }
    return out;
  }

  /** The next deterministic 16-hex canvas id. */
  nextCanvasID(): string {
    this.idn++;
    const n = String(this.idn);
    return hex8(fnv1a32(this.seed + '#' + n)) + hex8(fnv1a32(this.seed + '@' + n));
  }
}

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

export function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

// ---- hashing ------------------------------------------------------------------

/** 32-bit FNV-1a over the UTF-8 bytes of `s` (lone surrogates hash as
 *  U+FFFD, as Go strings and TextEncoder would carry them). */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  const byte = (b: number) => {
    h ^= b;
    h = Math.imul(h, 16777619) >>> 0;
  };
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) {
      byte(c);
      continue;
    }
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      } else c = 0xfffd;
    } else if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x800) {
      byte(0xc0 | (c >> 6));
      byte(0x80 | (c & 0x3f));
    } else if (c < 0x10000) {
      byte(0xe0 | (c >> 12));
      byte(0x80 | ((c >> 6) & 0x3f));
      byte(0x80 | (c & 0x3f));
    } else {
      byte(0xf0 | (c >> 18));
      byte(0x80 | ((c >> 12) & 0x3f));
      byte(0x80 | ((c >> 6) & 0x3f));
      byte(0x80 | (c & 0x3f));
    }
  }
  return h >>> 0;
}

export function hex8(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

/** The address hash: FNV-1a 32 as 8 lowercase hex digits. */
export function hash(s: string): string {
  return hex8(fnv1a32(s));
}

/** UTF-8 byte length. */
export function utf8Len(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** The n-th (1-based) `^id` a plan with this seed generates. */
export function blockID(seed: string, n: number): string {
  const c = new PlanCtx({ seed });
  c.idn = n - 1;
  return c.nextBlockID();
}

/** The n-th (1-based) canvas id a plan with this seed generates. */
export function canvasID(seed: string, n: number): string {
  const c = new PlanCtx({ seed });
  c.idn = n - 1;
  return c.nextCanvasID();
}

// ---- Go string helpers -----------------------------------------------------------

/** unicode.IsSpace (Go): what strings.TrimSpace / Fields trim. */
export function isGoSpace(c: number): boolean {
  switch (c) {
    case 0x09:
    case 0x0a:
    case 0x0b:
    case 0x0c:
    case 0x0d:
    case 0x20:
    case 0x85:
    case 0xa0:
    case 0x1680:
    case 0x2028:
    case 0x2029:
    case 0x202f:
    case 0x205f:
    case 0x3000:
      return true;
  }
  return c >= 0x2000 && c <= 0x200a;
}

/** strings.TrimSpace. */
export function trimSpace(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && isGoSpace(s.charCodeAt(a))) a++;
  while (b > a && isGoSpace(s.charCodeAt(b - 1))) b--;
  return a === 0 && b === s.length ? s : s.slice(a, b);
}

/** strings.Fields. */
export function fields(s: string): string[] {
  const out: string[] = [];
  let start = -1;
  for (let i = 0; i <= s.length; i++) {
    const sp = i === s.length || isGoSpace(s.charCodeAt(i));
    if (sp) {
      if (start >= 0) out.push(s.slice(start, i));
      start = -1;
    } else if (start < 0) start = i;
  }
  return out;
}

/** strings.TrimRight(s, cutset). */
export function trimRight(s: string, cutset: string): string {
  let b = s.length;
  while (b > 0 && cutset.includes(s[b - 1])) b--;
  return s.slice(0, b);
}

/** strings.TrimLeft(s, cutset). */
export function trimLeft(s: string, cutset: string): string {
  let a = 0;
  while (a < s.length && cutset.includes(s[a])) a++;
  return s.slice(a);
}

/** strings.Trim(s, cutset). */
export function trimSet(s: string, cutset: string): string {
  return trimLeft(trimRight(s, cutset), cutset);
}

/** Go's sort.Strings order (UTF-8 bytes = code point order). */
export function goCompare(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x === y) continue;
    // Surrogates (non-BMP) sort above every BMP unit in code point order.
    const sx = x >= 0xd800 && x <= 0xdfff;
    const sy = y >= 0xd800 && y <= 0xdfff;
    if (sx !== sy) return sx ? 1 : -1;
    return x < y ? -1 : 1;
  }
  return a.length - b.length;
}

export function goSort(xs: string[]): string[] {
  return xs.sort(goCompare);
}

/** Collapse line breaks to spaces and trim (titles, card first lines). */
export function oneLine(s: string): string {
  return trimSpace(s.replace(/\r\n|\r|\n/g, ' '));
}

/** The line containing offset i: [start, cEnd) and the next line's start. */
export function lineAt(t: string, i: number): { start: number; cEnd: number; next: number } {
  const start = i === 0 ? 0 : t.lastIndexOf('\n', i - 1) + 1;
  const nl = t.indexOf('\n', i);
  const next = nl < 0 ? t.length : nl + 1;
  let cEnd = next;
  if (cEnd > start && t.charCodeAt(cEnd - 1) === 10) cEnd--;
  if (cEnd > start && t.charCodeAt(cEnd - 1) === 13) cEnd--;
  return { start, cEnd, next };
}

export function eolOf(t: string): string {
  return t.includes('\r\n') ? '\r\n' : '\n';
}

/** time.Parse("2006-01-02", s) succeeds. */
export function isoDate(s: string): boolean {
  return parseISODate(s) != null;
}

/** A YYYY-MM-DD date as a UTC epoch day (ms), or null. */
export function parseISODate(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return null;
  const t = Date.UTC(y, mo - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return t;
}

export function formatISODate(t: number): string {
  const d = new Date(t);
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export const DAY_MS = 86_400_000;

/** JSON.stringify of a string with Go's json.Marshal escaping (`<`,
 *  `>`, `&`, U+2028 and U+2029 as \u escapes): YAML strings rendered by
 *  the Go planner go through it. */
const GO_JSON_ESC = new RegExp('[<>&' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');

export function goJSONString(s: string): string {
  return JSON.stringify(s).replace(GO_JSON_ESC, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** Go's json.Marshal of a map key (strings only here). */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ---- lines ----------------------------------------------------------------------

/** One line: [start, cEnd) is the content (CR stripped), `end` is after the LF. */
export interface KLine {
  start: number;
  cEnd: number;
  end: number;
  s: string;
}

export function splitLinesK(text: string): KLine[] {
  const out: KLine[] = [];
  let i = 0;
  while (i < text.length) {
    const nl = text.indexOf('\n', i);
    let end = text.length;
    let cEnd = text.length;
    if (nl >= 0) {
      end = nl + 1;
      cEnd = nl;
    }
    if (cEnd > i && text.charCodeAt(cEnd - 1) === 13) cEnd--;
    out.push({ start: i, cEnd, end, s: text.slice(i, cEnd) });
    i = end;
  }
  return out;
}

// ---- args decoding (Go json.Decoder with DisallowUnknownFields) -----------------

/** The args object; unknown keys fail like Go's DisallowUnknownFields. */
export function argsObj(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (raw == null) return {};
  if (!isRecord(raw)) throw errf(ErrInvalidArgs, 'args: not an object');
  for (const k of Object.keys(raw)) {
    if (!keys.includes(k)) throw errf(ErrInvalidArgs, `args: unknown field "${k}"`);
  }
  return raw;
}

function badType(k: string, want: string): OpError {
  return errf(ErrInvalidArgs, `args: ${k} must be ${want}`);
}

/** A string field (Go zero value "" when absent or null). */
export function argStr(a: Record<string, unknown>, k: string): string {
  const v = a[k];
  if (v == null) return '';
  if (typeof v !== 'string') throw badType(k, 'a string');
  return v;
}

/** A *string field (undefined when absent or null). */
export function argStrPtr(a: Record<string, unknown>, k: string): string | undefined {
  const v = a[k];
  if (v == null) return undefined;
  if (typeof v !== 'string') throw badType(k, 'a string');
  return v;
}

export function argBool(a: Record<string, unknown>, k: string): boolean {
  const v = a[k];
  if (v == null) return false;
  if (typeof v !== 'boolean') throw badType(k, 'a boolean');
  return v;
}

export function argBoolPtr(a: Record<string, unknown>, k: string): boolean | undefined {
  const v = a[k];
  if (v == null) return undefined;
  if (typeof v !== 'boolean') throw badType(k, 'a boolean');
  return v;
}

/** An int field (a non-integer number fails, like Go's int decode). */
export function argIntPtr(a: Record<string, unknown>, k: string): number | undefined {
  const v = a[k];
  if (v == null) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v)) throw badType(k, 'an integer');
  return v;
}

export function argInt(a: Record<string, unknown>, k: string): number {
  return argIntPtr(a, k) ?? 0;
}

export function argNumPtr(a: Record<string, unknown>, k: string): number | undefined {
  const v = a[k];
  if (v == null) return undefined;
  if (typeof v !== 'number') throw badType(k, 'a number');
  return v;
}

export function argStrList(a: Record<string, unknown>, k: string): string[] {
  const v = a[k];
  if (v == null) return [];
  if (!Array.isArray(v)) throw badType(k, 'a list');
  return v.map((x) => {
    if (x == null) return '';
    if (typeof x !== 'string') throw badType(k, 'a list of strings');
    return x;
  });
}

export function argObj(a: Record<string, unknown>, k: string): Record<string, unknown> | undefined {
  const v = a[k];
  if (v == null) return undefined;
  if (!isRecord(v)) throw badType(k, 'an object');
  return v;
}

/** A YYYY-MM-DD date moved by n days ('' when invalid). */
export function addDaysISO(date: string, n: number): string {
  const t = parseISODate(date);
  return t == null ? '' : formatISODate(t + n * DAY_MS);
}
