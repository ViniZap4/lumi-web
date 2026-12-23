<script lang="ts">
  // For lib/dialog-focus.test.ts: a view that opens a dialog whose chunk
  // arrives when the test says so.
  import VaultCreateModal from '../components/VaultCreateModal.svelte';
  import { holdForDialog } from '../lib/dialog-focus.svelte.ts';
  import { lazyComponent } from '../views/vault/lazy.svelte.ts';

  let shown = $state(false);
  let come = (): void => {};
  const chunk = new Promise<{ default: typeof VaultCreateModal }>((r) => (come = () => r({ default: VaultCreateModal })));
  const Dialog = lazyComponent(() => chunk);
  holdForDialog(() => shown, Dialog, close);

  export function open(): void {
    shown = true;
  }
  export function close(): void {
    shown = false;
  }
  export function arrive(): void {
    come();
  }
</script>

{#if shown && Dialog.current}
  <Dialog.current onclose={close} />
{/if}
