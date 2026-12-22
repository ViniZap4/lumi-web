<script lang="ts">
  // The settings screen as App.svelte shows it: up while asked for, so it
  // leaves in the same batch as the change that closed it.
  import SettingsView from '../views/SettingsView.svelte';
  import { uiState } from '../lib/uistate.svelte.ts';
</script>

{#if uiState.settings}<SettingsView />{/if}
