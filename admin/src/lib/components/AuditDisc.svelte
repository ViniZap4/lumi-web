<script lang="ts">
	import { type AuditNames, type AuditRow, actionTone } from '#lib/audit.ts';
	import Disc from './Disc.svelte';

	type Props = { row: AuditRow; names: AuditNames };
	let { row, names }: Props = $props();
	const alert = $derived(/failed$/.test(row.action) && actionTone(row.action) === 'alert');
	// Whoever did it; without a person, the server's own key.
	const id = $derived(row.by ?? (row.credential || (row.subject === null || row.action.startsWith('admin.user.')) ? null : row.subject));
	const name = $derived(id ? names.people[id] : undefined);
</script>

{#if alert}<Disc icon="alert" tone="err" />{:else if name}<Disc {name} />{:else}<Disc icon={id ? 'users' : 'key'} />{/if}
