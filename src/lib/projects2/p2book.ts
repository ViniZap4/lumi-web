// The book's projects model and registries (SPEC-PROJECTS-V2 §9, §4):
// `GET /api/vaults/:vault/settings` carries `projects.model`, `issue_statuses`
// and `issue_types` on a P1 server. A server that does not know them (or an
// unreadable answer offline) reads as model 1, or as the last model seen on
// this device, so a v2 book stays v2 offline. Lazy chunk only.

import { books } from '../books.svelte.ts';
import { getBookSettings, type BookSettings } from '../dates/settings-api.ts';
import { newIssueRegistry, type IssueLabel, type IssueRegistry } from '../ops/projects2-parse.ts';
import type { IssueStatus, IssueType } from '../ops/core.ts';

export interface BookModel {
  model: 1 | 2;
  overview: boolean;
  prefix: string;
  /** The book's project folders (hidden in the explorer, §3.5). */
  folders: string[];
  reg: IssueRegistry;
  statuses: IssueStatus[];
  types: IssueType[];
  /** The settings could not be read: `model` is the last one seen. */
  stale: boolean;
  /** `issues.flow_policy` (SPEC-QUADRO-VIVO §2.1): free | confirm | block. */
  flowPolicy: 'free' | 'confirm' | 'block';
  /** `comments.heading` (§10.1). */
  commentsHeading: string;
}

type Wire = BookSettings & {
  projects?: { model?: number; overview?: boolean; prefix?: string; folders?: { issues?: string; cycles?: string; releases?: string } };
  issues?: { prefix?: string; labels?: IssueLabel[]; flow_policy?: string };
  comments?: { heading?: string };
  issue_statuses?: IssueStatus[];
  issue_types?: IssueType[];
};

const KEY = 'lumi.p2.model:';

function policyOf(v: unknown): 'free' | 'confirm' | 'block' {
  return v === 'confirm' || v === 'block' ? v : 'free';
}
const cache = new Map<string, Promise<BookModel>>();

/** The last model seen for the book on this device (sync; the pane history reads it). */
export function lastModel(vaultID: string): 1 | 2 {
  try {
    return localStorage.getItem(KEY + vaultID) === '2' ? 2 : 1;
  } catch {
    return 1;
  }
}

export function modelOf(w: Wire | null, vaultID: string, stale = false): BookModel {
  const model: 1 | 2 = w ? (w.projects?.model === 2 ? 2 : 1) : lastModel(vaultID);
  let r = newIssueRegistry(w?.issue_statuses, w?.issue_types, w?.issues?.labels);
  // A bad `issues.labels` only loses the tags' colours, never the registries.
  if (!('reg' in r)) r = newIssueRegistry(w?.issue_statuses, w?.issue_types);
  const reg = 'reg' in r ? r.reg : (newIssueRegistry(null, null) as { reg: IssueRegistry }).reg;
  const f = w?.projects?.folders;
  if (w && !stale) {
    try {
      localStorage.setItem(KEY + vaultID, String(model));
    } catch {
      /* private mode */
    }
  }
  return { model, overview: !!w?.projects?.overview, prefix: w?.issues?.prefix || w?.projects?.prefix || 'ISS', folders: [f?.issues || 'Issues', f?.cycles || 'Ciclos', f?.releases || 'Releases'], reg, statuses: reg.statuses, types: reg.types, stale, flowPolicy: policyOf(w?.issues?.flow_policy), commentsHeading: w?.comments?.heading || 'Comentários' };
}

/** The book's model, read once per vault (`fresh` re-reads). */
export function loadBookModel(vaultID: string, fresh = false): Promise<BookModel> {
  if (!fresh) {
    const c = cache.get(vaultID);
    if (c) return c;
  }
  const client = books.clientForVault(vaultID);
  const p = client
    ? getBookSettings(client, vaultID).then(
        (w) => modelOf(w as Wire, vaultID),
        () => modelOf(null, vaultID, true),
      )
    : Promise.resolve(modelOf(null, vaultID, true));
  cache.set(vaultID, p);
  return p;
}
