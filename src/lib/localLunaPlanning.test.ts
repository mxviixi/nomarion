import { describe, expect, it } from "vitest";
import type { RoutineTemplate } from "./dailyPlanning";
import {
  createLocalLunaPlanningService,
  type LocalLunaPlanningDraft,
} from "./localLunaPlanning";

const ids = [
  "10000000-0000-4000-8000-000000000001",
  "10000000-0000-4000-8000-000000000002",
  "10000000-0000-4000-8000-000000000003",
  "10000000-0000-4000-8000-000000000004",
  "10000000-0000-4000-8000-000000000005",
  "10000000-0000-4000-8000-000000000006",
  "10000000-0000-4000-8000-000000000007",
  "10000000-0000-4000-8000-000000000008",
];

const inbox: LocalLunaPlanningDraft = {
  action: "inbox.capture",
  sensitivity: "standard",
  title: "Call the dentist",
  details: "Ask about next month.",
  visibility: "personal",
  date: null,
  time: null,
  timezone: "America/Chicago",
  estimatedMinutes: 10,
  assigneeId: null,
};

const routine: RoutineTemplate = {
  id: "morning-reset",
  version: 1,
  title: "Morning reset",
  timezone: "America/Chicago",
  visibility: "personal",
  estimatedMinutes: 15,
  recurrence: { kind: "weekdays" },
  steps: [
    { id: "water", title: "Drink water" },
    { id: "review", title: "Review Today" },
  ],
  archived: false,
};

describe("local Luna planning proposals", () => {
  it("builds a frozen Inbox proposal and requires explicit review", () => {
    const service = createLocalLunaPlanningService();
    const proposal = service.create({
      proposalId: "proposal-inbox",
      requestId: ids[0],
      draft: inbox,
    });

    expect(proposal.review).toEqual({
      destination: "Inbox",
      visibility: "personal",
      date: null,
      time: null,
      affectedItemCount: 1,
    });
    expect(Object.isFrozen(proposal)).toBe(true);
    expect(Object.isFrozen(proposal.draft)).toBe(true);
    expect(() =>
      service.confirm("proposal-inbox", 1, {
        reviewed: false,
      } as unknown as { reviewed: true }),
    ).toThrowError(
      expect.objectContaining({ code: "REVIEW_REQUIRED" }) as Error,
    );

    const execution = service.confirm("proposal-inbox", 1, {
      reviewed: true,
    });
    expect(execution.command).toEqual({
      kind: "capture",
      command: expect.objectContaining({
        requestId: ids[0],
        destination: "inbox",
        title: "Call the dentist",
      }),
    });
    expect(service.get("proposal-inbox")?.status).toBe("confirmed");
  });

  it("constructs a household Home task with visible date and destination", () => {
    const service = createLocalLunaPlanningService();
    const proposal = service.create({
      proposalId: "proposal-home",
      requestId: ids[1],
      draft: {
        action: "home.capture-task",
        sensitivity: "standard",
        title: "Replace the filter",
        details: "Hallway unit",
        date: "2026-10-02",
        timezone: "America/Chicago",
        assigneeId: "alex",
      },
    });
    expect(proposal.review).toEqual({
      destination: "Home",
      visibility: "household",
      date: "2026-10-02",
      time: null,
      affectedItemCount: 1,
    });
    expect(
      service.confirm("proposal-home", 1, { reviewed: true }).command,
    ).toEqual({
      kind: "capture",
      command: expect.objectContaining({
        destination: "home-task",
        visibility: "household",
        visibilityConfirmed: true,
      }),
    });
  });

  it("emits capacity and deduplicated recovery commands", () => {
    const service = createLocalLunaPlanningService();
    service.create({
      proposalId: "capacity",
      requestId: ids[2],
      draft: {
        action: "today.update-capacity",
        sensitivity: "standard",
        capacity: { maxItems: 3, maxMinutes: 90 },
      },
    });
    expect(service.confirm("capacity", 1, { reviewed: true }).command).toEqual({
      kind: "capacity",
      command: {
        requestId: ids[2],
        action: "update-daily-capacity",
        capacity: { maxItems: 3, maxMinutes: 90 },
      },
    });

    const recovery = service.create({
      proposalId: "recovery",
      requestId: ids[3],
      draft: {
        action: "today.recover-overdue",
        sensitivity: "standard",
        recoveryAction: "reschedule",
        sourceKeys: ["home:one", "home:one", "fitness:two"],
        today: "2026-09-27",
        rescheduleDate: "2026-10-01",
        visibility: "mixed",
      },
    });
    expect(recovery.review.affectedItemCount).toBe(2);
    expect(service.confirm("recovery", 1, { reviewed: true }).command).toEqual({
      kind: "recovery",
      command: {
        requestId: ids[3],
        action: "reschedule",
        sourceKeys: ["home:one", "fitness:two"],
        today: "2026-09-27",
        rescheduleDate: "2026-10-01",
      },
    });
  });

  it("constructs schedule, snooze, and clear reminder commands", () => {
    const service = createLocalLunaPlanningService();
    const drafts: LocalLunaPlanningDraft[] = [
      {
        action: "reminder.schedule",
        sensitivity: "standard",
        reminderId: "call-reminder",
        sourceKey: "home:call",
        dueAt: "2026-09-27T15:00:00-05:00",
        timezone: "America/Chicago",
      },
      {
        action: "reminder.snooze",
        sensitivity: "standard",
        reminderId: "call-reminder",
        dueAt: "2026-09-27T16:00:00-05:00",
        timezone: "America/Chicago",
      },
      {
        action: "reminder.clear",
        sensitivity: "standard",
        reminderId: "call-reminder",
      },
    ];
    drafts.forEach((draft, index) => {
      const proposalId = `reminder-${index}`;
      service.create({ proposalId, requestId: ids[index + 4], draft });
      const execution = service.confirm(proposalId, 1, { reviewed: true });
      expect(execution.command.kind).toBe("reminder");
      if (execution.command.kind !== "reminder") {
        throw new Error("Expected a reminder execution command.");
      }
      expect(execution.command.command.action).toBe(
        ["schedule", "snooze", "clear"][index],
      );
    });
  });

  it("constructs routine create, ensure-run, and run mutation commands", () => {
    const service = createLocalLunaPlanningService();
    const cases: Array<{
      proposalId: string;
      requestId: string;
      draft: LocalLunaPlanningDraft;
      kind: string;
    }> = [
      {
        proposalId: "routine-create",
        requestId: ids[0],
        draft: {
          action: "routine.create",
          sensitivity: "standard",
          template: routine,
        },
        kind: "routine-create",
      },
      {
        proposalId: "routine-run-ensure",
        requestId: ids[1],
        draft: {
          action: "routine.ensure-run",
          sensitivity: "standard",
          template: routine,
          localDate: "2026-09-29",
        },
        kind: "routine-ensure-run",
      },
      {
        proposalId: "routine-step",
        requestId: ids[2],
        draft: {
          action: "routine.run",
          sensitivity: "standard",
          runAction: "complete-step",
          runId: "morning-reset:2026-09-29",
          stepId: "water",
          visibility: "personal",
        },
        kind: "routine-run",
      },
    ];

    cases.forEach(({ proposalId, requestId, draft, kind }) => {
      const proposal = service.create({ proposalId, requestId, draft });
      expect(proposal.review.destination).toBe("Routines");
      expect(
        service.confirm(proposalId, 1, { reviewed: true }).command.kind,
      ).toBe(kind);
    });
  });

  it("freezes request identity across revisions and rejects stale review", () => {
    const service = createLocalLunaPlanningService();
    service.create({
      proposalId: "editable",
      requestId: ids[7],
      draft: inbox,
    });
    const revised = service.revise("editable", 1, {
      ...inbox,
      title: "Call the orthodontist",
    });
    expect(revised.revision).toBe(2);
    expect(revised.requestId).toBe(ids[7]);
    expect(() =>
      service.confirm("editable", 1, { reviewed: true }),
    ).toThrowError(
      expect.objectContaining({ code: "STALE_REVISION" }) as Error,
    );
    expect(service.confirm("editable", 2, { reviewed: true }).command).toEqual(
      expect.objectContaining({
        kind: "capture",
        command: expect.objectContaining({
          requestId: ids[7],
          title: "Call the orthodontist",
        }),
      }),
    );
    expect(() => service.revise("editable", 2, inbox)).toThrowError(
      expect.objectContaining({ code: "ALREADY_CONFIRMED" }) as Error,
    );
  });

  it("rejects Health context and unsupported mutations", () => {
    const service = createLocalLunaPlanningService();
    expect(() =>
      service.create({
        proposalId: "health",
        requestId: ids[0],
        draft: { ...inbox, sensitivity: "health" },
      }),
    ).toThrowError(
      expect.objectContaining({ code: "HEALTH_CONTENT_DENIED" }) as Error,
    );
    expect(() =>
      service.create({
        proposalId: "health-reference",
        requestId: ids[1],
        draft: {
          action: "reminder.schedule",
          sensitivity: "standard",
          reminderId: "private-reminder",
          sourceKey: "health:visit",
          dueAt: "2026-09-27T15:00:00Z",
          timezone: "America/Chicago",
        },
      }),
    ).toThrowError(
      expect.objectContaining({ code: "HEALTH_CONTENT_DENIED" }) as Error,
    );
    expect(() =>
      service.create({
        proposalId: "unsupported",
        requestId: ids[2],
        draft: {
          action: "account.delete",
          sensitivity: "standard",
        } as unknown as LocalLunaPlanningDraft,
      }),
    ).toThrowError(
      expect.objectContaining({ code: "UNSUPPORTED_ACTION" }) as Error,
    );
  });

  it("rejects reused proposal and request identities", () => {
    const service = createLocalLunaPlanningService();
    service.create({
      proposalId: "first",
      requestId: ids[0],
      draft: inbox,
    });
    expect(() =>
      service.create({
        proposalId: "second",
        requestId: ids[0],
        draft: inbox,
      }),
    ).toThrowError(
      expect.objectContaining({ code: "IDENTITY_REUSED" }) as Error,
    );
  });
});
