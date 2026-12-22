<script lang="ts">
	// What stands beside a list while nothing of it is open.
	type Props = { pick: string; about: string };
	let { pick, about }: Props = $props();
</script>

<div class="rest">
	<p>{pick}</p>
	<p>{about}</p>
</div>

<style>
	.rest {
		max-width: 44ch;
		margin: 24vh auto 0;
		text-align: center;
		color: var(--ink-3);
	}
	p:first-child {
		margin-bottom: 6px;
		color: var(--ink-2);
	}
</style>
