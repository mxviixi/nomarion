import { afterEach, describe, expect, it, vi } from "vitest";

describe("route preloading", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("schedules Notes without blocking the first frame", async () => {
    const request = vi.fn();
    Object.defineProperty(window, "requestIdleCallback", {
      configurable: true,
      value: request,
    });
    const module = await import("./routePreload");

    module.scheduleNotesPreload();

    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][1]).toEqual({ timeout: 1_500 });
  });
});
