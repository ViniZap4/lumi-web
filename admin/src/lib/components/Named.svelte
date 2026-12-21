<script lang="ts">
	// How a row names a person, a book or a group: the name, then the identifier in a quieter voice; without a name the
	// identifier stands alone.
	type Props = { name?: string | null; id: string; /** A person: `@id` after the name. */ person?: boolean };
	let { name, id, person = false }: Props = $props();
</script>

{#if name && name !== id}{name} <span class="sub mono">{person ? '@' : ''}{id}</span>{:else}{id}{/if}
