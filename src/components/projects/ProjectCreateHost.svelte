<script lang="ts">
  // A project create flow outside the project view (Space n p/s/m/e/i,
  // the palette): the small keyboard dialog (Enter confirms, Tab moves,
  // Esc cancels) over the stage. The created note opens in the active
  // pane (a project at its Projeto tab).
  import { onDestroy, onMount, untrack } from 'svelte';
  import { notes } from '../../lib/notes.svelte.ts';
  import { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import type { ProjectCreate } from '../../views/vault/workspace.svelte.ts';
  import CreateDialog from './CreateDialog.svelte';

  interface Props {
    vaultID: string;
    kind: ProjectCreate;
    path: string | null;
    onclose: () => void;
    oncreated: (noteID: string | null, label: string | null) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { vaultID, kind, path, onclose, oncreated, onflash }: Props = $props();
  const store = new ProjectStore(untrack(() => vaultID));
  onMount(() => {
    void store.init(untrack(() => path));
  });
  onDestroy(() => store.destroy());

  async function created(label: string | null): Promise<void> {
    // `KEY-n · path` (issue) or the path itself.
    const p = label?.includes(' · ') ? label.split(' · ').slice(1).join(' · ') : label;
    let id = p ? notes.list.find((n) => n.path === p)?.id ?? null : null;
    if (p && !id) {
      await notes.refresh();
      id = notes.list.find((n) => n.path === p)?.id ?? null;
    }
    oncreated(id, label);
  }
</script>

<CreateDialog {store} {kind} {onclose} oncreated={(l) => void created(l)} {onflash} />
