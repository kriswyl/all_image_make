/** Retry initialization until it succeeds, then probe without reapplying the startup snapshot. */
export function monitorService<T>(
  bootstrap: (signal: AbortSignal) => Promise<T>,
  health: (signal: AbortSignal) => Promise<unknown>,
  initialize: (data: T) => void,
  report: (ready: boolean, error?: unknown) => void,
) {
  let initialized = false;
  let failures = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let controller: AbortController;

  async function check() {
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), initialized ? 5000 : 30000);
    try {
      if (initialized) await health(controller.signal);
      else {
        const data = await bootstrap(controller.signal);
        if (stopped) return;
        initialize(data);
        initialized = true;
      }
      if (stopped) return;
      report(true);
      failures = 0;
    } catch (error) {
      if (stopped) return;
      failures++;
      if (failures === 2) report(false, error);
    } finally {
      clearTimeout(timeout);
      if (!stopped) timer = setTimeout(check, failures ? Math.min(1000 * 2 ** Math.min(failures - 1, 4), 10000) : 15000);
    }
  }

  void check();
  return () => {
    stopped = true;
    clearTimeout(timer);
    controller.abort();
  };
}
