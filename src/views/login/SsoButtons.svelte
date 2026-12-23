<script lang="ts">
  // "Entrar com …" (SPEC-ENTERPRISE §9.3): one button per enabled
  // identity provider of the typed server. Lazy chunk of the login view.
  // Servers without SSO answer 404 → no providers → nothing renders, so
  // the login view looks as before.
  import { onDestroy, tick } from 'svelte';
  import { lazyComponent } from '../vault/lazy.svelte.ts';
  import { normalizeServerUrl } from '../../lib/serverurl.ts';
  import { ssoProviders } from '../../lib/auth-second.ts';
  import type { ProbeResult } from '../../lib/auth.svelte.ts';
  import type { SsoProvider } from '../../lib/types.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import ts from '../../lib/i18n/catalog/sso.ts';
  import ProviderMark from './ProviderMark.svelte';
  import SsoWaiting from './SsoWaiting.svelte';
  import { ssoNotice } from '../../lib/sso-notice.svelte.ts';
  const OrgSignIn = lazyComponent(() => import('./OrgSignIn.svelte'));

  interface Props {
    server: string;
    remember: boolean;
    disabled?: boolean;
    /** The server says `sso_find: true` (several organizations). */
    find?: boolean;
    /** The login view's probe (mixed content, duplicates, normalised URL). */
    probe: () => Promise<ProbeResult>;
    onbusy?: (b: boolean) => void;
  }
  const { server, remember, disabled = false, find = false, probe, onbusy }: Props = $props();

  let providers = $state<SsoProvider[]>([]);
  let loadedFor = $state.raw('');
  /** The server that said it finds, and then answered 404. */
  let off = $state('');
  let box = $state<HTMLElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const input = server.trim();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void load(input), 350);
  });
  // The person went on: by password, or by a provider again.
  $effect(() => {
    if (disabled) ssoNotice.waiting = false;
  });
  let alive = true;
  onDestroy(() => {
    alive = false;
    if (timer) clearTimeout(timer);
  });

  async function load(input: string): Promise<void> {
    let url: string;
    try {
      url = normalizeServerUrl(input);
    } catch {
      providers = [];
      loadedFor = '';
      return;
    }
    if (url === loadedFor) return;
    loadedFor = url;
    const list = await ssoProviders(url);
    if (loadedFor === url) providers = list;
  }

  /** No lookup there any more: its public list is whole, read it again. */
  async function lookupOff(): Promise<void> {
    const url = loadedFor;
    const held = !!box?.contains(document.activeElement);
    off = url;
    loadedFor = '';
    await load(url);
    await tick();
    if (held && document.activeElement === document.body) (box?.querySelector('button') ?? document.getElementById('lumi-username'))?.focus();
  }

  /** `name`: a provider off the public list, remembered once it was used. */
  async function start(p: Pick<SsoProvider, 'id'>, name?: string): Promise<void> {
    const keep = remember; // as it was at the click
    onbusy?.(true);
    try {
      const pr = await probe();
      const sso = await import('../../lib/sso.ts');
      if (!pr.ok || !alive) return;
      await sso.startSso({ serverUrl: pr.serverUrl, provider: p.id, remember: keep, publicKey: pr.info?.public_key ?? null, ...(name ? { name } : {}) });
    } finally {
      onbusy?.(false);
    }
  }
</script>

{#if ssoNotice.waiting}<SsoWaiting />{/if}
{#if providers.length > 0 || (find && loadedFor && OrgSignIn.current)}
  <div class="sso" data-testid="sso-providers" bind:this={box}>
    <span class="sso-or" aria-hidden="true">{ts.sso.or}</span>
    {#each providers as p (p.id)}
      <button class="ui-btn sso-btn" type="button" {disabled} onclick={() => void start(p)} data-provider={p.slug}>
        <ProviderMark of={p} />{fmt(ts.sso.with, { name: p.display_name })}
      </button>
    {/each}
    {#if find && loadedFor && OrgSignIn.current}
      {#if off && off === loadedFor}
        {#if providers.length === 0}<p class="none" role="alert">{ts.org.none}</p>{/if}
      {:else}
        <OrgSignIn.current server={loadedFor} {disabled} onstart={(p) => start(p, p.display_name)} onoff={() => void lookupOff()} />
      {/if}
    {/if}
  </div>
{/if}

<style>
  .sso { display: flex; flex-direction: column; gap: var(--sp-2); }
  .sso-or { align-self: center; color: var(--ink-3); font-size: var(--text-xs); }
  .none { margin: 0; color: var(--ink-2); font-size: var(--text-sm); }
  .sso-btn { width: 100%; justify-content: center; gap: 10px; }
</style>
