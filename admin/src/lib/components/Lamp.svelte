<!-- The light under the cursor's row. The keyboard layer moves it; it lies under the rows of the element it is in. -->
<div class="lamp" data-lamp aria-hidden="true"></div>

<style>
	.lamp {
		position: absolute;
		z-index: -1;
		top: 0;
		left: 0;
		border-radius: var(--radius);
		background: var(--accent-soft);
		pointer-events: none;
		visibility: hidden;
	}
	.lamp:global([data-on]) {
		visibility: visible;
	}
	.lamp:global([data-on='glide']) {
		transition: transform var(--spring-glide-ms) var(--spring-glide);
	}
	.lamp::before {
		content: '';
		position: absolute;
		inset: 7px auto 7px 0;
		width: 2.5px;
		border-radius: 2px;
		background: var(--accent);
	}
	/* One light: while the keys are in the menu, the row here only keeps its place. */
	:global(body:has([data-rail-nav] a:focus-visible)) .lamp {
		background: var(--tint-hover);
	}
	:global(body:has([data-rail-nav] a:focus-visible)) .lamp::before {
		content: none;
	}
	@media (pointer: coarse) {
		.lamp {
			display: none;
		}
	}
</style>
