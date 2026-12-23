import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  newMutation,
  draftKey,
  readDraft,
  writeDraft,
  clearNoteDrafts,
} from "./notes";
import { previewHousehold, previewUser } from "./notesPreview";
import { LocalDemoProvider, useLocalDemo } from "./localDemo";

afterEach(() => {
  cleanup();
  clearNoteDrafts();
  sessionStorage.clear();
});

function DemoProbe() {
  const demo = useLocalDemo();
  const [showDetail, setShowDetail] = useState(true);
  return (
    <div>
      <span>{demo.householdName}</span>
      <span data-testid="tasks">{demo.dueTasks.length}</span>
      <span data-testid="pinned">
        {demo.pinnedNotes
          .map((note) => `${note.title}:${note.openItems}`)
          .join(",")}
      </span>
      <button onClick={() => setShowDetail((value) => !value)}>Navigate</button>
      <button onClick={demo.reset}>Reset demo</button>
      {showDetail && <NoteAction />}
    </div>
  );
}

function NoteAction() {
  const demo = useLocalDemo();
  return (
    <button
      onClick={async () => {
        const note = await demo.notes.service.get(
          "10000000-0000-4000-8000-000000000003",
        );
        const item = note!.blocks.find((block) => block.kind === "check")!;
        await demo.notes.service.mutate(
          note!.id,
          newMutation("check", item.check_version, true, item.id),
        );
      }}
    >
      Complete checklist item
    </button>
  );
}

function ContextProbe() {
  const demo = useLocalDemo();
  return (
    <div>
      <span>{demo.ready ? "Ready" : "Loading replacement"}</span>
      <span>{demo.accountName}</span>
      <span>{demo.householdName}</span>
      <span>{demo.inboxItems.map((item) => item.title).join(",")}</span>
      <button
        onClick={() =>
          void demo.capture({
            requestId: crypto.randomUUID(),
            title: "Prior private item",
            details: "",
            destination: "inbox",
            visibility: "personal",
            date: null,
            time: null,
            timezone: demo.timezone,
            estimatedMinutes: null,
            assigneeId: null,
            destinationConfirmed: true,
            visibilityConfirmed: false,
          })
        }
      >
        Add private item
      </button>
      <button onClick={demo.simulateAccountSwitch}>Switch account</button>
      <button onClick={demo.simulateHouseholdSwitch}>Switch household</button>
    </div>
  );
}

function RoutinePersistenceProbe() {
  const demo = useLocalDemo();
  const runs = Object.values(demo.planning.routineRuns);
  return (
    <div>
      <span data-testid="routine-runs">
        {runs.map((run) => `${run.title}:${run.state}`).join(",")}
      </span>
      <button onClick={() => demo.createRoutine("Reload reset", ["Pause"])}>
        Create routine
      </button>
      <button
        disabled={!runs[0]}
        onClick={() => demo.updateRoutineRun(runs[0].id, "complete")}
      >
        Complete routine
      </button>
      <button onClick={demo.reset}>Reset routines</button>
    </div>
  );
}

describe("LocalDemoProvider", () => {
  it("keeps fictional household changes while child routes unmount", async () => {
    render(
      <LocalDemoProvider>
        <DemoProbe />
      </LocalDemoProvider>,
    );
    expect(await screen.findByText("Maple household")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("pinned")).toHaveTextContent("This week:4"),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Complete checklist item" }),
      );
    });
    await waitFor(() =>
      expect(screen.getByTestId("pinned")).toHaveTextContent("This week:3"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
    fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
    expect(screen.getByTestId("pinned")).toHaveTextContent("This week:3");
  });

  it("restores the initial fictional records only after explicit reset", async () => {
    const fictionalDraft = draftKey(
      previewUser,
      previewHousehold,
      "new",
      "body",
    );
    const otherDraft = draftKey(
      "another-user",
      "another-household",
      "new",
      "body",
    );
    writeDraft(fictionalDraft, { text: "Fictional unsaved note", expected: 0 });
    writeDraft(otherDraft, { text: "Unrelated draft", expected: 0 });
    render(
      <LocalDemoProvider>
        <DemoProbe />
      </LocalDemoProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("pinned")).toHaveTextContent("This week:4"),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Complete checklist item" }),
      );
    });
    await waitFor(() =>
      expect(screen.getByTestId("pinned")).toHaveTextContent("This week:3"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset demo" }));
    await waitFor(() =>
      expect(screen.getByTestId("pinned")).toHaveTextContent("This week:4"),
    );
    expect(screen.getByTestId("tasks")).toHaveTextContent("1");
    expect(readDraft(fictionalDraft)).toBeNull();
    expect(readDraft(otherDraft)?.text).toBe("Unrelated draft");
  });

  it("clears old content for distinct account and household switches while loading", async () => {
    render(
      <LocalDemoProvider>
        <ContextProbe />
      </LocalDemoProvider>,
    );
    await screen.findByText("Ready");
    fireEvent.click(screen.getByRole("button", { name: "Add private item" }));
    expect(await screen.findByText("Prior private item")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
    expect(screen.getByText("Loading replacement")).toBeVisible();
    expect(screen.queryByText("Prior private item")).not.toBeInTheDocument();
    expect(screen.getByText("Jordan")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Switch household" }));
    expect(screen.getByText("Loading replacement")).toBeVisible();
    expect(screen.queryByText("Prior private item")).not.toBeInTheDocument();
    expect(screen.getByText("Cedar household")).toBeVisible();
    await waitFor(() => expect(screen.getByText("Ready")).toBeVisible());
    expect(screen.queryByText("Maple household")).not.toBeInTheDocument();
  });

  it("restores fictional routines after remount and reset clears the session boundary", async () => {
    const first = render(
      <LocalDemoProvider>
        <RoutinePersistenceProbe />
      </LocalDemoProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Create routine" }));
    await waitFor(() =>
      expect(screen.getByTestId("routine-runs")).toHaveTextContent(
        "Reload reset:open",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Complete routine" }));
    await waitFor(() =>
      expect(screen.getByTestId("routine-runs")).toHaveTextContent(
        "Reload reset:complete",
      ),
    );
    first.unmount();

    const reloaded = render(
      <LocalDemoProvider>
        <RoutinePersistenceProbe />
      </LocalDemoProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("routine-runs")).toHaveTextContent(
        "Reload reset:complete",
      ),
    );
    expect(
      screen.getByTestId("routine-runs").textContent?.split(","),
    ).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Reset routines" }));
    await waitFor(() =>
      expect(screen.getByTestId("routine-runs")).toBeEmptyDOMElement(),
    );
    reloaded.unmount();

    render(
      <LocalDemoProvider>
        <RoutinePersistenceProbe />
      </LocalDemoProvider>,
    );
    expect(screen.getByTestId("routine-runs")).toBeEmptyDOMElement();
  });
});
