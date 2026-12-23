/** Runs `fn` `first` ms after it is asked for, however often it is asked for
 *  meanwhile, and at most once per `every` ms. A debounce would wait for as long
 *  as other people keep writing. */
export function paced(fn: () => void, first = 150, every = 2000): { ask(): void; stop(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = -Infinity;
  return {
    ask() {
      timer ??= setTimeout(
        () => {
          timer = null;
          last = Date.now();
          fn();
        },
        Math.max(first, last + every - Date.now()),
      );
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
