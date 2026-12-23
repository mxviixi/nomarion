import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FitnessWorkspace } from "./FitnessPage";
import {
  createFitnessPreview,
  localDate,
  newEntry,
  type FitnessService,
} from "../lib/fitness";
import { FitnessTimer } from "../components/fitness/FitnessTimer";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
async function openLog() {
  await screen.findByRole("button", { name: "Log workout" });
  fireEvent.click(screen.getByRole("button", { name: "Log workout" }));
  fireEvent.change(screen.getByLabelText("Workout name"), {
    target: { value: "Evening walk" },
  });
}
describe("Fitness workspace", () => {
  it("retains a failed save, retries the same record, and reloads saved history", async () => {
    const service = createFitnessPreview();
    const save = vi
      .spyOn(service, "save")
      .mockRejectedValueOnce(new Error("Offline"));
    render(<FitnessWorkspace household="a" service={service} />);
    await openLog();
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Workout name")).toHaveValue("Evening walk");
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(save.mock.calls[0][1].id).toBe(save.mock.calls[1][1].id);
    fireEvent.click(screen.getByRole("button", { name: "Progress" }));
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    expect(
      screen.getByRole("heading", { name: "Evening walk" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload records" }));
    await screen.findByRole("heading", { name: "Evening walk" });
    expect(await service.load("a")).toHaveLength(1);
  });
  it("logs a planned workout with its source and updates a measurable goal", async () => {
    const service = createFitnessPreview();
    const plan = await service.save("a", {
      ...newEntry("plan"),
      title: "Strength",
    });
    render(<FitnessWorkspace household="a" service={service} />);
    const heading = await screen.findByRole("heading", { name: "Strength" });
    fireEvent.click(
      within(heading.closest("article")!).getByRole("button", {
        name: "Already done? Log it",
      }),
    );
    expect(screen.getByLabelText("Workout name")).toHaveValue("Strength");
    fireEvent.change(screen.getByLabelText("Actual minutes"), {
      target: { value: "42" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      (await service.load("a")).find((entry) => entry.kind === "workout"),
    ).toMatchObject({ source_plan: plan.id, minutes: 42, date: localDate() });
    fireEvent.click(screen.getByRole("button", { name: "Progress" }));
    fireEvent.click(screen.getByRole("button", { name: "Goals" }));
    fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
    fireEvent.change(screen.getByLabelText("Goal", { exact: true }), {
      target: { value: "Move more" },
    });
    fireEvent.change(screen.getByLabelText("Current progress"), {
      target: { value: "4" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
    await screen.findByRole("progressbar", { name: "Move more progress" });
    fireEvent.click(screen.getByRole("button", { name: "Update progress" }));
    fireEvent.change(screen.getByLabelText("Current progress"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
    await screen.findByText("Achieved");
  });
  it("does not show stale records after a failed reload or scope replacement", async () => {
    const service = createFitnessPreview();
    await service.save("a", { ...newEntry("plan"), title: "Private session" });
    const { rerender } = render(
      <FitnessWorkspace key="a" household="a" service={service} />,
    );
    await screen.findByRole("heading", { name: "Private session" });
    vi.spyOn(service, "load").mockRejectedValueOnce(
      new Error("Membership required"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reload records" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Private session")).not.toBeInTheDocument();
    let resolve!: (value: Awaited<ReturnType<FitnessService["load"]>>) => void;
    const pending = {
      ...service,
      load: () =>
        new Promise<Awaited<ReturnType<FitnessService["load"]>>>((done) => {
          resolve = done;
        }),
    };
    rerender(
      <FitnessWorkspace key="pending" household="pending" service={pending} />,
    );
    rerender(
      <FitnessWorkspace
        key="b"
        household="b"
        service={createFitnessPreview()}
      />,
    );
    resolve([{ ...newEntry("plan"), title: "Wrong household" }]);
    await screen.findByText(
      "No workout planned. Start or log any movement you do today.",
    );
    expect(screen.queryByText("Wrong household")).not.toBeInTheDocument();
  });
});
it("stopwatch pauses, resumes and logs elapsed minutes", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));
  const onLog = vi.fn();
  render(<FitnessTimer onLog={onLog} />);
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  vi.setSystemTime(new Date("2026-09-15T12:01:30Z"));
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(screen.getByRole("timer")).toHaveTextContent("01:30");
  vi.setSystemTime(new Date("2026-09-15T12:04:00Z"));
  fireEvent.click(screen.getByRole("button", { name: "Resume" }));
  vi.setSystemTime(new Date("2026-09-15T12:04:30Z"));
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(screen.getByRole("timer")).toHaveTextContent("02:00");
  fireEvent.click(screen.getByRole("button", { name: "Finish & log" }));
  expect(onLog).toHaveBeenCalledWith(2, 120);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(screen.getByRole("timer")).toHaveTextContent("00:00");
});

it("opens Today with immediate actions and keeps journal views secondary", async () => {
  const service = createFitnessPreview();
  await service.save("a", { ...newEntry("plan"), title: "Today strength" });
  render(<FitnessWorkspace household="a" service={service} />);
  expect(
    await screen.findByRole("button", { name: "Start workout" }),
  ).toBeEnabled();
  expect(screen.getByRole("button", { name: "Log workout" })).toBeEnabled();
  expect(
    screen.getByRole("heading", { name: "Today strength" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Weekly workout plan" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "History" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Plan" }));
  expect(
    screen.getByRole("region", { name: "Weekly workout plan" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Progress" }));
  expect(
    screen.getByRole("region", { name: "Workout history" }),
  ).toBeInTheDocument();
});

it("retains one session identity through navigation, canceled confirmation and failed save", async () => {
  const service = createFitnessPreview();
  const save = vi
    .spyOn(service, "save")
    .mockRejectedValueOnce(new Error("Offline"));
  render(<FitnessWorkspace household="a" service={service} />);
  fireEvent.click(await screen.findByRole("button", { name: "Start workout" }));
  vi.useFakeTimers();
  const now = Date.now();
  vi.setSystemTime(now + 90000);
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(
    screen.getByRole("button", { name: "Resume session" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Running · not logged yet")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Resume session" }));
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  fireEvent.click(screen.getByRole("button", { name: "Plan" }));
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(screen.getByText("Paused · not logged yet")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Resume session" }));
  fireEvent.click(screen.getByRole("button", { name: "Finish & log" }));
  expect(screen.getByLabelText("Actual minutes")).toHaveValue(2);
  fireEvent.change(screen.getByLabelText("Workout name"), {
    target: { value: "Timed walk" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Finish & log" }));
  expect(screen.getByLabelText("Workout name")).toHaveValue("Timed walk");
  vi.useRealTimers();
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(save.mock.calls[0][1].id).toBe(save.mock.calls[1][1].id);
  expect(await service.load("a")).toHaveLength(1);
  expect(
    screen.queryByRole("button", { name: "Resume session" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Finish & log" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Done today" })).toHaveTextContent(
    "Timed walk",
  );
});

it("keeps plan details and completion linkage when timing today's workout", async () => {
  const service = createFitnessPreview();
  const plan = await service.save("a", {
    ...newEntry("plan"),
    title: "Strength circuit",
    details: "Squats and push-ups",
  });
  render(<FitnessWorkspace household="a" service={service} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Start this workout" }),
  );
  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + 120000);
  fireEvent.click(screen.getByRole("button", { name: "Finish & log" }));
  expect(screen.getByLabelText("Workout name")).toHaveValue("Strength circuit");
  expect(screen.getByLabelText("Exercises & notes (optional)")).toHaveValue(
    "Squats and push-ups",
  );
  vi.useRealTimers();
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  const logs = (await service.load("a")).filter(
    (entry) => entry.kind === "workout",
  );
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ source_plan: plan.id, minutes: 2 });
  expect(
    screen.queryByRole("button", { name: "Start this workout" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "View workout" }),
  ).toBeInTheDocument();
});

it("recovers a lost response with edited values without losing the draft or duplicating the workout", async () => {
  const service = createFitnessPreview();
  const realSave = service.save.bind(service);
  const save = vi
    .spyOn(service, "save")
    .mockImplementationOnce(async (household, entry) => {
      await realSave(household, entry);
      throw new Error("Connection lost");
    });
  render(<FitnessWorkspace household="a" service={service} />);
  await openLog();
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await screen.findByRole("alert");
  fireEvent.change(screen.getByLabelText("Workout name"), {
    target: { value: "Walk with revised notes" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Recover latest version" }),
  );
  await screen.findByText("Currently saved version");
  expect(screen.getByLabelText("Workout name")).toHaveValue(
    "Walk with revised notes",
  );
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(save.mock.calls[1][1]).toMatchObject({
    id: save.mock.calls[0][1].id,
    version: 1,
  });
  expect(await service.load("a")).toHaveLength(1);
});

it("invalid intervals cannot appear complete or exceed the log duration limit", () => {
  render(<FitnessTimer initialMode="intervals" />);
  fireEvent.change(screen.getByLabelText("Work (seconds)"), {
    target: { value: "0" },
  });
  fireEvent.change(screen.getByLabelText("Rest (seconds)"), {
    target: { value: "0" },
  });
  expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "Complete" }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Work (seconds)"), {
    target: { value: "3600" },
  });
  fireEvent.change(screen.getByLabelText("Rest (seconds)"), {
    target: { value: "3600" },
  });
  fireEvent.change(screen.getByLabelText("Rounds"), {
    target: { value: "100" },
  });
  expect(screen.getByRole("alert")).toHaveTextContent("24 hours");
  expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
});

it("confirms discarding an active timer and preserves it when canceled", () => {
  const discard = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<FitnessTimer autoStart onDiscard={discard} />);
  fireEvent.click(screen.getByRole("button", { name: "Discard session" }));
  expect(discard).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Discard session" }));
  expect(discard).toHaveBeenCalledTimes(1);
});

it("completes a single interval and keeps exact elapsed seconds for the logging confirmation", () => {
  vi.useFakeTimers();
  const onLog = vi.fn();
  render(<FitnessTimer initialMode="intervals" onLog={onLog} />);
  fireEvent.change(screen.getByLabelText("Work (seconds)"), {
    target: { value: "1" },
  });
  fireEvent.change(screen.getByLabelText("Rounds"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByRole("button", { name: "Complete" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Finish & log" }));
  expect(onLog).toHaveBeenCalledWith(1, 1);
});

it("recovers a removed source plan while preserving workout edits", async () => {
  const service = createFitnessPreview();
  const plan = await service.save("a", {
    ...newEntry("plan"),
    title: "Strength",
  });
  const workout = await service.save("a", {
    ...newEntry("workout"),
    title: "Strength done",
    source_plan: plan.id,
  });
  render(<FitnessWorkspace household="a" service={service} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Strength done 30 min" }),
  );
  fireEvent.change(screen.getByLabelText("Workout name"), {
    target: { value: "My updated workout" },
  });
  await service.remove("a", plan);
  await service.save("a", { ...workout, source_plan: null });
  vi.spyOn(service, "save").mockRejectedValueOnce(
    new Error("Plan unavailable"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await screen.findByRole("alert");
  fireEvent.click(
    screen.getByRole("button", { name: "Recover latest version" }),
  );
  await screen.findByText("Currently saved version");
  expect(screen.getByLabelText("Workout name")).toHaveValue(
    "My updated workout",
  );
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect((await service.load("a"))[0]).toMatchObject({
    id: workout.id,
    title: "My updated workout",
    source_plan: null,
  });
});

it("clears unfinished session and draft on household replacement", async () => {
  const service = createFitnessPreview();
  const { rerender } = render(
    <FitnessWorkspace key="a" household="a" service={service} />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Start workout" }));
  fireEvent.click(screen.getByRole("button", { name: "Finish & log" }));
  fireEvent.change(screen.getByLabelText("Workout name"), {
    target: { value: "Private unfinished session" },
  });
  rerender(
    <FitnessWorkspace key="b" household="b" service={createFitnessPreview()} />,
  );
  expect(
    await screen.findByRole("button", { name: "Start workout" }),
  ).toBeEnabled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    screen.queryByText("Private unfinished session"),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume session" }),
  ).not.toBeInTheDocument();
});
