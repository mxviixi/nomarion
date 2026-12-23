import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../App";
import {
  createHomeTaskCaptureAdapter,
  createLocalCaptureService,
  type CaptureCommand,
} from "../lib/capture";
import { createHomePreview } from "../lib/homePreview";
import { LocalDemoProvider } from "../lib/localDemo";
import { LocalToday } from "./LocalToday";

vi.mock("../lib/auth", () => ({
  useAuth: () => ({ user: null, loading: true }),
}));
vi.mock("../lib/supabase", () => ({ isConfigured: false, supabase: null }));

beforeEach(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  HTMLElement.prototype.getClientRects = () => [] as unknown as DOMRectList;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-27T18:00:00Z"));
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function renderDemo(path = "/") {
  vi.stubEnv("MODE", "ios-demo");
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

it("returns private routes to a useful Today screen without authentication", async () => {
  renderDemo("/account");
  const heading = await screen.findByRole("heading", {
    name: "Your life today",
  });
  expect(heading).toHaveFocus();
  expect(
    screen.getByRole("navigation", { name: "Main navigation" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Today" })).toHaveClass("active");
  expect(screen.queryByText("Nomarion")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Current household")).not.toBeInTheDocument();
  expect(screen.queryByText("Connect your household.")).not.toBeInTheDocument();
});

it("keeps the focused tabs available through You and local help", async () => {
  renderDemo();
  fireEvent.click(screen.getByRole("link", { name: "You" }));
  expect(await screen.findByRole("heading", { name: "You" })).toHaveFocus();
  expect(screen.getByRole("link", { name: "You" })).toHaveClass("active");

  fireEvent.click(screen.getByRole("link", { name: "Privacy notice" }));
  expect(
    await screen.findByRole("heading", { name: "Privacy notice" }),
  ).toHaveFocus();
  expect(screen.getByRole("link", { name: "You" })).toHaveClass("active");
  expect(
    screen.getByRole("navigation", { name: "Main navigation" }),
  ).toBeInTheDocument();
});

it("opens the complete Life directory and confirms demo reset", async () => {
  renderDemo("/local/life");
  expect(screen.getByRole("link", { name: /Fitness/ })).toHaveAttribute(
    "href",
    "/local/fitness",
  );
  expect(screen.getByRole("link", { name: /Finance/ })).toHaveAttribute(
    "href",
    "/local/finance",
  );

  fireEvent.click(screen.getByRole("link", { name: "You" }));

  fireEvent.click(screen.getByRole("button", { name: "Reset demo" }));
  expect(
    screen.getByRole("group", { name: "Confirm reset" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reset now" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Demo data reset.",
  );
});

it("builds Today as a cross-domain action feed", async () => {
  renderDemo();
  expect(screen.getByText("Gathering your update…")).toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.queryByText("Gathering your update…"),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("heading", { name: "Next" })).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Later today" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("navigation", { name: "Quick add" }),
  ).toHaveTextContent("TaskNoteWorkoutSupply");
  expect(
    screen.getByRole("link", { name: /Strength workout/ }),
  ).toHaveAttribute("href", "/local/fitness");
  expect(screen.getByRole("link", { name: /Annual physical/ })).toHaveAttribute(
    "href",
    "/local/health",
  );
  const next = screen.getByRole("region", { name: "Next" });
  const later = screen.getByRole("region", { name: "Later today" });
  expect(
    within(later).getByRole("link", { name: /Check in at Casa do Jardim/ }),
  ).toBeInTheDocument();
  expect(
    within(
      screen.getByRole("region", { name: "Protected from overload" }),
    ).getByRole("link", { name: /Strength workout/ }),
  ).toBeInTheDocument();
  expect(
    within(next).queryByRole("link", { name: /Annual physical/ }),
  ).not.toBeInTheDocument();
  expect(
    within(screen.getByRole("region", { name: "Coming up" })).getByRole(
      "link",
      { name: /Annual physical/ },
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: /review ready/i }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Fly to Lisbon/ })).toHaveTextContent(
    "Due today",
  );
  expect(screen.queryByText("Your spaces")).not.toBeInTheDocument();
  expect(screen.queryByText("Swipe for more")).not.toBeInTheDocument();
  expect(screen.queryByText("No upcoming trips")).not.toBeInTheDocument();
});

it("opens a Today task at its completable Home record", async () => {
  renderDemo();
  await screen.findByRole("region", { name: "Next" });
  const taskLink = screen
    .getAllByRole("link")
    .find((link) =>
      link.getAttribute("href")?.startsWith("/local/home/maintenance/"),
    );
  expect(taskLink).toBeDefined();
  fireEvent.click(taskLink!);
  expect(await screen.findByRole("button", { name: "Complete" })).toBeEnabled();
  expect(
    screen.queryByRole("heading", { name: "Record unavailable" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Life" })).toHaveClass("active");
});

it("opens a newly saved shared note after the demo route changes", async () => {
  renderDemo();
  fireEvent.click(screen.getByRole("link", { name: "Life" }));
  fireEvent.click(await screen.findByRole("link", { name: /Notes/ }));
  fireEvent.click(await screen.findByRole("link", { name: "New note" }));
  const editor = await screen.findByLabelText("New note content");
  await act(async () => {
    editor.querySelector("p")!.textContent =
      "Fictional review: bring snacks to the park.";
    fireEvent.input(editor);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  fireEvent.click(screen.getByRole("button", { name: "Save now" }));
  expect(await screen.findByLabelText("Paragraph")).toHaveTextContent(
    "Fictional review: bring snacks to the park.",
  );
  expect(screen.getByRole("link", { name: "All notes" })).toBeInTheDocument();
});

it("shows household-capable spaces for one person and shared households", async () => {
  renderDemo("/local/life");
  expect(screen.getByText("With Sam")).toBeInTheDocument();
  expect(screen.getAllByText("Shared household").length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole("button", { name: "Household of 1" }));
  expect(screen.getByText("Only you")).toBeInTheDocument();
  expect(screen.getAllByText("Private to you")).toHaveLength(2);
  expect(
    screen.getByText("Invite someone when you’re ready"),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(/Alex’s household · 1 person/),
  ).not.toBeInTheDocument();

  expect(screen.getByText("Private")).toBeInTheDocument();
  expect(screen.getByText("Shared by permission")).toBeInTheDocument();
});

it("uses Add as a focused capture destination", async () => {
  renderDemo("/local/add");
  expect(await screen.findByRole("heading", { name: "Add" })).toHaveFocus();
  expect(screen.getByRole("link", { name: "Add" })).toHaveClass("active");
  expect(screen.getByLabelText("What do you want to remember?")).toBeRequired();
  expect(screen.getByLabelText(/When/)).not.toBeRequired();
  expect(
    screen.getByRole("group", { name: "Save destination" }),
  ).toHaveTextContent("Personal Inbox · Only youShared Home task");
  expect(screen.getByLabelText("Destination review")).toHaveTextContent(
    "This stays private",
  );
  fireEvent.click(screen.getByLabelText("Shared Home task"));
  expect(screen.getByLabelText("Destination review")).toHaveTextContent(
    "Home task · Shared with Maple householdEveryone in this household can see this task.",
  );
  expect(screen.queryByText(/Home task.*private/i)).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Home task/ })).toHaveAttribute(
    "href",
    "/local/home/schedule?add=task",
  );
  expect(screen.getByRole("link", { name: /Note/ })).toHaveAttribute(
    "href",
    "/local/notes/new",
  );
});

it("captures an Inbox task, keeps it across navigation, and clears it on reset", async () => {
  renderDemo("/local/add");
  fireEvent.change(
    await screen.findByLabelText("What do you want to remember?"),
    { target: { value: "Return library book" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save to personal Inbox" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Saved to your private Inbox",
  );

  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  const inbox = await screen.findByRole("region", { name: "Inbox" });
  expect(
    within(inbox).getByRole("article", { name: "Return library book" }),
  ).toHaveTextContent("Only you");
  expect(
    screen.queryByRole("link", { name: /Return library book/ }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "Life" }));
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  expect(
    await screen.findByRole("article", { name: "Return library book" }),
  ).toBeInTheDocument();

  const item = screen.getByRole("article", { name: "Return library book" });
  fireEvent.click(within(item).getByText("Schedule"));
  fireEvent.change(within(item).getByLabelText("Date"), {
    target: { value: "2026-10-01" },
  });
  fireEvent.click(within(item).getByRole("button", { name: "Save date" }));
  expect(screen.getByRole("status")).toHaveTextContent(
    "Date saved in your private Inbox",
  );
  const scheduled = screen.getByRole("link", { name: /Return library book/ });
  expect(scheduled).toHaveTextContent("Oct 1");
  fireEvent.click(
    within(scheduled.parentElement!).getByRole("button", { name: "Complete" }),
  );
  expect(screen.queryByText("Return library book")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "You" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset demo" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset now" }));
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  await waitFor(() =>
    expect(screen.queryByText("Return library book")).not.toBeInTheDocument(),
  );
});

it("puts a dated capture in the agenda and gently recovers overdue work", async () => {
  renderDemo("/local/add");
  fireEvent.change(
    await screen.findByLabelText("What do you want to remember?"),
    { target: { value: "Send the form" } },
  );
  fireEvent.change(screen.getByLabelText(/When/), {
    target: { value: "2026-09-26" },
  });
  fireEvent.click(screen.getByLabelText("Shared Home task"));
  fireEvent.click(
    screen.getByRole("button", { name: "Save shared Home task" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    "shared with Maple household",
  );

  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  const recovery = await screen.findByRole("region", {
    name: "Reset overdue items",
  });
  expect(within(recovery).getByText("Send the form")).toBeInTheDocument();
  expect(
    within(recovery).getByText("No guilt, just a next step"),
  ).toBeInTheDocument();
  fireEvent.click(within(recovery).getByRole("button", { name: "Keep today" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("region", { name: "Reset overdue items" }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("link", { name: /Send the form/ })).toHaveTextContent(
    "Due today",
  );
  expect(screen.getByText(/3 things are in today’s focus/)).toBeInTheDocument();
});

it("reschedules or removes overdue captures from the recovery flow", async () => {
  renderDemo("/local/add");
  const title = await screen.findByLabelText("What do you want to remember?");
  const date = screen.getByLabelText(/When/);
  fireEvent.change(title, { target: { value: "Update insurance" } });
  fireEvent.change(date, { target: { value: "2026-09-25" } });
  fireEvent.click(screen.getByLabelText("Shared Home task"));
  fireEvent.click(
    screen.getByRole("button", { name: "Save shared Home task" }),
  );
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("link", { name: "Today" }));

  let recovery = await screen.findByRole("region", {
    name: "Reset overdue items",
  });
  fireEvent.click(within(recovery).getByText("Choose a date"));
  fireEvent.change(within(recovery).getByLabelText("New date"), {
    target: { value: "2026-10-02" },
  });
  fireEvent.click(within(recovery).getByRole("button", { name: "Reschedule" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Rescheduled “Update insurance”",
  );
  expect(
    within(screen.getByRole("region", { name: "Coming up" })).getByRole(
      "link",
      { name: /Update insurance/ },
    ),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "Add" }));
  fireEvent.change(
    await screen.findByLabelText("What do you want to remember?"),
    { target: { value: "Old optional errand" } },
  );
  fireEvent.change(screen.getByLabelText(/When/), {
    target: { value: "2026-09-24" },
  });
  fireEvent.click(screen.getByLabelText("Shared Home task"));
  fireEvent.click(
    screen.getByRole("button", { name: "Save shared Home task" }),
  );
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  recovery = await screen.findByRole("region", { name: "Reset overdue items" });
  fireEvent.click(
    within(recovery).getByRole("button", { name: "No longer needed" }),
  );
  await waitFor(() =>
    expect(screen.queryByText("Old optional errand")).not.toBeInTheDocument(),
  );
});

it("configures a realistic daily capacity from You", async () => {
  renderDemo("/local/settings");
  fireEvent.change(await screen.findByLabelText("Focus items"), {
    target: { value: "1" },
  });
  fireEvent.change(screen.getByLabelText("Planned minutes"), {
    target: { value: "20" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save capacity" }));
  expect(screen.getByRole("status")).toHaveTextContent("Daily capacity saved");
  expect(screen.getByLabelText("Focus items")).toHaveValue(1);
  expect(screen.getByLabelText("Planned minutes")).toHaveValue(20);
});

it("creates one reusable routine run and completes its ordered steps", async () => {
  renderDemo();
  const routines = await screen.findByRole("region", { name: "Routines" });
  fireEvent.click(within(routines).getByText("Create a daily routine"));
  fireEvent.change(within(routines).getByLabelText("Routine name"), {
    target: { value: "Leaving home" },
  });
  fireEvent.change(within(routines).getByLabelText(/Ordered steps/), {
    target: { value: "Keys\nWater bottle" },
  });
  fireEvent.click(
    within(routines).getByRole("button", { name: "Create routine" }),
  );
  expect(within(routines).getByRole("status")).toHaveTextContent(
    "Routine created for today",
  );

  const run = within(routines).getByRole("article", { name: "Leaving home" });
  expect(
    within(run).getAllByRole("button", { name: "Complete step" }),
  ).toHaveLength(2);
  fireEvent.click(
    within(run).getAllByRole("button", { name: "Complete step" })[0],
  );
  expect(within(run).getByText("Done")).toBeInTheDocument();
  fireEvent.click(within(run).getByRole("button", { name: "Complete step" }));
  expect(within(run).getByText("Complete today")).toBeInTheDocument();
  expect(within(run).getAllByText("Done")).toHaveLength(2);
});

it("edits and archives routine templates while preserving visible run history", async () => {
  renderDemo();
  const routines = await screen.findByRole("region", { name: "Routines" });
  fireEvent.click(within(routines).getByText("Create a daily routine"));
  fireEvent.change(within(routines).getByLabelText("Routine name"), {
    target: { value: "Morning launch" },
  });
  fireEvent.change(within(routines).getByLabelText(/Ordered steps/), {
    target: { value: "Water\nCalendar" },
  });
  fireEvent.click(
    within(routines).getByRole("button", { name: "Create routine" }),
  );

  fireEvent.click(
    within(routines).getByRole("group", { name: "Edit Morning launch" }),
  );
  fireEvent.change(within(routines).getByLabelText("Template name"), {
    target: { value: "Morning reset" },
  });
  fireEvent.change(within(routines).getByLabelText("Template steps"), {
    target: { value: "Water\nCalendar\nKeys" },
  });
  fireEvent.click(
    within(routines).getByRole("button", { name: "Save template edit" }),
  );
  expect(
    within(routines).getByText(
      "Template updated. Today’s existing run keeps its history.",
    ),
  ).toBeInTheDocument();
  const historicalRun = within(routines).getByRole("article", {
    name: "Morning launch",
  });
  expect(within(historicalRun).getByText("Water")).toBeInTheDocument();
  expect(within(historicalRun).getByText("Calendar")).toBeInTheDocument();
  expect(historicalRun).not.toHaveTextContent("Keys");
  fireEvent.click(
    within(historicalRun).getByRole("button", { name: "Defer whole run" }),
  );
  expect(historicalRun).toHaveTextContent("Deferred");
  expect(within(routines).getByText("Run history")).toBeInTheDocument();

  fireEvent.click(
    within(routines).getByRole("group", { name: "Edit Morning reset" }),
  );
  fireEvent.click(
    within(routines).getByRole("button", { name: "Archive template" }),
  );
  expect(
    within(routines).queryByRole("group", { name: "Edit Morning reset" }),
  ).not.toBeInTheDocument();
  expect(historicalRun).toBeInTheDocument();
});

it("schedules, snoozes and clears a truthful in-app reminder", async () => {
  renderDemo();
  const reminders = await screen.findByRole("region", {
    name: "In-app reminders",
  });
  expect(reminders).toHaveTextContent("only inside this running local demo");
  fireEvent.click(
    within(reminders).getByRole("button", { name: /Remind me now/ }),
  );
  const reminder = within(reminders).getByRole("article", {
    name: "In-app reminder",
  });
  expect(within(reminder).getByRole("status")).toHaveTextContent(
    "Due now in this demo",
  );
  fireEvent.click(
    within(reminder).getByRole("button", { name: "Snooze 10 minutes" }),
  );
  expect(reminder).toHaveTextContent("Snoozed in this demo");
  fireEvent.click(within(reminder).getByRole("button", { name: "Clear" }));
  expect(
    within(reminders).queryByRole("article", { name: "In-app reminder" }),
  ).not.toBeInTheDocument();
});

it("schedules a future reminder and invalidates it when its Inbox source completes", async () => {
  renderDemo("/local/add");
  fireEvent.change(
    await screen.findByLabelText("What do you want to remember?"),
    { target: { value: "Submit local form" } },
  );
  fireEvent.change(screen.getByLabelText(/When/), {
    target: { value: "2026-09-27" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save to personal Inbox" }),
  );
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("link", { name: "Today" }));

  const reminders = await screen.findByRole("region", {
    name: "In-app reminders",
  });
  const item = within(reminders).getByLabelText("Item");
  const option = within(item).getByRole("option", {
    name: "Submit local form",
  });
  fireEvent.change(item, { target: { value: option.getAttribute("value") } });
  fireEvent.change(within(reminders).getByLabelText("Future time"), {
    target: { value: "2026-09-27T15:30" },
  });
  fireEvent.click(
    within(reminders).getByRole("button", {
      name: "Schedule future reminder",
    }),
  );
  expect(
    within(reminders).getByRole("article", { name: "In-app reminder" }),
  ).toHaveTextContent("Scheduled in this demo");

  const scheduled = screen.getByRole("link", { name: /Submit local form/ });
  fireEvent.click(
    within(scheduled.parentElement!).getByRole("button", { name: "Complete" }),
  );
  await waitFor(() =>
    expect(
      within(reminders).queryByRole("article", { name: "In-app reminder" }),
    ).not.toBeInTheDocument(),
  );
});

it("shows and resumes a mixed-source recovery plan without replaying confirmed steps", async () => {
  renderDemo("/local/add");
  fireEvent.change(
    await screen.findByLabelText("What do you want to remember?"),
    { target: { value: "Old Inbox work" } },
  );
  fireEvent.change(screen.getByLabelText(/When/), {
    target: { value: "2026-09-25" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save to personal Inbox" }),
  );
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  const routines = await screen.findByRole("region", { name: "Routines" });
  fireEvent.click(within(routines).getByText("Create a daily routine"));
  fireEvent.change(within(routines).getByLabelText("Routine name"), {
    target: { value: "Recovery routine" },
  });
  fireEvent.change(within(routines).getByLabelText(/Ordered steps/), {
    target: { value: "Pause\nChoose" },
  });
  fireEvent.click(
    within(routines).getByRole("button", { name: "Create routine" }),
  );

  const mixed = await screen.findByRole("region", {
    name: "Mixed-source reset plan",
  });
  fireEvent.click(within(mixed).getByLabelText(/Simulate one Home failure/));
  fireEvent.click(
    within(mixed).getByRole("button", { name: "Run mixed reset plan" }),
  );
  await waitFor(() =>
    expect(within(mixed).getByRole("status")).toHaveTextContent(
      "Some steps need another try",
    ),
  );
  expect(within(mixed).getByRole("status")).toHaveTextContent(
    "failed · 1 attempt",
  );
  expect(within(mixed).getByRole("status")).toHaveTextContent(
    "confirmed · 1 attempt",
  );
  fireEvent.click(
    within(mixed).getByRole("button", { name: "Retry failed steps" }),
  );
  await waitFor(() =>
    expect(within(mixed).getByRole("status")).toHaveTextContent(
      "Reset plan finished",
    ),
  );
  expect(within(mixed).getByRole("status")).toHaveTextContent(
    "confirmed · 2 attempts",
  );
  expect(within(mixed).getByRole("status")).toHaveTextContent(
    "unsupported · 1 attempt",
  );
});

it("keeps Health reminder copy private and wakes snoozed reminders after suspension", async () => {
  renderDemo();
  const reminders = await screen.findByRole("region", {
    name: "In-app reminders",
  });
  const item = within(reminders).getByLabelText("Item");
  expect(item).toHaveTextContent("Private Health reminder");
  expect(item).not.toHaveTextContent("Annual physical");

  fireEvent.change(item, { target: { value: "demo-physical" } });
  fireEvent.click(
    within(reminders).getByRole("button", { name: /Remind me now/ }),
  );
  const reminder = within(reminders).getByRole("article", {
    name: "In-app reminder",
  });
  expect(reminder).toHaveTextContent("Private Health reminder");
  expect(reminder).not.toHaveTextContent("Annual physical");

  fireEvent.click(
    within(reminder).getByRole("button", { name: "Snooze 10 minutes" }),
  );
  expect(reminder).toHaveTextContent("Snoozed in this demo");
  act(() => {
    vi.setSystemTime(new Date("2026-09-27T18:11:00Z"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await waitFor(() =>
    expect(within(reminder).getByRole("status")).toHaveTextContent(
      "Due now in this demo",
    ),
  );
});

it("keeps low-stimulation preferences across navigation and demo reset", async () => {
  renderDemo("/local/settings");
  const preference = await screen.findByRole("switch", {
    name: /Low-stimulation view/,
  });
  const shell = preference.closest(".local-demo-shell");
  expect(shell).not.toHaveClass("is-low-stimulation");

  fireEvent.click(preference);
  expect(preference).toBeChecked();
  expect(shell).toHaveClass("is-low-stimulation");
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  await screen.findByRole("heading", { name: "Your life today" });
  expect(shell).toHaveClass("is-low-stimulation");

  fireEvent.click(screen.getByRole("link", { name: "You" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset demo" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset now" }));
  expect(
    screen.getByRole("switch", { name: /Low-stimulation view/ }),
  ).toBeChecked();
  expect(shell).toHaveClass("is-low-stimulation");
});

it("moves an overdue batch to local Waiting without changing Home records", async () => {
  renderDemo("/local/add");
  for (const title of ["First old task", "Second old task"]) {
    fireEvent.change(
      await screen.findByLabelText("What do you want to remember?"),
      { target: { value: title } },
    );
    fireEvent.change(screen.getByLabelText(/When/), {
      target: { value: "2026-09-25" },
    });
    fireEvent.click(screen.getByLabelText("Shared Home task"));
    fireEvent.click(
      screen.getByRole("button", { name: "Save shared Home task" }),
    );
    await screen.findByRole("status");
  }
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  const recovery = await screen.findByRole("region", {
    name: "Reset overdue items",
  });
  expect(recovery).toHaveTextContent("Home records stay unchanged");
  fireEvent.click(
    within(recovery).getByRole("button", { name: "Move all to Waiting" }),
  );
  expect(
    screen.queryByRole("region", { name: "Reset overdue items" }),
  ).not.toBeInTheDocument();
  const waiting = screen.getByRole("region", { name: "Waiting" });
  expect(
    within(waiting).getByRole("link", { name: /First old task/ }),
  ).toBeInTheDocument();
  expect(
    within(waiting).getByRole("link", { name: /Second old task/ }),
  ).toBeInTheDocument();
  const overflow = screen.queryByRole("region", {
    name: "Protected from overload",
  });
  if (overflow) {
    expect(
      within(overflow).queryByRole("link", { name: /First old task/ }),
    ).not.toBeInTheDocument();
  }

  fireEvent.click(screen.getByRole("link", { name: "Life" }));
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  expect(
    within(screen.getByRole("region", { name: "Waiting" })).getByRole("link", {
      name: /First old task/,
    }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "You" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset demo" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset now" }));
  fireEvent.click(screen.getByRole("link", { name: "Today" }));
  await waitFor(() =>
    expect(screen.queryByText("First old task")).not.toBeInTheDocument(),
  );
});

it("replays a lost Home response with the same frozen capture identity", async () => {
  const home = createHomePreview();
  const adapter = createHomeTaskCaptureAdapter({
    service: home.service,
    householdId: "preview",
  });
  let loseFirstResponse = true;
  const capture = createLocalCaptureService({
    "home-task": {
      async capture(command) {
        const receipt = await adapter.capture(command);
        if (loseFirstResponse) {
          loseFirstResponse = false;
          throw new Error("Response lost after save");
        }
        return receipt;
      },
    },
  });
  const command: CaptureCommand = {
    requestId: "725bbc73-a9c1-49ad-a624-5ea7653ca865",
    title: "One shared record",
    details: "",
    destination: "home-task",
    visibility: "household",
    date: "2026-09-27",
    time: null,
    timezone: "America/Chicago",
    estimatedMinutes: null,
    assigneeId: null,
    destinationConfirmed: true,
    visibilityConfirmed: true,
  };

  await expect(capture.capture(command)).rejects.toThrow(
    "Response lost after save",
  );
  expect(capture.getCommand(command.requestId)).toEqual(command);
  const receipt = await capture.capture(command);
  expect(receipt.requestId).toBe(command.requestId);
  const data = await home.service.load("preview");
  expect(
    data.plans.filter((plan) => plan.title === "One shared record"),
  ).toHaveLength(1);
});

it("shows incomplete Today sources without claiming everything is caught up", async () => {
  render(
    <MemoryRouter>
      <LocalDemoProvider
        agendaSourceFailures={["home", "fitness", "health", "travel"]}
      >
        <LocalToday />
      </LocalDemoProvider>
    </MemoryRouter>,
  );

  const notice = await screen.findByRole("status");
  expect(notice).toHaveTextContent("Some spaces are not included");
  expect(notice).toHaveTextContent("Travel could not be included right now");
  expect(
    screen.queryByText("You’re all caught up for today."),
  ).not.toBeInTheDocument();
});

it("does not expose the fictional Today screen in the production build", () => {
  vi.stubEnv("MODE", "production");
  render(
    <MemoryRouter initialEntries={["/"]}>
      <App />
    </MemoryRouter>,
  );
  expect(
    screen.getByRole("heading", { name: "Connect your household." }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Your life today")).not.toBeInTheDocument();
});

it("opens Supply directly from Today", async () => {
  renderDemo();
  fireEvent.click(screen.getByRole("link", { name: "Supply" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent(/supply/i);
});

it.each([
  "/",
  "/local/life",
  "/local/add",
  "/local/settings",
  "/local/home",
  "/local/notes",
  "/local/fitness",
  "/local/health",
  "/local/finance",
  "/local/settings/privacy",
])("keeps Luna reachable from %s", async (path) => {
  renderDemo(path);
  const navigation = screen.getByRole("navigation", {
    name: "Main navigation",
  });
  fireEvent.click(within(navigation).getByRole("link", { name: "Ask Luna" }));
  expect(
    await screen.findByRole("heading", { name: "Luna preview" }),
  ).toBeInTheDocument();
  expect(
    within(navigation).getByRole("link", { name: "Ask Luna" }),
  ).toHaveClass("active");
  expect(
    within(navigation).getByRole("link", { name: "Life" }),
  ).not.toHaveClass("active");
});

it("fits the shared shell to the visible viewport and keeps Luna within it", async () => {
  const viewport = Object.assign(new EventTarget(), {
    height: 844,
    offsetTop: 0,
    scale: 1,
  });
  vi.stubGlobal("innerHeight", 844);
  vi.stubGlobal("visualViewport", viewport);
  try {
    renderDemo("/local/ai");
    const shell = (
      await screen.findByRole("heading", { name: "Luna preview" })
    ).closest(".local-demo-shell") as HTMLElement;
    expect(shell.style.getPropertyValue("--demo-viewport-height")).toBe(
      "844px",
    );
    expect(document.documentElement).toHaveClass("local-demo-root");
    viewport.height = 842;
    viewport.offsetTop = 3;
    viewport.dispatchEvent(new Event("scroll"));
    expect(shell.style.getPropertyValue("--demo-viewport-height")).toBe(
      "844px",
    );
    expect(shell.style.getPropertyValue("--demo-viewport-top")).toBe("0px");
    viewport.height = 440;
    viewport.offsetTop = 12;
    viewport.dispatchEvent(new Event("resize"));
    expect(shell.style.getPropertyValue("--demo-viewport-height")).toBe(
      "440px",
    );
    expect(shell.style.getPropertyValue("--demo-viewport-top")).toBe("12px");
    viewport.scale = 2;
    viewport.height = 220;
    viewport.dispatchEvent(new Event("resize"));
    expect(shell.style.getPropertyValue("--demo-viewport-height")).toBe(
      "440px",
    );
    fireEvent.click(screen.getByRole("link", { name: "Today" }));
    viewport.scale = 1;
    viewport.height = 844;
    viewport.offsetTop = 0;
    viewport.dispatchEvent(new Event("resize"));
    expect(shell).not.toHaveClass("is-chat");
    expect(shell.style.getPropertyValue("--demo-viewport-height")).toBe(
      "844px",
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("restores scroll on the middle region while the shared bars remain mounted", async () => {
  renderDemo();
  const content = screen.getByRole("region", { name: "Page content" });
  const navigation = screen.getByRole("navigation", {
    name: "Main navigation",
  });

  content.scrollTop = 180;
  fireEvent.click(within(navigation).getByRole("link", { name: "Life" }));
  expect(await screen.findByRole("heading", { name: "Life" })).toHaveFocus();
  expect(content.scrollTop).toBe(0);
  expect(screen.getByRole("navigation", { name: "Main navigation" })).toBe(
    navigation,
  );

  content.scrollTop = 75;
  fireEvent.click(within(navigation).getByRole("link", { name: "Today" }));
  expect(
    await screen.findByRole("heading", { name: "Your life today" }),
  ).toHaveFocus();
  expect(content.scrollTop).toBe(180);

  fireEvent.click(within(navigation).getByRole("link", { name: "Life" }));
  expect(await screen.findByRole("heading", { name: "Life" })).toHaveFocus();
  expect(content.scrollTop).toBe(75);
});
