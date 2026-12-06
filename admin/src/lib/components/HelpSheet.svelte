<script lang="ts">
	import { i18n } from '#lib/i18n/use.ts';
	import { showKeys, type Binding } from '../keys/keymap.ts';

	type Props = { open?: boolean; rows: readonly Binding[]; labelOf: (b: Binding) => string };
	let { open = $bindable(false), rows, labelOf }: Props = $props();

	const t = $derived(i18n().t.keys);
	const uid = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	const GROUPS = ['move', 'open', 'go', 'row', 'global'] as const;
	const groups = $derived(GROUPS.map((g) => ({ id: g, rows: rows.filter((r) => r.group === g) })).filter((g) => g.rows.length));

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) dialog.showModal();
		else if (!open && dialog.open) dialog.close();
	});
</script>

<dialog
	bind:this={dialog}
	class="help"
	aria-labelledby="{uid}-t"
	onclose={() => (open = false)}
	onkeydown={(e) => {
		if (e.key === '?' || e.key === 'q') {
			e.preventDefault();
			open = false;
		}
	}}
>
	<header>
		<h2 id="{uid}-t">{t.help.title}</h2>
		<button type="button" class="btn ghost" onclick={() => (open = false)}>{t.help.close}</button>
	</header>
	<p class="sub">{t.help.subtitle}</p>
	<div class="cols">
		{#each groups as g (g.id)}
			<section>
				<h3>{t.groups[g.id]}</h3>
				<dl>
					{#each g.rows as r (r.keys.join(' ') + r.command + JSON.stringify(r.args ?? null))}
						<dt><kbd>{showKeys(r.keys)}</kbd></dt>
						<dd>{labelOf(r)}</dd>
					{/each}
				</dl>
			</section>
		{/each}
	</div>
	<p class="danger">{t.help.danger}</p>
</dialog>

<style>
	dialog {
		width: min(46rem, calc(100vw - 2rem));
		max-height: calc(100dvh - 3rem);
		padding: 1.2rem 1.4rem;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
		color: var(--color-text);
		box-shadow: var(--shadow-2);
		overflow-y: auto;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.5);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	h2 {
		font-size: 1.1rem;
	}
	h3 {
		margin: 0 0 0.4rem;
		font-size: 0.7rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-text-dim);
	}
	.sub,
	.danger {
		margin: 0.2rem 0 0.8rem;
		font-size: 0.85rem;
		color: var(--color-text-dim);
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
		gap: 1rem 1.5rem;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.25rem 0.8rem;
		margin: 0;
	}
	dd {
		margin: 0;
		font-size: 0.88rem;
	}
	kbd {
		padding: 0 0.4em;
		border: 1px solid var(--color-border);
		border-radius: 4px;
		background: var(--color-background);
		font-family: var(--font-mono);
		font-size: 0.78rem;
	}
</style>
