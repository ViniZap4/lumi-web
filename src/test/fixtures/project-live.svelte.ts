// A project's view for lib/projects2/live.svelte.test.ts: rows in two columns,
// drawn as the board draws them.
import type { ProjectSource } from '../../lib/projects2/live.svelte.ts';
import type { Row, ViewId } from '../../lib/projects2/types.ts';

/** Who the book is bound to. */
export const account = $state({ now: 'u1', read: 0 });

export class Src implements ProjectSource {
  noteID = 'p1';
  notePath = $state('P/Site.md');
  which = $state<ViewId>('board');
  on = $state.raw<{ path: string; edit: boolean } | null>(null);
  private items = $state.raw<Row[]>([]);
  private readonly el = document.createElement('div');
  private readonly cols = $derived(new Map(['todo', 'doing'].map((id) => [id, this.items.filter((r) => r.status === id).map((r) => r.path)])));

  constructor(
    readonly vaultID: string,
    rows: Row[],
  ) {
    document.body.append(this.el);
    this.list = rows;
  }
  set list(rows: Row[]) {
    this.items = rows;
    this.el.replaceChildren();
    for (const [id, paths] of this.cols) {
      const stage = document.createElement('section');
      stage.dataset.stage = id;
      const cards = document.createElement('div');
      cards.className = 'fb-cards';
      for (const p of paths) {
        const c = document.createElement('div');
        c.dataset.card = c.dataset.path = p;
        cards.append(c);
      }
      stage.append(cards);
      this.el.append(stage);
    }
  }
  root = () => this.el;
  view = () => this.which;
  issue = () => this.on;
  rows = () => this.items;
  noteIdOf = (path: string) => 'id:' + path;
  columns = () => this.cols;
}
