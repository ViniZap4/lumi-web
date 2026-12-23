<script lang="ts" module>
  import { accounts } from '../../lib/accounts.svelte.ts';
  import { auth } from '../../lib/auth.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import type { Book } from '../../lib/books-model.ts';
  import { hasCapability } from '../../lib/capabilities.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { SERVER_LOCKED } from '../../lib/fixed-server.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { findPlaces, type Place } from '../../lib/settings/places.ts';
  import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';

  const TABS = Object.keys(tb.modal.tabs).filter((x) => x !== 'integrations');
  const WITH_HOOKS = [...TABS, 'integrations'];
  /** The tab's name without its count. */
  const tabLabel = (tab: string): string => (tb.modal.tabs as Record<string, string>)[tab]!.replace(/\s*\(\{n\}\)/, '');

  /** Integrações shows to who holds webhook.manage: known for the open book,
   *  elsewhere by the seeded role that has it. */
  function hooks(b: Book): boolean {
    const caps = b.vault_id === vaultMembers.loadedVaultID ? vaultMembers.capabilitiesOf(auth.user?.id) : [];
    return caps.length ? hasCapability(caps, 'webhook.manage') : books.info[b.vault_id]?.role === 'Admin';
  }

  /** What the search finds beyond the registry. Books of an account that is
   *  signed out or whose session is over are left out; the account is not. */
  export function find(query: string, list: readonly Book[]): Place[] {
    return findPlaces(
      query,
      accounts.list.map((a) => ({ key: a.key, username: a.username, name: a.display_name, server: SERVER_LOCKED ? '' : serverLabel(a.server_url) })),
      list.filter((b) => accounts.get(books.accountKeyOf(b))?.status === 'ok').map((b) => ({ id: b.id, name: b.name, tabs: hooks(b) ? WITH_HOOKS : TABS })),
      tabLabel,
    );
  }
</script>

<script lang="ts">
  // The search results that are places: each says where it leads and is one
  // button. The screen owns the keyboard and the cursor.
  import { fmt, locale, plural } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/settings.ts';
  import { SECTION_LABELS } from '../../lib/settings/ui.ts';
  import p from '../../lib/i18n/catalog/settingsFind.ts';

  interface Props {
    hits: readonly Place[];
    /** Results cut off the end. */
    more: number;
    /** Index in `hits`; -1 while the cursor is on a setting. */
    cursor: number;
    now: string | null;
    here: string | null;
    parts: (text: string) => [string, string, string];
    /** A click or the focus: the cursor goes to that result. */
    onpoint: (i: number) => void;
    ongo: (h: Place) => void;
  }
  const { hits, more, cursor, now, here, parts, onpoint, ongo }: Props = $props();

  function describe(h: Place): { label: string; sub: string; mark: string; warn?: boolean } | null {
    if (h.entry.startsWith('acct:')) {
      const a = accounts.get(h.entry.slice(5));
      if (!a) return null;
      const warn = a.status === 'needs_login';
      return {
        label: '@' + a.username,
        sub: fmt(warn ? p.expired : p.account, { name: a.display_name || a.username, server: serverLabel(a.server_url) }),
        mark: warn ? t.screen.expired : a.key === now ? t.screen.current : '',
        warn,
      };
    }
    if (!h.entry.startsWith('book:')) return { label: SECTION_LABELS[h.entry]?.[locale() === 'en' ? 'en' : 'pt-BR'] ?? h.entry, sub: h.entry === 'ai' ? p.ai : p.accounts, mark: '' };
    const b = books.list.find((x) => 'book:' + x.id === h.entry);
    if (!b) return null;
    const at = { book: b.name, user: b.account, server: serverLabel(b.server_url) };
    return { label: h.tab ? tabLabel(h.tab) : b.name, sub: fmt(h.tab ? p.tab : p.book, at), mark: b.id === here ? t.screen.open : '' };
  }
  const rows = $derived(hits.map((h, i) => ({ h, i, d: describe(h) })));
  const groups = $derived([
    { id: 'section', label: p.sections, rows: rows.filter((r) => !r.h.entry.includes(':')) },
    { id: 'acct', label: t.screen.accounts, rows: rows.filter((r) => r.h.entry.startsWith('acct:')) },
    { id: 'book', label: p.books, rows: rows.filter((r) => r.h.entry.startsWith('book:')) },
  ]);
</script>

{#each groups as g (g.id)}
  {#if g.rows.length}
    <section class="group" aria-labelledby={`place-${g.id}`} data-places={g.id}>
      <h2 id={`place-${g.id}`}>{g.label}</h2>
      {#each g.rows as { h, i, d } (h.entry + '/' + (h.tab ?? ''))}
        {#if d}
          {@const [pre, hit, post] = parts(d.label)}
          <button type="button" class="srow place" class:cursor={i === cursor} data-place={h.entry + (h.tab ? '/' + h.tab : '')} onfocus={() => onpoint(i)} onclick={() => { onpoint(i); ongo(h); }}>
            <span class="row-text">
              <span class="name">{pre}{#if hit}<mark>{hit}</mark>{/if}{post}</span>
              <span class="row-desc">{d.sub}</span>
            </span>
            {#if d.mark}<span class="mark" class:warn={d.warn}>{d.mark}</span>{/if}
          </button>
        {/if}
      {/each}
    </section>
  {/if}
{/each}
{#if more}<p class="row-desc">{plural(p.more, more)}</p>{/if}

<style>
  .place {
    width: calc(100% + 2 * var(--sp-2));
    border: none;
    background: transparent;
    color: var(--color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .place:hover { background: var(--tint-hover); }
  .name { font-size: var(--text-md); font-weight: 500; overflow-wrap: anywhere; }
  .name mark { background: color-mix(in srgb, var(--color-primary) 28%, transparent); color: inherit; border-radius: 2px; }
</style>
