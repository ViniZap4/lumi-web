// Entry point for the always-loaded modules: lazy-loads the settings store
// (registry + migration stay out of the entry chunk, PERF-BUDGETS) and
// mirrors the legacy keys into `lumi.v2.settings`. Fire and forget.

export function mirrorSettings(): void {
  if (typeof localStorage === 'undefined') return;
  void import('./store.ts').then((m) => m.scheduleSync()).catch(() => {});
}
