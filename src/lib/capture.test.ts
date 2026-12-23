import { describe, expect, it, vi } from "vitest";
import { createFitnessPreview } from "./fitness";
import { createHomePreview } from "./homePreview";
import { createNotesPreviewService } from "./notesPreview";
import {
  CaptureError,
  createFitnessPlanCaptureAdapter,
  createHomeTaskCaptureAdapter,
  createLocalCaptureService,
  createNoteCaptureAdapter,
  validateCaptureCommand,
  type CaptureAdapter,
  type CaptureCommand,
  type CaptureDestination,
} from "./capture";

const requestIds = [
  "10000000-0000-4000-8000-000000000001",
  "10000000-0000-4000-8000-000000000002",
  "10000000-0000-4000-8000-000000000003",
  "10000000-0000-4000-8000-000000000004",
  "10000000-0000-4000-8000-000000000005",
  "10000000-0000-4000-8000-000000000006",
];

function command(overrides: Partial<CaptureCommand> = {}): CaptureCommand {
  return {
    requestId: requestIds[0],
    title: "Call the dentist",
    details: "",
    destination: "inbox",
    visibility: "personal",
    date: null,
    time: null,
    timezone: "America/Chicago",
    estimatedMinutes: null,
    assigneeId: null,
    destinationConfirmed: false,
    visibilityConfirmed: false,
    ...overrides,
  };
}

describe("capture command validation", () => {
  it("requires only a title for an Inbox capture", async () => {
    const service = createLocalCaptureService();
    const input = command();

    await expect(service.capture(input)).resolves.toEqual({
      requestId: input.requestId,
      destination: "inbox",
      recordId: input.requestId,
      path: "/local/add",
      version: 1,
    });
    expect(service.listInbox()).toEqual([input]);
  });

  it("validates every destination without claiming unsupported adapters", () => {
    const destinations: CaptureDestination[] = [
      "inbox",
      "home-task",
      "note",
      "fitness-plan",
      "health-appointment",
      "travel-item",
    ];
    destinations.forEach((destination, index) =>
      expect(() =>
        validateCaptureCommand(
          command({
            requestId: requestIds[index],
            destination,
            destinationConfirmed: destination === "health-appointment",
            date: [
              "fitness-plan",
              "health-appointment",
              "travel-item",
            ].includes(destination)
              ? "2026-10-02"
              : null,
            time: destination === "health-appointment" ? "09:30" : null,
          }),
        ),
      ).not.toThrow(),
    );
    const service = createLocalCaptureService();
    expect(service.supports("inbox")).toBe(true);
    expect(service.supports("health-appointment")).toBe(false);
    expect(service.supports("travel-item")).toBe(false);
  });

  it("preserves valid commands for destinations without safe local adapters", async () => {
    const service = createLocalCaptureService();
    const health = command({
      destination: "health-appointment",
      destinationConfirmed: true,
      date: "2026-10-02",
      time: "09:30",
    });
    await expect(service.capture(health)).rejects.toMatchObject({
      code: "UNSUPPORTED_DESTINATION",
    } satisfies Partial<CaptureError>);
    expect(service.getCommand(health.requestId)).toEqual(health);
  });

  it("requires explicit confirmation for sharing and Health selection", () => {
    expect(() =>
      validateCaptureCommand(
        command({ visibility: "household", visibilityConfirmed: false }),
      ),
    ).toThrowError(/explicit visibility confirmation/i);
    expect(() =>
      validateCaptureCommand(
        command({
          destination: "health-appointment",
          date: "2026-10-02",
          time: "09:30",
          destinationConfirmed: false,
        }),
      ),
    ).toThrowError(/selected explicitly/i);
  });

  it.each([
    [{ destination: "calendar" }, /invalid types or values/],
    [{ visibility: "everyone" }, /invalid types or values/],
    [{ requestId: "retry-1" }, /UUID/],
    [{ title: "   " }, /title/],
    [{ date: "2026-02-30" }, /date/],
    [{ time: "25:00", date: "2026-10-02" }, /time/],
    [{ time: "09:30" }, /requires a date/],
    [{ timezone: "Central-ish" }, /time zone/],
    [{ estimatedMinutes: 0 }, /Estimated minutes/],
    [{ estimatedMinutes: 1.5 }, /whole number/],
    [{ assigneeId: "contains spaces" }, /Assignee/],
  ])("rejects malformed capture input %#", (overrides, expected) => {
    expect(() =>
      validateCaptureCommand(command(overrides as Partial<CaptureCommand>)),
    ).toThrowError(expected as RegExp);
  });
});

describe("local capture idempotency", () => {
  it("shares concurrent work and returns one stable receipt", async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const adapter: CaptureAdapter = {
      capture: vi.fn(async (input) => {
        await blocked;
        return { recordId: input.requestId, path: "/saved", version: 1 };
      }),
    };
    const service = createLocalCaptureService({ "home-task": adapter });
    const input = command({
      destination: "home-task",
      visibility: "household",
      visibilityConfirmed: true,
    });
    const first = service.capture(input);
    const second = service.capture({ ...input });
    release();

    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ recordId: input.requestId }),
      expect.objectContaining({ recordId: input.requestId }),
    ]);
    expect(adapter.capture).toHaveBeenCalledTimes(1);
    await service.capture(input);
    expect(adapter.capture).toHaveBeenCalledTimes(1);
  });

  it("freezes request content and preserves a failed command for retry", async () => {
    const adapter: CaptureAdapter = {
      capture: vi
        .fn()
        .mockRejectedValueOnce(new Error("Preview offline"))
        .mockResolvedValueOnce({
          recordId: requestIds[0],
          path: "/saved",
          version: 1,
        }),
    };
    const service = createLocalCaptureService({ "home-task": adapter });
    const input = command({
      destination: "home-task",
      visibility: "household",
      visibilityConfirmed: true,
    });

    await expect(service.capture(input)).rejects.toThrow("Preview offline");
    expect(service.getCommand(input.requestId)).toEqual(input);
    await expect(
      service.capture({ ...input, title: "Different title" }),
    ).rejects.toMatchObject({
      code: "REQUEST_REUSED",
    } satisfies Partial<CaptureError>);
    await expect(service.capture(input)).resolves.toMatchObject({
      recordId: input.requestId,
    });
    expect(adapter.capture).toHaveBeenNthCalledWith(2, input);
  });
});

describe("fictional destination adapters", () => {
  it("creates an idempotent household Home task through the preview service", async () => {
    const preview = createHomePreview();
    const adapter = createHomeTaskCaptureAdapter({
      service: preview.service,
      householdId: "preview",
    });
    const service = createLocalCaptureService({ "home-task": adapter });
    const input = command({
      destination: "home-task",
      visibility: "household",
      visibilityConfirmed: true,
      date: "2026-10-02",
      assigneeId: "alex",
      repeat: "daily",
    });

    const receipt = await service.capture(input);
    expect(receipt.path).toMatch(/^\/local\/home\/maintenance\//);
    const data = await preview.service.load("preview");
    expect(
      data.plans.filter((plan) => plan.title === input.title),
    ).toHaveLength(1);
    expect(
      data.plans.find((plan) => plan.title === input.title)?.repeat_unit,
    ).toBe("days");
    expect(
      data.occurrences.find((item) =>
        data.plans.some(
          (plan) => plan.id === item.plan_id && plan.title === input.title,
        ),
      )?.due_date,
    ).toBe(input.date);
    await service.capture(input);
    expect(
      (await preview.service.load("preview")).plans.filter(
        (plan) => plan.title === input.title,
      ),
    ).toHaveLength(1);
  });

  it("creates household Notes with a stable record path", async () => {
    const notes = createNotesPreviewService();
    const service = createLocalCaptureService({
      note: createNoteCaptureAdapter({
        service: notes.service,
        householdId: "preview-household",
      }),
    });
    const input = command({
      destination: "note",
      visibility: "household",
      visibilityConfirmed: true,
      details: "Ask about weekend availability.",
    });

    await expect(service.capture(input)).resolves.toMatchObject({
      recordId: input.requestId,
      path: `/local/notes/${input.requestId}`,
    });
    expect((await notes.service.get(input.requestId))?.blocks[0].text).toBe(
      "Call the dentist\n\nAsk about weekend availability.",
    );
  });

  it("creates private Fitness plans and rejects dishonest source mappings", async () => {
    const fitness = createFitnessPreview();
    const service = createLocalCaptureService({
      "fitness-plan": createFitnessPlanCaptureAdapter({
        service: fitness,
        householdId: "preview",
      }),
    });
    const input = command({
      destination: "fitness-plan",
      date: "2026-10-02",
      estimatedMinutes: 25,
    });
    await expect(service.capture(input)).resolves.toMatchObject({
      destination: "fitness-plan",
      recordId: input.requestId,
      version: 1,
    });
    expect(await fitness.load("preview")).toEqual([
      expect.objectContaining({ title: input.title, minutes: 25 }),
    ]);

    const home = createLocalCaptureService({
      "home-task": createHomeTaskCaptureAdapter({
        service: createHomePreview().service,
        householdId: "preview",
      }),
    });
    await expect(
      home.capture(command({ destination: "home-task" })),
    ).rejects.toMatchObject({
      code: "UNSUPPORTED_FIELDS",
    } satisfies Partial<CaptureError>);
  });
});
