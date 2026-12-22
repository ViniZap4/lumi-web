<script lang="ts">
  // "Entrar com …" (SPEC-ENTERPRISE §9.3): one button per enabled
  // identity provider of the typed server. Lazy chunk of the login view.
  // Servers without SSO answer 404 → no providers → nothing renders, so
  // the login view looks as before.
  import { onDestroy } from 'svelte';
  import { normalizeServerUrl } from '../../lib/serverurl.ts';
  import { ssoProviders } from '../../lib/auth-second.ts';
  import type { ProbeResult } from '../../lib/auth.svelte.ts';
  import type { SsoProvider } from '../../lib/types.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import ts from '../../lib/i18n/catalog/sso.ts';

  interface Props {
    server: string;
    remember: boolean;
    disabled?: boolean;
    /** The login view's probe (mixed content, duplicates, normalised URL). */
    probe: () => Promise<ProbeResult>;
    onbusy?: (b: boolean) => void;
  }
  const { server, remember, disabled = false, probe, onbusy }: Props = $props();

  let providers = $state<SsoProvider[]>([]);
  let loadedFor = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const input = server.trim();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void load(input), 350);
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

  async function start(p: SsoProvider): Promise<void> {
    const keep = remember; // as it was at the click
    onbusy?.(true);
    try {
      const pr = await probe();
      const sso = await import('../../lib/sso.ts');
      if (!pr.ok || !alive) return;
      await sso.startSso({ serverUrl: pr.serverUrl, provider: p.id, remember: keep, publicKey: pr.info?.public_key ?? null });
    } finally {
      onbusy?.(false);
    }
  }
</script>

{#if providers.length > 0}
  <div class="sso" data-testid="sso-providers">
    <span class="sso-or" aria-hidden="true">{ts.sso.or}</span>
    {#each providers as p (p.id)}
      <button class="ui-btn sso-btn" type="button" {disabled} onclick={() => void start(p)} data-provider={p.slug}>
        {fmt(ts.sso.with, { name: p.display_name })}
      </button>
    {/each}
  </div>
{/if}

<style>
  .sso { display: flex; flex-direction: column; gap: var(--sp-2); }
  .sso-or { align-self: center; color: var(--ink-3); font-size: var(--text-xs); }
  .sso-btn { width: 100%; justify-content: center; }
</style>
