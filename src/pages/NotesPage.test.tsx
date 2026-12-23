import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NoteNavigationProvider } from "../lib/noteNavigation";
import {
  createNotesPreviewService,
  previewHousehold,
  previewUser,
} from "../lib/notesPreview";
import {
  clearNoteDrafts,
  draftKey,
  readDraft,
  type NotesService,
} from "../lib/notes";
import { NotesWorkspace } from "./NotesPage";
const firstId = "10000000-0000-4000-8000-000000000003";
async function edit(
  element: HTMLElement,
  event: { target: { value: string } },
) {
  await act(async () => {
    element.focus();
    element.querySelector("p")!.textContent = event.target.value;
    fireEvent.input(element);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  HTMLElement.prototype.getClientRects = () => [] as unknown as DOMRectList;
  HTMLElement.prototype.scrollIntoView = () => {};
  // Node's fetch Request rejects jsdom's AbortSignal. These router tests have no loaders.
  const NativeRequest = globalThis.Request;
  globalThis.Request = class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(input, { ...init, signal: undefined });
    }
  };
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
beforeEach(() => {
  localStorage.clear();
  clearNoteDrafts();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function setup(path = `/notes/${firstId}`, override?: NotesService) {
  const preview = createNotesPreviewService();
  const service = override ?? preview.service;
  const router = createMemoryRouter(
    [
      {
        path: "/notes/:noteId?",
        element: (
          <NoteNavigationProvider>
            <NotesWorkspace
              household={previewHousehold}
              householdName="Maple household"
              user={previewUser}
              memberName={(id) => (id === previewUser ? "Alex" : "Sam")}
              service={service}
            />
          </NoteNavigationProvider>
        ),
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return { preview, service, router };
}
describe("shared notes workflows", () => {
  it("keeps the list shell independent from the detail editor", async () => {
    setup("/notes");
    await screen.findByLabelText("Household notes");
    expect(document.querySelector('[contenteditable="true"]')).toBeNull();
    expect(screen.queryByLabelText("Note options")).not.toBeInTheDocument();
    expect(screen.queryByText("Opening note…")).not.toBeInTheDocument();
  });

  it("names the sharing scope without claiming field edits have saved", async () => {
    setup("/notes");
    await screen.findByLabelText("Household notes");
    expect(
      screen.getByText("Everyone in Maple household can view and edit."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Sharing scope")).toHaveTextContent(
      "Everyone in Maple household can view and edit.",
    );
    expect(
      within(screen.getByLabelText("Sharing scope")).queryByRole("status"),
    ).not.toBeInTheDocument();
  });
  it("lets a member complete pinned items without opening a note or moving the remaining targets", async () => {
    const { service, router } = setup("/notes");
    const first = await screen.findByLabelText("Pack the picnic blanket");
    fireEvent.click(first);
    await waitFor(() => expect(first).toBeChecked());
    expect(router.state.location.pathname).toBe("/notes");
    expect(screen.getByLabelText("Pick up fruit")).toBeEnabled();
    const saved = await service.get(firstId);
    expect(
      saved?.blocks.find((block) => block.text === "Pack the picnic blanket")
        ?.checked,
    ).toBe(true);
    expect(screen.getByLabelText("Pack the picnic blanket")).toBe(first);
  });
  it("creates a shared note automatically and preserves its content in the editor", async () => {
    const { router, service } = setup("/notes/new");
    await edit(await screen.findByLabelText("New note content"), {
      target: { value: "Remember the picnic on Saturday." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save now" }));
    await waitFor(() =>
      expect(router.state.location.pathname).not.toBe("/notes/new"),
    );
    expect(await screen.findByLabelText("Paragraph")).toHaveTextContent(
      "Remember the picnic on Saturday.",
    );
    expect(
      (await service.get(router.state.location.pathname.split("/").at(-1)!))
        ?.blocks[0].text,
    ).toBe("Remember the picnic on Saturday.");
  });
  it("keeps failed text saves, blocks navigation, and retries the same mutation identity", async () => {
    const preview = createNotesPreviewService();
    const mutate = vi.spyOn(preview.service, "mutate");
    setup(`/notes/${firstId}`, preview.service);
    const field = await screen.findByLabelText("Paragraph");
    const note = (await preview.service.get(firstId))!;
    preview.setOffline(true);
    await edit(field, {
      target: { value: "Bring lunch and a blanket." },
    });
    fireEvent.blur(field);
    await screen.findByText(
      "Preview connection is offline. Try again after reconnecting.",
    );
    expect(
      readDraft(
        draftKey(previewUser, previewHousehold, firstId, note.blocks[0].id),
      )?.text,
    ).toBe("Bring lunch and a blanket.");
    fireEvent.click(screen.getByRole("link", { name: "New note" }));
    await screen.findByRole("dialog", {
      name: "Your changes haven’t saved yet",
    });
    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(field).toHaveTextContent("Bring lunch and a blanket.");
    preview.setOffline(false);
    fireEvent.click(screen.getByRole("button", { name: "Retry saving" }));
    await waitFor(() =>
      expect(
        readDraft(
          draftKey(previewUser, previewHousehold, firstId, note.blocks[0].id),
        ),
      ).toBeNull(),
    );
    expect(new Set(mutate.mock.calls.map((call) => call[1].id)).size).toBe(1);
    expect((await preview.service.get(firstId))?.blocks[0].text).toBe(
      "Bring lunch and a blanket.",
    );
  });
  it("preserves both overlapping edits and saves an explicit resolution", async () => {
    const { preview, service } = setup();
    const field = await screen.findByLabelText("Paragraph");
    await edit(field, { target: { value: "My plan: leave at noon." } });
    await act(async () => {
      preview.editAsPartner(firstId);
    });
    fireEvent.blur(field);
    await screen.findByText("Someone else edited this part of the note.");
    expect(field).toHaveTextContent("My plan: leave at noon.");
    expect(
      screen.getByText("Sam: Let’s leave at 11 instead. I’ll bring lunch.", {
        selector: ".note-history-text span",
      }),
    ).toHaveTextContent("Sam: Let’s leave at 11 instead. I’ll bring lunch.");
    await edit(screen.getByLabelText("Resolved paragraph"), {
      target: { value: "Agreed: 11:30, Sam brings lunch." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save resolved version" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByText("Someone else edited this part of the note."),
      ).not.toBeInTheDocument(),
    );
    await waitFor(async () =>
      expect((await service.get(firstId))?.blocks[0].text).toBe(
        "Agreed: 11:30, Sam brings lunch.",
      ),
    );
  });
  it("does not unmount a dirty checklist editor when another action completes its item", async () => {
    const { service } = setup();
    await screen.findByLabelText("Paragraph");
    const field = screen.getAllByLabelText("Checklist item")[0];
    await edit(field, { target: { value: "Pack the blue blanket." } });
    fireEvent.click(screen.getByLabelText("Pack the picnic blanket"));
    await waitFor(() =>
      expect(screen.getByLabelText("Pack the picnic blanket")).toBeChecked(),
    );
    expect(field).toBeInTheDocument();
    fireEvent.blur(field);
    await waitFor(async () =>
      expect(
        (await service.get(firstId))?.blocks.find(
          (b) => b.text === "Pack the blue blanket.",
        )?.checked,
      ).toBe(true),
    );
  });
  it("offers grouped history and restores a revision without deleting history", async () => {
    const { service } = setup();
    await edit(await screen.findByLabelText("Paragraph"), {
      target: { value: "An updated plan." },
    });
    fireEvent.blur(screen.getByLabelText("Paragraph"));
    await waitFor(async () =>
      expect((await service.get(firstId))?.revision).toBe(2),
    );
    fireEvent.click(screen.getByLabelText("Note options"));
    fireEvent.click(screen.getByRole("button", { name: "Version history" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Version history",
    });
    await waitFor(() =>
      expect(
        within(dialog).queryByText("Loading history…"),
      ).not.toBeInTheDocument(),
    );
    fireEvent.click(within(dialog).getByText(/2 saves/));
    const versions = within(dialog).getAllByRole("button", {
      name: "Restore this version",
    });
    fireEvent.click(versions[versions.length - 1]);
    await waitFor(async () =>
      expect((await service.get(firstId))?.revision).toBe(3),
    );
    expect((await service.history(firstId)).length).toBe(3);
  });
  it("does not replace an open dirty editor when a refresh temporarily fails", async () => {
    const preview = createNotesPreviewService();
    setup(`/notes/${firstId}`, preview.service);
    const field = await screen.findByLabelText("Paragraph");
    preview.setOffline(true);
    await edit(field, {
      target: { value: "Keep this unsaved text visible." },
    });
    vi.spyOn(preview.service, "get").mockRejectedValue(
      new Error("Connection interrupted"),
    );
    fireEvent(window, new Event("focus"));
    await screen.findByText(/Couldn’t refresh this note/);
    expect(field).toBeInTheDocument();
    expect(field).toHaveTextContent("Keep this unsaved text visible.");
  });
  it("finishes creating a note before navigating to the requested destination", async () => {
    const { router, service } = setup("/notes/new");
    await edit(await screen.findByLabelText("New note content"), {
      target: { value: "Save before leaving." },
    });
    fireEvent.click(screen.getByRole("link", { name: "All notes" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/notes"));
    expect(
      await service.list(previewHousehold, "Save before leaving.", false),
    ).toHaveLength(1);
  });
  it("recovers an unsaved edit only after loading its authorized note", async () => {
    const preview = createNotesPreviewService();
    const note = (await preview.service.get(firstId))!;
    localStorage.setItem(
      draftKey(previewUser, previewHousehold, firstId, note.blocks[0].id),
      JSON.stringify({
        text: "Recovered lunch plan.",
        expected: 1,
        expires: Date.now() + 60000,
      }),
    );
    setup(`/notes/${firstId}`, preview.service);
    await screen.findByText("Recover an unsaved edit?");
    fireEvent.click(screen.getByRole("button", { name: "Recover edit" }));
    await waitFor(async () =>
      expect((await preview.service.get(firstId))?.blocks[0].text).toBe(
        "Recovered lunch plan.",
      ),
    );
  });
  it("clears household content when membership is lost", async () => {
    const preview = createNotesPreviewService();
    setup(`/notes/${firstId}`, preview.service);
    await screen.findByLabelText("Paragraph");
    vi.spyOn(preview.service, "list").mockRejectedValue(
      new Error("Household access ended"),
    );
    fireEvent(window, new Event("focus"));
    await screen.findByText(
      "You no longer have access to this household’s notes.",
    );
    expect(screen.queryByLabelText("Paragraph")).not.toBeInTheDocument();
  });
  it("uses the toolbar for new notes and restores formatting in history", async () => {
    const { service, router } = setup("/notes/new");
    await edit(await screen.findByLabelText("New note content"), {
      target: { value: "A shared heading" },
    });
    fireEvent.change(screen.getByLabelText("Paragraph style"), {
      target: { value: "heading1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save now" }));
    await waitFor(() =>
      expect(router.state.location.pathname).not.toBe("/notes/new"),
    );
    const id = router.state.location.pathname.split("/").at(-1)!;
    expect((await service.get(id))?.blocks[0].kind).toBe("heading1");
    expect(
      (await screen.findByLabelText("Paragraph")).closest(
        ".note-kind-heading1",
      ),
    ).not.toBeNull();
    fireEvent.focus(screen.getByLabelText("Paragraph"));
    fireEvent.click(screen.getByRole("button", { name: "Numbered list" }));
    fireEvent.blur(screen.getByLabelText("Paragraph"));
    await waitFor(async () =>
      expect((await service.get(id))?.blocks[0].kind).toBe("number"),
    );
    expect(
      (await service.history(id)).some(
        (revision) => revision.snapshot.blocks[0].kind === "heading1",
      ),
    ).toBe(true);
  });
  it("recovers formatting with its text and detects a format-only concurrent edit", async () => {
    const preview = createNotesPreviewService();
    const note = (await preview.service.get(firstId))!;
    localStorage.setItem(
      draftKey(previewUser, previewHousehold, firstId, note.blocks[0].id),
      JSON.stringify({
        text: "Recovered emphasis",
        kind: "heading2",
        inline: [{ text: "Recovered emphasis", bold: true, highlight: true }],
        expected: 1,
        expires: Date.now() + 60000,
      }),
    );
    setup(`/notes/${firstId}`, preview.service);
    fireEvent.click(
      await screen.findByRole("button", { name: "Recover edit" }),
    );
    await waitFor(async () =>
      expect((await preview.service.get(firstId))?.blocks[0].inline).toEqual([
        { text: "Recovered emphasis", bold: true, highlight: true },
      ]),
    );
    const field = screen.getByLabelText("Paragraph");
    expect(field.querySelector("strong mark, mark strong")).not.toBeNull();
    preview.setOffline(true);
    await edit(field, { target: { value: "Keep my local writing" } });
    preview.setOffline(false);
    await act(async () => {
      await preview.service.mutate(firstId, {
        id: crypto.randomUUID(),
        operation: "edit",
        expected: 2,
        target: note.blocks[0].id,
        value: {
          text: "Recovered emphasis",
          kind: "heading2",
          inline: [{ text: "Recovered emphasis", italic: true }],
        },
      });
    });
    fireEvent.blur(field);
    await screen.findByText("Someone else edited this part of the note.");
    expect(field).toHaveTextContent("Keep my local writing");
  });
  it("continues numbered lists in place and exits an empty item without duplicating writes", async () => {
    const { service } = setup();
    const field = await screen.findByLabelText("Paragraph");
    fireEvent.focus(field);
    fireEvent.click(screen.getByRole("button", { name: "Numbered list" }));
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(async () =>
      expect((await service.get(firstId))?.blocks).toHaveLength(6),
    );
    const note = (await service.get(firstId))!;
    expect(note.blocks[1].kind).toBe("number");
    const empty = screen
      .getAllByLabelText("Paragraph")
      .find((el) => !el.textContent)!;
    fireEvent.keyDown(empty, { key: "Enter" });
    await waitFor(async () =>
      expect((await service.get(firstId))?.blocks[1].kind).toBe("text"),
    );
    expect((await service.get(firstId))?.blocks).toHaveLength(6);
  });
});
