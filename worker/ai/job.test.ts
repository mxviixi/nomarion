// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
const fixtures = vi.hoisted(() => ({
  execute: vi.fn(),
  auth: vi.fn(),
  trusted: vi.fn(),
}));
vi.mock("./run", () => ({ executeRun: fixtures.execute }));
vi.mock("../platform", () => ({
  authenticate: fixtures.auth,
  trusted: fixtures.trusted,
  json: (v: unknown) => Response.json(v),
}));
import { AIRunJob } from "./job";
import type { Env } from "../platform";
describe("durable inference lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it("schedules once and never replays inference after an interrupted alarm", async () => {
    const values = new Map<string, unknown>();
    const state = {
      storage: {
        get: async <T>(k: string) => values.get(k) as T,
        put: async (k: string, v: unknown) => {
          values.set(k, v);
        },
        delete: async (k: string) => values.delete(k),
        setAlarm: vi.fn().mockResolvedValue(undefined),
        getAlarm: vi.fn().mockResolvedValue(1),
      },
    };
    const query: Record<string, unknown> = {};
    for (const method of ["select", "eq", "update"])
      query[method] = vi.fn(() => query);
    query.limit = vi
      .fn()
      .mockResolvedValue({ data: [{ id: "reserved-step" }], error: null });
    query.in = vi.fn().mockResolvedValue({ error: null });
    fixtures.trusted.mockReturnValue({ from: () => query });
    fixtures.auth.mockResolvedValue({ user: { id: "user" }, db: {} });
    fixtures.execute.mockRejectedValue(new Error("simulated interruption"));
    const job = new AIRunJob(state, {} as Env);
    const payload = {
      authorization: "Bearer fixture",
      user: "user",
      run: { id: "run", conversation_id: "thread", model: "gpt-5.6-luna" },
      wallet: false,
    };
    await job.fetch(
      new Request("https://internal.invalid", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );
    await job.fetch(
      new Request("https://internal.invalid", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );
    expect(state.storage.setAlarm).toHaveBeenCalledTimes(1);
    await expect(job.alarm()).rejects.toThrow("simulated interruption");
    await job.alarm();
    expect(fixtures.execute).toHaveBeenCalledTimes(1);
    expect(query.update).toHaveBeenCalledWith({
      state: "uncertain",
      error: "RUN_INTERRUPTED",
    });
    expect(values.has("job")).toBe(false);
  });
});
