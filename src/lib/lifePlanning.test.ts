import { describe, expect, it, vi } from "vitest";
import type { ConnectedAgendaContext } from "./connectedAgenda";
import {
  createLifePlanningService,
  LifePlanningAccessError,
  LifePlanningConflictError,
  LifePlanningContextChangedError,
  LifePlanningRequestConflictError,
  type LifePlanningClient,
  type SaveInboxInput,
} from "./lifePlanning";

const context: ConnectedAgendaContext = {
  householdId: "household-a",
  householdLabel: "Maple household",
  userId: "user-a",
  viewerId: "user-a",
  timezone: "America/Chicago",
};

const inboxRow = {
  id: "11111111-1111-4111-8111-111111111111",
  household_id: "household-a",
  owner_id: "user-a",
  visibility: "personal",
  title: "Call the dentist",
  details: "",
  scheduled_date: "2026-09-27",
  scheduled_time: "08:30:00",
  timezone: "America/Chicago",
  estimated_minutes: 10,
  assignee_id: null,
  state: "open",
  version: 1,
  created_at: "2026-09-27T10:00:00Z",
  updated_at: "2026-09-27T10:00:00Z",
};

const preferenceRow = {
  id: "22222222-2222-4222-8222-222222222222",
  household_id: "household-a",
  owner_id: "user-a",
  source: "inbox",
  source_id: inboxRow.id,
  pinned_date: null,
  estimated_minutes: 10,
  defer_until: null,
  waiting: false,
  discarded: false,
  version: 1,
  created_at: "2026-09-27T10:00:00Z",
  updated_at: "2026-09-27T10:00:00Z",
};

const reminderRow = {
  id: "33333333-3333-4333-8333-333333333333",
  household_id: "household-a",
  owner_id: "user-a",
  source: "inbox",
  source_id: inboxRow.id,
  due_at: "2026-09-27T18:00:00Z",
  timezone: "America/Chicago",
  state: "due",
  version: 1,
  created_at: "2026-09-27T10:00:00Z",
  updated_at: "2026-09-27T10:00:00Z",
};

const routineRow = {
  id: "44444444-4444-4444-8444-444444444444",
  household_id: "household-a",
  owner_id: "user-a",
  visibility: "personal",
  title: "Morning reset",
  timezone: "America/Chicago",
  estimated_minutes: 10,
  recurrence: { kind: "daily" },
  steps: [{ id: "calendar", title: "Check calendar" }],
  version: 1,
  archived_at: null,
  created_at: "2026-09-27T10:00:00Z",
  updated_at: "2026-09-27T10:00:00Z",
};

const runRow = {
  id: "55555555-5555-4555-8555-555555555555",
  routine_id: routineRow.id,
  household_id: "household-a",
  owner_id: "user-a",
  local_date: "2026-09-27",
  timezone: "America/Chicago",
  steps: [
    {
      id: "calendar",
      title: "Check calendar",
      completed: false,
      completed_at: null,
    },
  ],
  state: "open",
  version: 1,
  created_at: "2026-09-27T10:00:00Z",
  updated_at: "2026-09-27T10:00:00Z",
};

type MockResult = { data: unknown; error: { message: string } | null };

function mockClient(
  options: {
    table?: (
      table: string,
      signal: AbortSignal,
    ) => Promise<MockResult> | MockResult;
    rpc?: (
      operation: string,
      args: Record<string, unknown>,
      signal: AbortSignal,
    ) => Promise<MockResult> | MockResult;
  } = {},
) {
  const rpcCalls: Array<{ operation: string; args: Record<string, unknown> }> =
    [];
  const queries: Array<{
    table: string;
    selected?: string;
    filters: Array<[string, unknown]>;
    order?: string;
  }> = [];
  const channelHandlers: Array<() => void> = [];
  const removeChannel = vi.fn().mockResolvedValue(undefined);
  const client = {
    from(table: string) {
      const query = { table, filters: [] as Array<[string, unknown]> } as {
        table: string;
        selected?: string;
        filters: Array<[string, unknown]>;
        orderField?: string;
        select(value: string): typeof query;
        eq(field: string, value: unknown): typeof query;
        order(field: string): typeof query;
        abortSignal(signal: AbortSignal): Promise<MockResult>;
      };
      query.select = (value) => {
        query.selected = value;
        return query;
      };
      query.eq = (field, value) => {
        query.filters.push([field, value]);
        return query;
      };
      query.order = (field) => {
        query.orderField = field;
        return query;
      };
      query.abortSignal = async (signal) => {
        queries.push({
          table: query.table,
          selected: query.selected,
          filters: query.filters,
          order: query.orderField,
        });
        return options.table?.(table, signal) ?? { data: [], error: null };
      };
      return query;
    },
    rpc(operation: string, args: Record<string, unknown>) {
      rpcCalls.push({ operation, args });
      return {
        abortSignal: (signal: AbortSignal) =>
          Promise.resolve(
            options.rpc?.(operation, args, signal) ?? {
              data: null,
              error: null,
            },
          ),
      };
    },
    channel() {
      const channel = {
        on(
          _event: string,
          _filter: Record<string, unknown>,
          changed: () => void,
        ) {
          channelHandlers.push(changed);
          return channel;
        },
        subscribe() {
          return channel;
        },
      };
      return channel;
    },
    removeChannel,
  };
  return {
    client: client as unknown as LifePlanningClient,
    rpcCalls,
    queries,
    channelHandlers,
    removeChannel,
  };
}

function saveInput(): SaveInboxInput {
  return {
    id: inboxRow.id,
    version: 0,
    title: inboxRow.title,
    details: "",
    visibility: "personal",
    visibilityConfirmed: false,
    date: "2026-09-27",
    time: "08:30",
    timezone: "America/Chicago",
    estimatedMinutes: 10,
    assigneeId: null,
  };
}

describe("connected life planning service", () => {
  it("maps typed mutations to mutate_life without accepting an actor id", async () => {
    const mock = mockClient({
      rpc: (_operation, args) => {
        const action = args.p_operation;
        if (action === "inbox_save" || action === "inbox_state")
          return { data: inboxRow, error: null };
        if (action === "preference_save")
          return { data: preferenceRow, error: null };
        if (action === "recovery")
          return { data: { action: "waiting", affected: 1 }, error: null };
        if (String(action).startsWith("reminder_"))
          return { data: reminderRow, error: null };
        if (action === "routine_save") return { data: routineRow, error: null };
        return { data: runRow, error: null };
      },
    });
    const service = createLifePlanningService(mock.client);
    const request = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const saved = await service.saveInbox(context, request, saveInput());
    expect(saved).toMatchObject({
      id: inboxRow.id,
      ownerId: "user-a",
      time: "08:30",
    });
    expect(mock.rpcCalls[0]).toEqual({
      operation: "mutate_life",
      args: {
        p_household: "household-a",
        p_request: request,
        p_operation: "inbox_save",
        p_data: {
          id: inboxRow.id,
          version: 0,
          title: "Call the dentist",
          details: "",
          visibility: "personal",
          visibility_confirmed: false,
          date: "2026-09-27",
          time: "08:30",
          timezone: "America/Chicago",
          estimated_minutes: 10,
          assignee_id: null,
        },
      },
    });
    expect(JSON.stringify(mock.rpcCalls[0].args)).not.toContain("owner_id");
    expect(JSON.stringify(mock.rpcCalls[0].args)).not.toContain("user-a");

    await service.setInboxState(context, request, {
      id: inboxRow.id,
      version: 1,
      state: "complete",
    });
    await service.savePreference(context, request, {
      id: preferenceRow.id,
      version: 0,
      source: "inbox",
      sourceId: inboxRow.id,
      pinnedDate: null,
      estimatedMinutes: 10,
      deferUntil: null,
      waiting: false,
      discarded: false,
    });
    await service.recover(context, request, {
      action: "waiting",
      today: "2026-09-27",
      items: [{ source: "inbox", sourceId: inboxRow.id, preferenceVersion: 0 }],
    });
    await service.scheduleReminder(context, request, {
      id: reminderRow.id,
      version: 0,
      source: "inbox",
      sourceId: inboxRow.id,
      dueAt: reminderRow.due_at,
      timezone: reminderRow.timezone,
    });
    await service.snoozeReminder(context, request, {
      id: reminderRow.id,
      version: 1,
      dueAt: reminderRow.due_at,
      timezone: reminderRow.timezone,
    });
    await service.clearReminder(context, request, {
      id: reminderRow.id,
      version: 2,
    });
    await service.saveRoutine(context, request, {
      id: routineRow.id,
      version: 0,
      title: routineRow.title,
      visibility: "personal",
      visibilityConfirmed: false,
      timezone: routineRow.timezone,
      estimatedMinutes: 10,
      recurrence: { kind: "daily" },
      steps: routineRow.steps,
      archived: false,
    });
    await service.ensureRoutineRun(context, request, {
      id: runRow.id,
      routineId: routineRow.id,
      routineVersion: 1,
      localDate: runRow.local_date,
    });
    await service.setRoutineStep(context, request, {
      id: runRow.id,
      version: 1,
      stepId: "calendar",
      completed: true,
    });
    await service.setRoutineRunState(context, request, {
      id: runRow.id,
      version: 2,
      state: "complete",
    });

    expect(mock.rpcCalls.map((call) => call.args.p_operation)).toEqual([
      "inbox_save",
      "inbox_state",
      "preference_save",
      "recovery",
      "reminder_schedule",
      "reminder_snooze",
      "reminder_clear",
      "routine_save",
      "routine_run_ensure",
      "routine_run_step",
      "routine_run_state",
    ]);
    expect(mock.rpcCalls[3].args.p_data).toEqual({
      action: "waiting",
      today: "2026-09-27",
      items: [{ source: "inbox", source_id: inboxRow.id, version: 0 }],
    });
  });

  it("decodes every authorized read and both agenda reader contracts", async () => {
    const tables: Record<string, unknown[]> = {
      life_inbox_items: [inboxRow],
      life_item_preferences: [preferenceRow],
      life_reminders: [reminderRow],
      life_routines: [routineRow],
      life_routine_runs: [runRow],
      life_request_receipts: [
        {
          household_id: "household-a",
          owner_id: "user-a",
          request_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          operation: "inbox_save",
          request: { operation: "inbox_save" },
          result: inboxRow,
          created_at: "2026-09-27T10:00:00Z",
        },
      ],
    };
    const mock = mockClient({
      table: (table) => ({ data: tables[table], error: null }),
    });
    const service = createLifePlanningService(mock.client);

    expect((await service.listInbox(context))[0]).toMatchObject({
      title: "Call the dentist",
      ownerId: "user-a",
    });
    expect((await service.listPreferences(context))[0].sourceId).toBe(
      inboxRow.id,
    );
    expect((await service.listReminders(context))[0]).not.toHaveProperty(
      "title",
    );
    expect((await service.listRoutines(context))[0].recurrence).toEqual({
      kind: "daily",
    });
    expect((await service.listRoutineRuns(context))[0].steps[0]).toEqual({
      id: "calendar",
      title: "Check calendar",
      completed: false,
      completedAt: null,
    });
    expect((await service.listReceipts(context))[0]).toMatchObject({
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      operation: "inbox_save",
    });

    await expect(service.inboxReader.read(context)).resolves.toEqual({
      state: "ready",
      records: [
        expect.objectContaining({
          id: inboxRow.id,
          title: "Call the dentist",
          time: "08:30",
        }),
      ],
    });
    await expect(service.routineReader.read(context)).resolves.toEqual({
      state: "ready",
      records: [
        expect.objectContaining({
          id: runRow.id,
          routineId: routineRow.id,
          title: "Morning reset",
        }),
      ],
    });
    expect(
      mock.queries.every((query) =>
        query.filters.some(
          ([field, value]) =>
            field === "household_id" && value === "household-a",
        ),
      ),
    ).toBe(true);
  });

  it("returns sanitized unavailable, access-loss, and generic reader states", async () => {
    const unavailable = createLifePlanningService(null);
    await expect(unavailable.inboxReader.read(context)).resolves.toEqual({
      state: "unavailable",
      message: "Inbox is not connected.",
    });

    const secret = "Private oncology appointment";
    const access = createLifePlanningService(
      mockClient({
        table: () => ({
          data: null,
          error: { message: `SOURCE_UNAVAILABLE ${secret}` },
        }),
      }).client,
    );
    const accessResult = await access.inboxReader.read(context);
    expect(accessResult).toEqual({ state: "access-loss" });
    expect(JSON.stringify(accessResult)).not.toContain(secret);
    await expect(access.listInbox(context)).rejects.toBeInstanceOf(
      LifePlanningAccessError,
    );

    const failed = createLifePlanningService(
      mockClient({
        table: () => ({
          data: null,
          error: { message: `database exploded ${secret}` },
        }),
      }).client,
    );
    await expect(failed.routineReader.read(context)).resolves.toEqual({
      state: "error",
      message: "Routines could not be loaded.",
    });
  });

  it("maps stale, request-reuse, and access failures to explicit safe errors", async () => {
    for (const [message, errorType] of [
      ["CONFLICT", LifePlanningConflictError],
      ["REQUEST_REUSED", LifePlanningRequestConflictError],
      ["ACTIVE_MEMBERSHIP_REQUIRED secret title", LifePlanningAccessError],
    ] as const) {
      const service = createLifePlanningService(
        mockClient({
          rpc: () => ({ data: null, error: { message } }),
        }).client,
      );
      let caught: unknown;
      try {
        await service.saveInbox(
          context,
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          saveInput(),
        );
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(errorType);
      expect(String((caught as Error).message)).not.toContain("secret title");
    }
  });

  it("aborts stale reads and clears prior context before returning new data", async () => {
    let calls = 0;
    const mock = mockClient({
      table: (_table, signal) => {
        calls += 1;
        if (calls > 1) return { data: [], error: null };
        return new Promise((resolve, reject) => {
          signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
          void resolve;
        });
      },
    });
    const service = createLifePlanningService(mock.client);
    const stale = service.listInbox(context);
    const current = service.listInbox({
      ...context,
      householdId: "household-b",
      userId: "user-b",
      viewerId: "user-b",
    });
    await expect(current).resolves.toEqual([]);
    await expect(stale).rejects.toBeInstanceOf(LifePlanningContextChangedError);
  });

  it("guards realtime callbacks and removes channels on cleanup or context change", async () => {
    const mock = mockClient();
    const service = createLifePlanningService(mock.client);
    const changed = vi.fn();
    const stop = service.routineReader.subscribe?.(context, changed);
    expect(mock.channelHandlers).toHaveLength(2);
    mock.channelHandlers.forEach((handler) => handler());
    expect(changed).toHaveBeenCalledTimes(2);
    stop?.();
    mock.channelHandlers.forEach((handler) => handler());
    expect(changed).toHaveBeenCalledTimes(2);
    expect(mock.removeChannel).toHaveBeenCalledTimes(1);

    service.inboxReader.subscribe?.(context, changed);
    await service.listInbox({
      ...context,
      householdId: "household-b",
      userId: "user-b",
      viewerId: "user-b",
    });
    expect(mock.removeChannel).toHaveBeenCalledTimes(2);
    service.clearContext();
  });
});
