<script lang="ts">
	import { i18n } from '#lib/i18n/use.ts';
	import { HELP, showKeys, type Binding } from '../keys/keymap.ts';

	/** `pageOf`: the name of the page a `g` jump goes to. */
	type Props = { open?: boolean; rows: readonly Binding[]; pageOf: (b: Binding) => string };
	let { open = $bindable(false), rows, pageOf }: Props = $props();

	const t = $derived(i18n().t.keys);
	const uid = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	const groups = $derived(
		HELP.map((g) => ({
			id: g.id,
			lines: g.lines.map((l) => ({ id: l.id, keys: rows.filter((r) => l.commands.includes(r.command)).map((r) => showKeys(r.keys)) })).filter((l) => l.keys.length)
		})).filter((g) => g.lines.length)
	);
	const jumps = $derived(rows.filter((r) => r.command === 'admin.goto'));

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
			<section aria-labelledby="{uid}-{g.id}">
				<h3 id="{uid}-{g.id}">{t.groups[g.id]}</h3>
				<dl>
					{#each g.lines as l (l.id)}
						<div><dt>{#each l.keys as k (k)}<kbd>{k}</kbd>{/each}</dt><dd>{t.help.lines[l.id]}</dd></div>
					{/each}
				</dl>
			</section>
		{/each}
	</div>
	<section class="jumps" aria-labelledby="{uid}-go">
		<h3 id="{uid}-go">{t.groups.go}</h3>
		<dl>
			{#each jumps as b (b.keys.join(' '))}<div><dt><kbd>{showKeys(b.keys)}</kbd></dt><dd>{pageOf(b)}</dd></div>{/each}
		</dl>
	</section>
	<p class="danger">{t.help.danger}</p>
</dialog>

<style>
	dialog {
		width: min(46rem, calc(100vw - 2rem));
		max-height: calc(100dvh - 3rem);
		padding: 1.2rem 1.4rem;
		border: 1px solid var(--hairline);
		border-radius: var(--radius-lg);
		background: var(--plane-read);
		color: var(--ink-1);
		box-shadow: var(--elev-3);
		overflow-y: auto;
	}
	dialog::backdrop {
		background: var(--scrim, rgb(0 0 0 / 0.5));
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
		margin: 0 0 4px;
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-3);
	}
	.sub,
	.danger {
		margin: 0.2rem 0 0.8rem;
		font-size: 0.85rem;
		color: var(--ink-3);
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(17rem, 100%), 1fr));
		gap: 16px 32px;
	}
	dl {
		margin: 0;
	}
	dl > div {
		display: flex;
		gap: 12px;
		padding: 3px 0;
	}
	dt {
		flex: 0 0 104px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		align-content: flex-start;
	}
	dd {
		margin: 0;
	}
	kbd {
		padding: 0 5px;
		border: 1px solid var(--hairline);
		border-radius: 4px;
		background: var(--plane-sunk);
		font: 700 11.5px/18px var(--font-mono);
		color: var(--ink-1);
	}
	.jumps {
		margin: 16px 0;
	}
	.jumps dl {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 0 12px;
	}
	.jumps dt {
		flex-basis: 34px;
	}
</style>
