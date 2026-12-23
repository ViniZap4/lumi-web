<script lang="ts">
  // The password field of the sign-in views, with "Mostrar senha" inside it.
  import t from '../../lib/i18n/catalog/auth.ts';

  interface Props {
    id: string;
    value: string;
    autocomplete: 'current-password' | 'new-password';
    disabled?: boolean;
    /** The id of the message that explains what is wrong with it. */
    describedby?: string;
    oninput?: () => void;
  }
  let { id, value = $bindable(), autocomplete, disabled = false, describedby, oninput }: Props = $props();
  let shown = $state(false);
  // Sent: what was shown is hidden again.
  $effect(() => {
    if (disabled) shown = false;
  });
</script>

<div class="pw">
  <input
    {id}
    type={shown ? 'text' : 'password'}
    class="ui-input"
    {autocomplete}
    placeholder={t.login.password}
    autocapitalize="off"
    spellcheck="false"
    bind:value
    {oninput}
    {disabled}
    aria-invalid={describedby ? 'true' : undefined}
    aria-describedby={describedby}
    required
  />
  <button type="button" class="ui-btn ghost sm icon eye" aria-pressed={shown} aria-label={t.login.showPassword} title={shown ? t.login.hidePassword : t.login.showPassword} aria-controls={id} {disabled} onclick={() => (shown = !shown)}>
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" />
      {#if shown}<path d="m2.5 13.5 11-11" />{/if}
    </svg>
  </button>
</div>

<style>
  .pw { position: relative; display: flex; align-items: center; }
  .pw .ui-input { padding-right: 40px; }
  .eye { position: absolute; right: 4px; }
  @media (hover: none) and (pointer: coarse) { .pw .eye { right: 0; width: 40px; height: 40px; } .pw .ui-input { padding-right: 44px; } }
</style>
