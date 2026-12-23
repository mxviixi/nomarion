import { afterEach, describe, expect, it, vi } from "vitest";
import { endPerformanceSpan, startPerformanceSpan } from "./performance";

describe("local performance spans", () => {
  afterEach(() => vi.restoreAllMocks());

  it("records only fixed metadata-free span names", () => {
    const mark = vi
      .spyOn(performance, "mark")
      .mockImplementation(() => null as never);
    const measure = vi
      .spyOn(performance, "measure")
      .mockImplementation(() => null as never);

    startPerformanceSpan("auth-restore");
    endPerformanceSpan("auth-restore");

    expect(mark).toHaveBeenCalledWith("nomarion:auth-restore:start");
    expect(mark).toHaveBeenCalledWith("nomarion:auth-restore:end");
    expect(measure).toHaveBeenCalledWith(
      "nomarion:auth-restore",
      "nomarion:auth-restore:start",
      "nomarion:auth-restore:end",
    );
  });
});
