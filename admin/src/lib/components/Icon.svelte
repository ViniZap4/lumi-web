<script lang="ts" module>
	import { SHARED_ICONS } from '#lib/icons.gen.ts';

	// Stroke icons on the app's 16 px grid, drawn inline: no icon font, nothing from another origin. The ones the app also
	// draws come from it (icons.gen.ts); the rest is the panel's, in the same hand.
	const PATHS = {
		...SHARED_ICONS,
		home: 'M2.5 7.5 8 3l5.5 4.5 M4 6.5V13h8V6.5',
		org: 'M3.5 13.5v-11h6v11 M9.5 6.5h3v7 M2 13.5h12 M5.5 5h2 M5.5 7.5h2 M5.5 10h2',
		entry: 'M8.5 2.5h4a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-4 M2.5 8h7 M7 5.5 9.5 8 7 10.5',
		server: 'M3 2.5h10v4.5H3z M3 9h10v4.5H3z M5.5 4.75h.01 M5.5 11.25h.01',
		user: 'M8 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M3.5 13c0-2.4 2-4 4.5-4s4.5 1.6 4.5 4',
		activity: 'M2 8h2.6l2-5 2.8 10 2-5H14',
		key: 'M10 6.2a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M8.8 8.6l4.2 4.2 M11 10.8l1.2-1.2',
		clock: 'M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z M8 5v3.2l2 1.3',
		alert: 'M8 2.8 14 13H2z M8 6.8v2.8 M8 11.3h.01',
		lock: 'M4 7.5h8V13H4z M5.5 7.5V5.3a2.5 2.5 0 0 1 5 0v2.2',
		device: 'M3 3.5h10v7H3z M6 13h4',
		fold: 'M2.5 3h11v10h-11z M6 3v10 M11 6.2 9.2 8l1.8 1.8',
		unfold: 'M2.5 3h11v10h-11z M6 3v10 M9.2 6.2 11 8l-1.8 1.8',
		help: 'M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z M6.4 6.5a1.6 1.6 0 1 1 2.3 1.5c-.5.2-.7.5-.7 1 M8 11h.01',
		exit: 'M7.5 2.5h-4a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4 M6.5 8h7 M11 5.5 13.5 8 11 10.5',
		tune: 'M2.5 5h6 M11.5 5h2 M10 3.5v3 M2.5 11h2 M7.5 11h6 M6 9.5v3',
		log: 'M3 4h10 M3 8h10 M3 12h6',
		search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z M10.3 10.3 13.5 13.5',
		dots: 'M3.5 8h.01 M8 8h.01 M12.5 8h.01',
		plus: 'M8 3.5v9 M3.5 8h9',
		x: 'M4 4l8 8 M12 4l-8 8',
		check: 'M3.5 8.5 6.5 11.5 12.5 4.5',
		copy: 'M6 6h7.5v7.5H6z M3.5 10V2.5H11',
		chevron: 'M6.5 3.5 11 8l-4.5 4.5',
		chevronDown: 'M3.5 6 8 10.5 12.5 6',
		back: 'M9.5 3.5 5 8l4.5 4.5',
		ban: 'M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z M4.2 4.2l7.6 7.6',
		filter: 'M2.5 3.5h11L9.5 8.5v4l-3-1.5V8.5z',
		info: 'M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z M8 7.5v3.2 M8 5.3h.01'
	} as const;

	export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
	type Props = { name: IconName; size?: number; label?: string };
	let { name, size = 16, label }: Props = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 16 16"
	fill="none"
	stroke="currentColor"
	stroke-width="1.25"
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
	focusable="false"
>
	<path d={PATHS[name]} />
</svg>
