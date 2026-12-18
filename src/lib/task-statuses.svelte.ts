// The open books' task status registries (SPEC-PROJECTS §2.1): read from
// GET /api/vaults/:vault/settings (`task_statuses`), kept per vault, and
// handed to the renderer (markdown.ts) and to local planning
// (ctx.task_statuses). A book without a registry — or a server that does
// not send one — uses the defaults.

import { books } from './books.svelte.ts';
import { setRenderTaskStatuses } from './task-status-current.ts';
import { DEFAULT_TASK_STATUSES, statusSetOf, type StatusSet, type TaskStatus } from '@lumi/lfm/status';
import { getBookSettings } from './dates/settings-api.ts';
import { kinds, type KindSettingsWire } from './kind-index.svelte.ts';

class TaskStatusRegistry {
  /** vault → its registry (null = defaults). */
  byVault = $state.raw<Record<string, TaskStatus[] | null>>({});
  /** vault → the registry is custom. */
  custom = $state.raw<Record<string, boolean>>({});
  /** vault → the book's timezone and `comments.heading` (the same
   *  settings answer; SPEC-DATES, SPEC-QUADRO-VIVO §10.1). */
  prefs = $state.raw<Record<string, { tz: string; heading: string }>>({});
  /** Bumped when the active registry changes (views re-render). */
  rev = $state(0);
  private active: string | null = null;
  private loading = new Map<string, Promise<void>>();

  /** The book's IANA zone ('' until it loads: callers use the default). */
  zone(vaultID: string | null | undefined): string {
    return (vaultID && this.prefs[vaultID]?.tz) || '';
  }

  /** The book's comments heading ('' = the default). */
  heading(vaultID: string | null | undefined): string {
    return (vaultID && this.prefs[vaultID]?.heading) || '';
  }

  /** The registry of a vault (the defaults until it loads). */
  list(vaultID: string | null | undefined): readonly TaskStatus[] {
    return (vaultID && this.byVault[vaultID]) || DEFAULT_TASK_STATUSES;
  }

  set(vaultID: string | null | undefined): StatusSet {
    return statusSetOf(vaultID ? this.byVault[vaultID] : null);
  }

  /** The registry to render `vaultID` with (null = the defaults):
   *  renderBlocks' `taskStatuses` in a cross-book pane. Reactive. */
  forRender(vaultID: string | null | undefined): readonly TaskStatus[] | null {
    return (vaultID && this.byVault[vaultID]) || null;
  }

  /** ctx.task_statuses for local planning (undefined = the defaults). */
  ctx(vaultID: string | null | undefined): TaskStatus[] | undefined {
    return (vaultID && this.byVault[vaultID]) || undefined;
  }

  /** The book now on screen: its registry drives the renderer. */
  activate(vaultID: string | null): void {
    this.active = vaultID;
    this.apply();
    if (vaultID && !(vaultID in this.byVault)) void this.load(vaultID);
  }

  /** Stores a registry (after a load or a PATCH). */
  store(vaultID: string, list: TaskStatus[] | null | undefined, custom?: boolean): void {
    // An effective list equal to the defaults (custom: false) stays null,
    // so plain books keep the shared render cache keys. The server
    // validated the list (ValidateTaskStatuses) before storing it.
    const ok = list && list.length && custom !== false ? list : null;
    this.byVault = { ...this.byVault, [vaultID]: ok };
    this.custom = { ...this.custom, [vaultID]: !!ok };
    if (vaultID === this.active) this.apply();
  }

  load(vaultID: string): Promise<void> {
    const cur = this.loading.get(vaultID);
    if (cur) return cur;
    const client = books.clientForVault(vaultID);
    if (!client) return Promise.resolve();
    const p = getBookSettings(client, vaultID)
      .then((v) => {
        this.store(vaultID, v?.task_statuses ?? null, v?.task_statuses_custom);
        this.prefs = { ...this.prefs, [vaultID]: { tz: v?.timezone ?? '', heading: v?.comments?.heading ?? '' } };
        // The same answer steers kind styles (SPEC-CORES-TIPOS §3: folders, issue types, folder styles).
        kinds.configure(vaultID, v as KindSettingsWire);
      }, () => this.store(vaultID, null, false))
      .finally(() => this.loading.delete(vaultID));
    this.loading.set(vaultID, p);
    return p;
  }

  private apply(): void {
    setRenderTaskStatuses(this.active ? this.byVault[this.active] : null);
    this.rev++;
  }
}

export const taskStatuses = new TaskStatusRegistry();
