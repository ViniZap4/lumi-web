<script lang="ts">
  // Settings → IA e agentes (SPEC-AI §2, §5, §6.5). The web never runs
  // AI and never holds a model key: here a person mints agent tokens for
  // their own Claude Code (`lumi mcp`), revokes them, and manages the
  // consent ledger (revoke, erase all, export).
  import { onMount, untrack } from 'svelte';
  import { accounts } from '../../lib/accounts.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { aiShell } from '../../lib/ai-shell.svelte.ts';
  import { AISettings, EXPIRY_CHOICES, MAX_NAME, MCP_ADD_CMD, MCP_TOKEN_CMD } from '../../lib/ai/settings.svelte.ts';
  import { CONSENT_LABEL, SCOPE_LABEL, levelOf, providerLabel, runtimeLabel, type AIScope } from '../../lib/ai/api.ts';
  import type { AIInbox } from '../../lib/ai/inbox.svelte.ts';
  import type { ShowRow } from './form.ts';

  interface Props { show: ShowRow; settings?: AISettings }
  const { show, settings }: Props = $props();

  const ai = untrack(() => settings ?? new AISettings({ client: (k) => (accounts.get(k) ? accounts.client(k) : null) }));
  const usable = $derived(accounts.list.filter((a) => a.status === 'ok'));
  const accountBooks = $derived(
    ai.accountKey ? books.list.filter((b) => books.accountKeyOf(b) === ai.accountKey) : [],
  );
  const bookName = (vid: string | null): string =>
    vid == null ? 'Todos os meus livros' : books.bookForVault(vid)?.name ?? vid.slice(0, 8);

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
  const LEVEL_DESC: Record<AIScope, string> = {
    read: 'Ler, buscar e resumir notas.',
    write: 'Também criar e editar notas.',
    destructive: 'Também apagar e mover. Sempre pede sua aprovação aqui ou no app.',
  };
  const fmt = (iso: string | null | undefined): string => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const tokenBooks = (b: '*' | string[]): string => (b === '*' ? 'todos os livros' : b.map((v) => bookName(v)).join(', ') || '—');
</script>

<section class="group ai" aria-labelledby="sec-ai" data-testid="ai-settings">
  <h2 id="sec-ai">IA e agentes</h2>
  <p class="row-desc lead">
    O lumi não roda IA no navegador e nunca guarda chaves de modelos. Um agente (o seu Claude Code, pelo
    <code>lumi mcp</code>) age como você, com um token que só lê ou escreve o que você permitir. Apagar ou mover
    conteúdo sempre pede sua aprovação.
  </p>

  {#if usable.length > 1}
    <div class="row">
      <div class="row-text"><span class="row-title">Conta</span></div>
      <span class="row-ctl">
        <select class="ui-input" aria-label="Conta" value={ai.accountKey ?? ''} onchange={(e) => void ai.open(e.currentTarget.value || null)}>
          {#each usable as a (a.key)}
            <option value={a.key}>{a.username} @ {serverLabel(a.server_url)}</option>
          {/each}
        </select>
      </span>
    </div>
  {/if}

  {#if !ai.accountKey}
    <p class="empty">Entre numa conta para gerenciar tokens de IA.</p>
  {:else if ai.loading}
    <p class="empty">Carregando…</p>
  {:else if ai.unavailable}
    <p class="empty" data-testid="ai-unavailable">Este servidor ainda não tem a camada de IA.</p>
  {:else}
    {#if ai.error}<p class="err" role="alert">{ai.error}</p>{/if}

    {#if show('aiTokens')}
      <h3>Tokens de agente</h3>

      {#if ai.minted}
        <div class="minted" data-testid="ai-minted" role="status">
          <p class="row-title">Token criado: “{ai.minted.agent_token.name}”</p>
          <p class="row-desc">Copie agora: ele <strong>não aparece de novo</strong>. Guarde-o só no seu computador.</p>
          <div class="secret">
            <code data-testid="ai-minted-token">{ai.minted.token}</code>
            <button class="ui-btn sm" type="button" onclick={() => void ai.copyToken()}>{ai.copied ? 'Copiado' : 'Copiar'}</button>
          </div>
          <p class="row-desc">No terminal, ligue o lumi ao Claude Code e informe o token:</p>
          <pre><code>{MCP_ADD_CMD}
{MCP_TOKEN_CMD}</code></pre>
          <div class="actions"><button class="ui-btn sm" type="button" onclick={() => ai.dismissMinted()}>Já copiei</button></div>
        </div>
      {/if}

      {#if ai.consentAsk}
        <div class="consent" role="group" aria-labelledby="ai-consent-title" data-testid="ai-consent-ask">
          <p class="row-title" id="ai-consent-title">{ai.consentAsk.vaults.length === 1 && ai.consentAsk.vaults[0] != null ? 'Usar IA neste livro?' : 'Usar IA nestes livros?'}</p>
          <p class="row-desc">
            O conteúdo das notas que a IA ler vai para {providerLabel(ai.consentAsk.provider)}. Você pode mudar isso a
            qualquer momento em Ajustes → IA.
          </p>
          <div class="actions">
            <button class="ui-btn sm" type="button" onclick={() => void ai.answerConsent('always')}>Sempre neste livro</button>
            <button class="ui-btn sm" type="button" onclick={() => void ai.answerConsent('once')}>Só desta vez</button>
            <button class="ui-btn sm ghost" type="button" onclick={() => void ai.answerConsent('never')}>Não</button>
          </div>
        </div>
      {/if}

      {#if ai.tokens.length === 0}
        <p class="empty">Nenhum token ainda.</p>
      {:else}
        <ul class="list" data-testid="ai-tokens">
          {#each ai.tokens as t (t.id)}
            <li class:inactive={!t.active}>
              <span class="main">
                <span class="row-title">{t.name} <span class="badge">{SCOPE_LABEL[levelOf(t.scope)]}</span></span>
                <span class="row-desc">
                  <code>{t.prefix}…</code> · {runtimeLabel(t.runtime)} · {tokenBooks(t.books)}
                  · {t.active ? `vale até ${fmt(t.expires_at)}` : t.revoked_at ? 'revogado' : 'vencido'}
                  {#if t.last_used_at} · usado em {fmt(t.last_used_at)}{/if}
                </span>
              </span>
              {#if t.active}
                {#if ai.confirmRevoke === t.id}
                  <span class="row-ctl">
                    <button class="ui-btn sm danger" type="button" onclick={() => void ai.revoke(t.id)}>Revogar agora</button>
                    <button class="ui-btn sm ghost" type="button" onclick={() => (ai.confirmRevoke = null)}>Cancelar</button>
                  </span>
                {:else}
                  <button class="ui-btn sm" type="button" onclick={() => (ai.confirmRevoke = t.id)}>Revogar</button>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      <form class="mint" onsubmit={(e) => { e.preventDefault(); void ai.mint(); }} data-testid="ai-mint">
        <p class="row-title">Novo token para o Claude Code</p>
        <label class="field">
          <span>Nome</span>
          <input class="ui-input" type="text" maxlength={MAX_NAME} bind:value={ai.name} placeholder="Claude Code no Mac" />
        </label>
        <fieldset class="field">
          <legend>Livros</legend>
          <label class="inline"><input type="radio" name="ai-books" checked={ai.allBooks} onchange={() => (ai.allBooks = true)} /> Todos os livros (inclusive os futuros)</label>
          <label class="inline"><input type="radio" name="ai-books" checked={!ai.allBooks} onchange={() => (ai.allBooks = false)} /> Só estes:</label>
          {#if !ai.allBooks}
            <div class="books">
              {#each accountBooks as b (b.id)}
                <label class="inline"><input type="checkbox" checked={ai.selectedBooks.includes(b.vault_id)} onchange={() => ai.toggleBook(b.vault_id)} /> {b.name}</label>
              {:else}
                <span class="row-desc">Nenhum livro desta conta neste aparelho.</span>
              {/each}
            </div>
          {/if}
        </fieldset>
        <fieldset class="field">
          <legend>Escopo</legend>
          {#each LEVELS as l (l)}
            <label class="inline"><input type="radio" name="ai-level" checked={ai.level === l} onchange={() => (ai.level = l)} /> <strong>{SCOPE_LABEL[l]}</strong> <span class="row-desc">{LEVEL_DESC[l]}</span></label>
          {/each}
        </fieldset>
        <label class="field">
          <span>Validade</span>
          <select class="ui-input" bind:value={ai.days}>
            {#each EXPIRY_CHOICES as d (d)}<option value={d}>{d} dias</option>{/each}
          </select>
        </label>
        <p class="row-desc">Tipo: {runtimeLabel('mcp')}. O token não acessa membros, papéis, convites nem os ajustes do livro.</p>
        {#if ai.mintError}<p class="err" role="alert">{ai.mintError}</p>{/if}
        <div class="actions"><button class="ui-btn sm primary" type="submit" disabled={!ai.canMint}>{ai.minting ? 'Criando…' : 'Criar token'}</button></div>
      </form>
    {/if}

    {#if show('aiConsents')}
      <h3>Consentimentos</h3>
      <p class="row-desc">Para quais provedores de IA você aceitou enviar o conteúdo que um agente lê.</p>
      {#if ai.consents.length === 0}
        <p class="empty">Nenhum consentimento registrado.</p>
      {:else}
        <ul class="list" data-testid="ai-consents">
          {#each ai.consents as c (c.id)}
            <li>
              <span class="main">
                <span class="row-title">{providerLabel(c.provider)} · {bookName(c.vault_id)}</span>
                <span class="row-desc">{CONSENT_LABEL[c.scope] ?? c.scope}{#if c.expires_at} · até {fmt(c.expires_at)}{/if}</span>
              </span>
              <button class="ui-btn sm" type="button" onclick={() => void ai.revokeConsent(c.id)}>Revogar</button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="actions">
        <button class="ui-btn sm" type="button" onclick={() => void ai.exportAll()}>Exportar</button>
        {#if ai.confirmErase}
          <button class="ui-btn sm danger" type="button" onclick={() => void ai.eraseAll()}>Apagar todos os consentimentos</button>
          <button class="ui-btn sm ghost" type="button" onclick={() => (ai.confirmErase = false)}>Cancelar</button>
        {:else}
          <button class="ui-btn sm" type="button" disabled={ai.consents.length === 0} onclick={() => (ai.confirmErase = true)}>Apagar tudo</button>
        {/if}
      </div>
    {/if}

    {#if show('aiTokens') && inbox && inbox.activity.length > 0}
      <h3>Atividade recente da IA</h3>
      <ul class="list" data-testid="ai-activity">
        {#each inbox.activity as a (a.changeset_id)}
          <li>
            <span class="main">
              <span class="row-title">{a.reverts ? 'Desfeita' : 'Alteração'} em {inbox.noteLabel(a.vault_id, a.notes)}</span>
              <span class="row-desc">{a.token_name || a.origin} · {a.ops.join(', ')}{a.undone ? ' · desfeita' : ''}</span>
            </span>
            {#if a.mine && !a.reverts && !a.undone}
              <button class="ui-btn sm" type="button" onclick={() => void inbox?.undo(a.changeset_id)}>Desfazer alteração da IA</button>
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
  .actions { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
  .ui-input { height: 30px; font-size: var(--text-sm); }
</style>
