import { authenticate, json, trusted, type Env } from "../platform";
import { executeRun } from "./run";
type Job = {
  authorization: string;
  user: string;
  run: { id: string; conversation_id: string; model: string };
  wallet: boolean;
  started: boolean;
  expires: number;
};
type State = {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    setAlarm(time: number): Promise<void>;
    getAlarm(): Promise<number | null>;
  };
};
// One object per run. The transient caller credential is never returned or logged.
// Alarms are at-least-once: persist the started marker before any provider call.
export class AIRunJob {
  constructor(
    private state: State,
    private env: Env,
  ) {}
  async fetch(request: Request) {
    const existing = await this.state.storage.get<Job>("job");
    if (
      existing &&
      !existing.started &&
      (await this.state.storage.getAlarm()) === null
    )
      await this.state.storage.setAlarm(Date.now() + 100);
    if (existing || (await this.state.storage.get<boolean>("finished")))
      return json({ scheduled: true });
    const input = (await request.json()) as Omit<Job, "started" | "expires">;
    await this.state.storage.put("job", {
      ...input,
      started: false,
      expires: Date.now() + 600000,
    });
    await this.state.storage.setAlarm(Date.now() + 100);
    return json({ scheduled: true });
  }
  async alarm() {
    const job = await this.state.storage.get<Job>("job");
    if (!job) return;
    const ledger = trusted(this.env);
    if (job.started || job.expires < Date.now()) {
      // An interrupted invocation might have reached OpenAI. Never repeat it.
      const steps = await ledger
        .from("ai_steps")
        .select("id")
        .eq("run_id", job.run.id)
        .eq("state", "reserved")
        .limit(1);
      if (steps.error) throw new Error("RECONCILIATION_UNAVAILABLE");
      const saved = await ledger
        .from("ai_runs")
        .update({
          state: steps.data.length ? "uncertain" : "failed",
          error: "RUN_INTERRUPTED",
        })
        .eq("id", job.run.id)
        .in("state", ["pending", "running"]);
      if (saved.error) throw new Error("RECONCILIATION_UNAVAILABLE");
    } else {
      await this.state.storage.put("job", { ...job, started: true });
      // If an invocation is terminated without throwing, this alarm still cleans up.
      await this.state.storage.setAlarm(Date.now() + 300000);
      const auth = await authenticate(
        new Request("https://internal.invalid", {
          headers: { Authorization: job.authorization },
        }),
        this.env,
      );
      if (auth.user.id !== job.user) throw new Error("INVALID_JOB");
      await executeRun(
        this.env,
        auth.db,
        ledger,
        job.user,
        job.run,
        job.wallet,
      );
    }
    await this.state.storage.put("finished", true);
    await this.state.storage.delete("job");
  }
}
