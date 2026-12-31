import { expect, it, vi } from "vitest";
import { monitorService } from "../src/client/hooks/monitorService";

it("recovers after startup and runtime outages without resetting selections", async () => {
  vi.useFakeTimers();
  const boot = vi.fn().mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error()).mockResolvedValue("snapshot");
  const health = vi.fn().mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error()).mockResolvedValue(true);
  const initialize = vi.fn();
  const report = vi.fn();
  const stop = monitorService(boot, health, initialize, report);
  try {
    await vi.advanceTimersByTimeAsync(21000);
    expect(report.mock.calls.map(([ready]) => ready)).toEqual([false, true, false, true]);
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(boot).toHaveBeenCalledTimes(3);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    stop();
    vi.useRealTimers();
  }
});
