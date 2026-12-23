<script lang="ts">
	// Which groups a person joins (form field `group`, once each). A group that is not in the list goes back as it came.
	type Props = { groups: readonly { id: string; name: string }[]; chosen?: readonly string[]; label: string; hint: string };
	let { groups, chosen = [], label, hint }: Props = $props();
	const uid = $props.id();
	const unseen = $derived(chosen.filter((c) => !groups.some((g) => g.id === c)));
</script>

{#each unseen as id (id)}<input type="hidden" name="group" value={id} />{/each}
{#if groups.length > 0}
	<fieldset aria-describedby="{uid}-h">
		<legend>{label}</legend>
		<div class="list">
			{#each groups as g (g.id)}
				<label><input type="checkbox" name="group" value={g.id} defaultChecked={chosen.includes(g.id)} /><span>{g.name}</span></label>
			{/each}
		</div>
		<span class="hint" id="{uid}-h">{hint}</span>
	</fieldset>
{/if}

<style>
	fieldset {
		margin: 0 0 14px;
		padding: 0;
		border: 0;
	}
	legend {
		margin-bottom: 4px;
		padding: 0;
		font-weight: 550;
	}
	.list {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 18px;
		max-height: 11rem;
		margin-bottom: 4px;
		overflow-y: auto;
	}
	label {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 30px;
		cursor: pointer;
	}
	input {
		width: 16px;
		height: 16px;
		min-height: 0;
		margin: 0;
		accent-color: var(--accent);
	}
	@media (pointer: coarse) {
		label {
			min-height: 40px;
		}
	}
</style>
