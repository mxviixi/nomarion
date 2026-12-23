import { describe, expect, it, vi } from "vitest";
import type { CaptureCommand } from "./capture";
import { createConnectedCaptureService } from "./connectedCapture";
import type { FitnessService } from "./fitness";
import type { HomeService } from "./homeTypes";
import type { LifePlanningService } from "./lifePlanning";
import type { NotesService } from "./notes";

const requestId = "11111111-1111-4111-8111-111111111111";

function command(overrides: Partial<CaptureCommand> = {}): CaptureCommand {
  return {
    requestId,
    title: "Remember this",
    details: "Details",
    destination: "inbox",
    visibility: "personal",
    date: null,
    time: null,
    timezone: "America/Chicago",
    estimatedMinutes: null,
    assigneeId: null,
    destinationConfirmed: true,
    visibilityConfirmed: false,
    ...overrides,
  };
}

function setup() {
  const saveInbox = vi.fn(async (_context, _request, input) => ({
    ...input,
    householdId: "house",
    ownerId: "person",
    state: "open",
    createdAt: "2026-09-27T00:00:00Z",
    updatedAt: "2026-09-27T00:00:00Z",
    version: 1,
  }));
  const mutate = vi.fn(async () => ({ id: "home-plan" }));
  const create = vi.fn(async (_household, id) => ({
    id,
    revision: 1,
  }));
  const save = vi.fn(async (_household, entry) => ({
    ...entry,
    version: 1,
  }));
  const service = createConnectedCaptureService({
    life: { saveInbox } as unknown as LifePlanningService,
    home: { mutate } as unknown as HomeService,
    notes: { create } as unknown as NotesService,
    fitness: { save } as unknown as FitnessService,
    context: {
      householdId: "house",
      userId: "person",
      viewerId: "person",
    },
  });
  return { service, saveInbox, mutate, create, save };
}

describe("connected capture adapters", () => {
  it("saves personal Inbox durably and replays the exact request once", async () => {
    const { service, saveInbox } = setup();
    const input = command();
    const first = await service.capture(input);
    const retry = await service.capture({ ...input });
    expect(first).toEqual(retry);
    expect(first.path).toBe("/add");
    expect(saveInbox).toHaveBeenCalledTimes(1);
    expect(saveInbox).toHaveBeenCalledWith(
      expect.objectContaining({ householdId: "house", userId: "person" }),
      requestId,
      expect.objectContaining({ visibility: "personal", id: requestId }),
    );
  });

  it("requires explicit household visibility for Home and uses live routes", async () => {
    const { service, mutate } = setup();
    const receipt = await service.capture(
      command({
        destination: "home-task",
        visibility: "household",
        visibilityConfirmed: true,
      }),
    );
    expect(receipt.path).toBe("/apps/home/maintenance/home-plan");
    expect(mutate).toHaveBeenCalledWith(
      "house",
      requestId,
      "plan_save",
      expect.objectContaining({ title: "Remember this" }),
    );
  });

  it("rejects unsupported private/shared combinations before persistence", async () => {
    const { service, mutate } = setup();
    await expect(
      service.capture(
        command({ destination: "home-task", visibility: "personal" }),
      ),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_FIELDS" });
    expect(mutate).not.toHaveBeenCalled();
  });

  it("uses frozen identifiers for exact household note retries", async () => {
    const { service, create } = setup();
    await service.capture(
      command({
        destination: "note",
        visibility: "household",
        visibilityConfirmed: true,
      }),
    );
    expect(create).toHaveBeenCalledWith(
      "house",
      requestId,
      requestId,
      "Remember this\n\nDetails",
    );
  });
});
