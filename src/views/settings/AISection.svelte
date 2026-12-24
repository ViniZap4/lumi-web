<script lang="ts">
  // Settings → IA e agentes (SPEC-AI §2, §5, §6.5). The web never runs
  // AI and never holds a model key: here a person mints agent tokens for
  // their own Claude Code (`lumi mcp`), revokes them, and manages the
  // consent ledger (revoke, erase all, export).
  import { onMount, untrack } from 'svelte';
  import { accounts } from '../../lib/accounts.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { accountAt } from '../../lib/fixed-server.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { aiShell } from '../../lib/ai-shell.svelte.ts';
  import { AISettings, EXPIRY_CHOICES, MAX_NAME, MCP_ADD_CMD, MCP_TOKEN_CMD } from '../../lib/ai/settings.svelte.ts';
  import { CONSENT_LABEL, SCOPE_LABEL, levelOf, providerLabel, runtimeLabel, type AIScope } from '../../lib/ai/api.ts';
  import type { AIInbox } from '../../lib/ai/inbox.svelte.ts';
  import { takeFocus } from '../../components/vault-settings/focus.ts';
  import type { ShowRow } from './form.ts';
  import ta from '../../lib/i18n/catalog/ai.ts';
  import { fmt, formatDate } from '../../lib/i18n/core.svelte.ts';

  interface Props { show: ShowRow; settings?: AISettings }
  const { show, settings }: Props = $props();

  const ai = untrack(() => settings ?? new AISettings({ client: (k) => (accounts.get(k) ? accounts.client(k) : null) }));
  const usable = $derived(accounts.list.filter((a) => a.status === 'ok'));
  const accountBooks = $derived(
    ai.accountKey ? books.list.filter((b) => books.accountKeyOf(b) === ai.accountKey) : [],
  );
  const bookName = (vid: string | null): string =>
    vid == null ? ta.settings.allMyBooks : books.bookForVault(vid)?.name ?? vid.slice(0, 8);

  // Activity seen this session — only when the AI layer is already awake.
  let inbox = $state<AIInbox | null>(null);

  onMount(() => {
    if (!ai.accountKey) {
      const k = books.activeAccountKey();
      void ai.open(k && accounts.get(k)?.status === 'ok' ? k : usable[0]?.key ?? null);
    }
    if (aiShell.awake) void aiShell.load().then((m) => (inbox = m.aiInbox), () => {});
  });

  const LEVELS: AIScope[] = ['read', 'write', 'destructive'];
  const fmtDay = (iso: string | null | undefined): string => {
    if (!iso) return '—';
    return formatDate(iso, { day: '2-digit', month: 'short', year: 'numeric' }) || '—';
  };
  const tokenBooks = (b: '*' | string[]): string => (b === '*' ? ta.settings.allBooks : b.map((v) => bookName(v)).join(', ') || '—');
</script>

<section class="group ai" aria-labelledby="sec-ai" data-testid="ai-settings">
  <h2 id="sec-ai">{ta.settings.title}</h2>
  <p class="row-desc lead">{@html ta.settings.lead}</p>

  {#if usable.length > 1}
    <div class="row">
      <div class="row-text"><span class="row-title">{ta.settings.account}</span></div>
      <span class="row-ctl">
        <select class="ui-input" aria-label={ta.settings.account} disabled={ai.minting} value={ai.accountKey ?? ''} onchange={(e) => void ai.open(e.currentTarget.value || null)}>
          {#each usable as a (a.key)}
            <option value={a.key}>{accountAt(a.username, serverLabel(a.server_url))}</option>
          {/each}
        </select>
      </span>
    </div>
  {/if}

  {#if !ai.accountKey}
    <p class="empty">{ta.settings.signIn}</p>
  {:else if ai.loading}
    <p class="empty">{ta.settings.loading}</p>
  {:else if ai.unavailable}
    <p class="empty" data-testid="ai-unavailable">{ta.settings.unavailable}</p>
  {:else}
    {#if ai.error}<p class="err" role="alert">{ai.error}</p>{/if}

    {#if show('aiTokens')}
      <h3>{ta.settings.tokens}</h3>

      {#if ai.minted}
        <div class="minted" data-testid="ai-minted" role="status">
          <p class="row-title">{fmt(ta.settings.minted, { name: ai.minted.agent_token.name })}</p>
          <p class="row-desc">{@html ta.settings.copyNow}</p>
          <div class="secret">
            <code data-testid="ai-minted-token">{ai.minted.token}</code>
            {#key ai.minted}<button class="ui-btn sm" type="button" use:takeFocus onclick={() => void ai.copyToken()}>{ai.copied ? ta.settings.copied : ta.settings.copy}</button>{/key}
          </div>
          <p class="row-desc">{ta.settings.terminal}</p>
          <pre><code>{MCP_ADD_CMD}
{MCP_TOKEN_CMD}</code></pre>
          <div class="actions"><button class="ui-btn sm" type="button" onclick={() => ai.dismissMinted()}>{ta.settings.dismissMinted}</button></div>
        </div>
      {/if}

      {#if ai.consentAsk}
        <div class="consent" role="group" aria-labelledby="ai-consent-title" data-testid="ai-consent-ask">
          <p class="row-title" id="ai-consent-title">{ai.consentAsk.vaults.length === 1 && ai.consentAsk.vaults[0] != null ? ta.settings.askOne : ta.settings.askMany}</p>
          <p class="row-desc">{fmt(ta.settings.askDesc, { provider: providerLabel(ai.consentAsk.provider) })}</p>
          <div class="actions">
            <button class="ui-btn sm" type="button" onclick={() => void ai.answerConsent('always')}>{ta.settings.alwaysHere}</button>
            <button class="ui-btn sm" type="button" onclick={() => void ai.answerConsent('once')}>{ta.settings.onceOnly}</button>
            <button class="ui-btn sm ghost" type="button" onclick={() => void ai.answerConsent('never')}>{ta.settings.no}</button>
          </div>
        </div>
      {/if}

      {#if ai.tokens.length === 0}
        <p class="empty">{ta.settings.noTokens}</p>
      {:else}
        <ul class="list" data-testid="ai-tokens">
          {#each ai.tokens as t (t.id)}
            <li class:inactive={!t.active}>
              <span class="main">
                <span class="row-title">{t.name} <span class="badge">{SCOPE_LABEL[levelOf(t.scope)]}</span></span>
                <span class="row-desc">
                  <code>{t.prefix}…</code> · {runtimeLabel(t.runtime)} · {tokenBooks(t.books)}
                  · {t.active ? fmt(ta.settings.validUntil, { date: fmtDay(t.expires_at) }) : t.revoked_at ? ta.settings.revoked : ta.settings.expired}
                  {#if t.last_used_at} · {fmt(ta.settings.usedOn, { date: fmtDay(t.last_used_at) })}{/if}
                </span>
              </span>
              {#if t.active}
                {#if ai.confirmRevoke === t.id}
                  <!-- At the right edge: the way out is first, and lies where the button was. -->
                  <span class="row-ctl turned">
                    <button class="ui-btn sm ghost" type="button" use:takeFocus aria-disabled={ai.sending} onclick={() => { if (!ai.sending) ai.confirmRevoke = null; }}>{ta.settings.cancel}</button>
                    <button class="ui-btn sm danger" type="button" aria-disabled={ai.sending} onclick={() => void ai.revoke(t.id)}>{ta.settings.revokeNow}</button>
                  </span>
                {:else}
                  <button class="ui-btn sm" type="button" onclick={() => { if (!ai.sending) ai.confirmRevoke = t.id; }}>{ta.settings.revoke}</button>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      <form class="mint" onsubmit={(e) => { e.preventDefault(); void ai.mint(); }} data-testid="ai-mint">
        <p class="row-title">{ta.settings.newToken}</p>
        <label class="field">
          <span>{ta.settings.name}</span>
          <input class="ui-input" type="text" maxlength={MAX_NAME} bind:value={ai.name} placeholder={ta.settings.namePlaceholder} />
        </label>
        <fieldset class="field">
          <legend>{ta.settings.books}</legend>
          <label class="inline"><input type="radio" name="ai-books" checked={ai.allBooks} onchange={() => (ai.allBooks = true)} /> {ta.settings.allBooksFuture}</label>
          <label class="inline"><input type="radio" name="ai-books" checked={!ai.allBooks} onchange={() => (ai.allBooks = false)} /> {ta.settings.onlyThese}</label>
          {#if !ai.allBooks}
            <div class="books">
              {#each accountBooks as b (b.id)}
                <label class="inline"><input type="checkbox" checked={ai.selectedBooks.includes(b.vault_id)} onchange={() => ai.toggleBook(b.vault_id)} /> {b.name}</label>
              {:else}
                <span class="row-desc">{ta.settings.noBooks}</span>
              {/each}
            </div>
          {/if}
        </fieldset>
        <fieldset class="field">
          <legend>{ta.settings.scope}</legend>
          {#each LEVELS as l (l)}
            <label class="inline"><input type="radio" name="ai-level" checked={ai.level === l} onchange={() => (ai.level = l)} /> <strong>{SCOPE_LABEL[l]}</strong> <span class="row-desc">{ta.settings.levelDesc[l]}</span></label>
          {/each}
        </fieldset>
        <label class="field">
          <span>{ta.settings.expiry}</span>
          <select class="ui-input" bind:value={ai.days}>
            {#each EXPIRY_CHOICES as d (d)}<option value={d}>{fmt(ta.settings.days, { n: d })}</option>{/each}
          </select>
        </label>
        <p class="row-desc">{fmt(ta.settings.kind, { runtime: runtimeLabel('mcp') })}</p>
        {#if ai.mintError}<p class="err" role="alert">{ai.mintError}</p>{/if}
        <div class="actions"><button class="ui-btn sm primary" type="submit" disabled={!ai.canMint} aria-describedby={ai.needsBooks ? 'ai-mint-why' : undefined}>{ai.minting ? ta.settings.creating : ta.settings.create}</button></div>
        {#if ai.needsBooks}<p class="row-desc" id="ai-mint-why">{ta.settings.booksFirst}</p>{/if}
      </form>
    {/if}

    {#if show('aiConsents')}
      <h3>{ta.settings.consents}</h3>
      <p class="row-desc">{ta.settings.consentsDesc}</p>
      {#if ai.consents.length === 0}
        <p class="empty">{ta.settings.noConsents}</p>
      {:else}
        <ul class="list" data-testid="ai-consents">
          {#each ai.consents as c (c.id)}
            <li>
              <span class="main">
                <span class="row-title">{providerLabel(c.provider)} · {bookName(c.vault_id)}</span>
                <span class="row-desc">{CONSENT_LABEL[c.scope] ?? c.scope}{#if c.expires_at} · {fmt(ta.settings.until, { date: fmtDay(c.expires_at) })}{/if}</span>
              </span>
              <button class="ui-btn sm" type="button" aria-disabled={ai.sending} onclick={() => void ai.revokeConsent(c.id)}>{ta.settings.revoke}</button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="actions">
        <button class="ui-btn sm" type="button" onclick={() => void ai.exportAll()}>{ta.settings.export}</button>
        {#if ai.confirmErase}
          <!-- As wide as the button it takes the place of: a second click lands on it. -->
          <span class="same"><span class="ui-btn sm" aria-hidden="true">{ta.settings.eraseAllShort}</span>
            <button class="ui-btn sm ghost" type="button" use:takeFocus aria-disabled={ai.sending} onclick={() => { if (!ai.sending) ai.confirmErase = false; }}>{ta.settings.cancel}</button></span>
          <button class="ui-btn sm danger" type="button" aria-disabled={ai.sending} onclick={() => void ai.eraseAll()}>{ta.settings.eraseAll}</button>
        {:else}
          <button class="ui-btn sm" type="button" disabled={ai.consents.length === 0} onclick={() => { if (!ai.sending) ai.confirmErase = true; }}>{ta.settings.eraseAllShort}</button>
        {/if}
      </div>
    {/if}

    {#if show('aiTokens') && inbox && inbox.activity.length > 0}
      <h3>{ta.settings.activity}</h3>
      <ul class="list" data-testid="ai-activity">
        {#each inbox.activity as a (a.changeset_id)}
          <li>
            <span class="main">
              <span class="row-title">{fmt(ta.settings.changeIn, { kind: a.reverts ? ta.settings.reverted : ta.settings.change, where: inbox.noteLabel(a.vault_id, a.notes) })}</span>
              <span class="row-desc">{a.token_name || a.origin} · {a.ops.join(', ')}{a.undone ? ta.settings.undone : ''}</span>
            </span>
            {#if a.mine && !a.reverts && !a.undone}
              <button class="ui-btn sm" type="button" onclick={() => void inbox?.undo(a.changeset_id)}>{ta.settings.undo}</button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .ai h3 { font-size: var(--text-md); font-weight: 600; margin: var(--sp-4) 0 var(--sp-2); }
  .lead { margin-bottom: var(--sp-2); }
  .list { list-style: none; display: flex; flex-direction: column; margin: 0; padding: 0; }
  .list li { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) 0; border-bottom: 1px solid var(--hairline); }
  .list li.inactive { opacity: 0.55; }
  .main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .minted, .consent, .mint {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-3);
    margin: var(--sp-2) 0;
    border: 1px solid var(--hairline);
    border-radius: var(--radius);
  }
  .minted { border-color: color-mix(in oklch, var(--color-primary) 45%, var(--hairline)); }
  .secret { display: flex; gap: var(--sp-2); align-items: center; }
  .secret code { flex: 1; min-width: 0; overflow-wrap: anywhere; user-select: all; padding: 4px 6px; }
  pre { margin: 0; padding: var(--sp-2); border-radius: var(--radius-sm); background: var(--tint-hover); font-size: var(--text-xs); overflow-x: auto; }
  pre code { background: none; padding: 0; }
  .field { display: flex; flex-direction: column; gap: 4px; border: none; padding: 0; margin: 0; font-size: var(--text-sm); }
  .field legend, .field > span { font-weight: 500; margin-bottom: 2px; }
  .books { display: flex; flex-direction: column; gap: 2px; padding-left: var(--sp-4); }
  .turned { flex-direction: row-reverse; }
  .same { display: inline-grid; }
  .same > * { grid-area: 1 / 1; justify-content: center; }
  .same > [aria-hidden] { visibility: hidden; }
  .actions { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
  .ui-input { height: 30px; font-size: var(--text-sm); }
</style>
