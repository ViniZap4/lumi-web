// While the browser's Back / Forward is being turned into pane history
// (views/vault/nav.svelte.ts) the guard entries around the current one
// carry older URLs: the deep-link follower must not act on them.
export const navGuard = { until: 0 };
export const navGuarded = (): boolean => performance.now() < navGuard.until;
