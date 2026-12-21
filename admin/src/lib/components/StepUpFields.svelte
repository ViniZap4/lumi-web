<script lang="ts">
	// The password (and second-factor code) a 428 step_up_required asks for, inside the same form (SPEC-ENTERPRISE §13.4).
	import { i18n } from '#lib/i18n/use.ts';

	type Props = { password?: string; code?: string; needsCode?: boolean };
	let { password = $bindable(''), code = $bindable(''), needsCode = false }: Props = $props();

	const i = i18n();
	const uid = $props.id();
</script>

<div class="field stepup">
	<label for="{uid}-stepup">{i.t.components.confirm.stepUpLabel}</label>
	<input
		id="{uid}-stepup"
		type="password"
		name="stepup_password"
		bind:value={password}
		autocomplete="current-password"
		aria-describedby="{uid}-hint"
		required
	/>
	<small class="muted" id="{uid}-hint">{i.t.components.confirm.stepUpHint}</small>
</div>
{#if needsCode}
	<div class="field">
		<label for="{uid}-code">{i.t.components.confirm.stepUpCode}</label>
		<input
			id="{uid}-code"
			type="text"
			name="stepup_code"
			bind:value={code}
			inputmode="text"
			autocomplete="one-time-code"
			autocapitalize="off"
			spellcheck="false"
			maxlength="32"
			required
		/>
	</div>
{/if}

<style>
	.stepup {
		margin-top: 0.75rem;
	}
</style>
