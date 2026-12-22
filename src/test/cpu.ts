// For the speed limits in the unit tests: CPU time instead of the clock, so
// other work on the machine does not count. It is the whole process, threads
// included. Time spent waiting is NOT in it: only for code that runs from
// start to end without a timer, a request or another process.
const { process } = globalThis as unknown as { process: { cpuUsage(): { user: number; system: number } } };

/** CPU time of this process so far, in ms. */
export function cpuMs(): number {
  const c = process.cpuUsage();
  return (c.user + c.system) / 1000;
}
