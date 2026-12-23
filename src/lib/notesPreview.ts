import {
  type Note,
  type NoteMutation,
  type NoteRevision,
  type NotesService,
} from "./notes";
export const previewHousehold = "10000000-0000-4000-8000-000000000001";
export const previewUser = "10000000-0000-4000-8000-000000000002";
export function createNotesPreviewService() {
  const now = new Date().toISOString();
  const make = (
    id: string,
    title: string,
    text: string,
    items: string[],
    pinned: boolean,
  ): Note => ({
    id,
    household_id: previewHousehold,
    title,
    title_version: 1,
    revision: 1,
    blocks: [
      {
        id: crypto.randomUUID(),
        kind: "text",
        text,
        checked: false,
        version: 1,
        check_version: 1,
      },
      ...items.map((text) => ({
        id: crypto.randomUUID(),
        kind: "check" as const,
        text,
        checked: false,
        version: 1,
        check_version: 1,
      })),
    ],
    pinned_at: pinned ? now : null,
    archived_at: null,
    created_by: previewUser,
    updated_by: previewUser,
    created_at: now,
    updated_at: now,
    content_updated_at: now,
  });
  const notes = [
    make(
      "10000000-0000-4000-8000-000000000003",
      "This week",
      "Saturday at the park. Let’s leave around 10 and bring lunch.\n\nAdd anything we should remember here.",
      [
        "Pack the picnic blanket",
        "Pick up fruit",
        "Fill water bottles",
        "Find the sunscreen",
      ],
      true,
    ),
    make(
      "10000000-0000-4000-8000-000000000004",
      "For the pet sitter",
      "Food is in the pantry. One scoop in the morning and one in the evening.\n\nThe leash hangs by the back door.",
      [],
      true,
    ),
    make(
      "10000000-0000-4000-8000-000000000005",
      "Weekend ideas",
      "Try the walking trail.\nInvite the neighbors for dinner.\nMake pancakes on Sunday.",
      [],
      false,
    ),
  ];
  const revisions = new Map<string, NoteRevision[]>();
  const receipts = new Map<string, boolean>();
  const listeners = new Set<() => void>();
  let fail = false;
  const copy = <T>(value: T): T => structuredClone(value);
  function snapshot(note: Note) {
    revisions.set(note.id, [
      {
        revision: note.revision,
        actor_id: note.updated_by,
        created_at: note.updated_at,
        snapshot: copy(note),
      },
      ...(revisions.get(note.id) ?? []),
    ]);
  }
  notes.forEach(snapshot);
  function emit() {
    listeners.forEach((listener) => listener());
  }
  const service: NotesService = {
    async list(household, search, archived) {
      return copy(
        notes
          .filter(
            (note) =>
              note.household_id === household &&
              !!note.archived_at === archived &&
              `${note.title} ${note.blocks.map((b) => b.text).join(" ")}`
                .toLowerCase()
                .includes(search.toLowerCase()),
          )
          .sort(
            (a, b) =>
              Number(!!b.pinned_at) - Number(!!a.pinned_at) ||
              b.content_updated_at.localeCompare(a.content_updated_at),
          ),
      );
    },
    async get(id) {
      return copy(notes.find((n) => n.id === id) ?? null);
    },
    async create(household, id, blockId, text) {
      if (fail)
        throw new Error(
          "Preview connection is offline. Your draft is kept on this device.",
        );
      const existing = notes.find((note) => note.id === id);
      if (existing) return copy(existing);
      const note = make(id, "", text, [], false);
      note.household_id = household;
      note.blocks[0].id = blockId;
      notes.push(note);
      snapshot(note);
      emit();
      return copy(note);
    },
    async mutate(id, m: NoteMutation) {
      if (fail)
        throw new Error(
          "Preview connection is offline. Try again after reconnecting.",
        );
      const note = notes.find((n) => n.id === id);
      if (!note) throw new Error("Note unavailable");
      if (receipts.has(m.id)) return { note: copy(note), conflict: false };
      const block = note.blocks.find((b) => b.id === m.target);
      const version =
        m.operation === "title"
          ? note.title_version
          : m.operation === "edit" || m.operation === "remove"
            ? block?.version
            : m.operation === "check"
              ? block?.check_version
              : note.revision;
      if (
        (note.archived_at && m.operation !== "archive") ||
        (m.operation !== "add" && m.expected !== version)
      )
        return { note: copy(note), conflict: true };
      if (m.operation === "title") {
        note.title = String(m.value);
        note.title_version++;
      }
      if (m.operation === "edit" && block && typeof m.value === "object") {
        block.text = m.value.text;
        block.kind = m.value.kind;
        block.inline = m.value.inline;
        block.version++;
      }
      if (m.operation === "check" && block) {
        block.checked = !!m.value;
        block.check_version++;
      }
      if (m.operation === "remove")
        note.blocks = note.blocks.filter((b) => b.id !== m.target);
      if (m.operation === "add" && typeof m.value === "object") {
        const position = m.value.after
          ? note.blocks.findIndex(
              (b) => b.id === (m.value as { after?: string }).after,
            )
          : note.blocks.length - 1;
        if (m.value.after && position < 0)
          return { note: copy(note), conflict: true };
        note.blocks.splice(position + 1, 0, {
          id: m.target!,
          text: m.value.text,
          kind: m.value.kind,
          ...(m.value.inline ? { inline: m.value.inline } : {}),
          checked: false,
          version: 1,
          check_version: 1,
        });
      }
      if (m.operation === "pin")
        note.pinned_at = m.value ? new Date().toISOString() : null;
      if (m.operation === "archive")
        note.archived_at = m.value ? new Date().toISOString() : null;
      if (m.operation === "restore") {
        const old = revisions
          .get(id)
          ?.find((r) => r.revision === m.value)?.snapshot;
        if (!old) throw new Error("Revision unavailable");
        note.title = old.title;
        note.title_version++;
        note.blocks = old.blocks.map((b) => ({
          ...b,
          version: note.revision + 1,
          check_version: note.revision + 1,
        }));
      }
      note.revision++;
      note.updated_at = new Date().toISOString();
      note.updated_by = previewUser;
      if (!["check", "pin", "archive"].includes(m.operation))
        note.content_updated_at = note.updated_at;
      receipts.set(m.id, true);
      snapshot(note);
      emit();
      return { note: copy(note), conflict: false };
    },
    async history(id) {
      return copy(revisions.get(id) ?? []);
    },
    subscribe(_household, changed) {
      listeners.add(changed);
      return () => {
        listeners.delete(changed);
      };
    },
  };
  return {
    service,
    setOffline(value: boolean) {
      fail = value;
    },
    editAsPartner(id: string) {
      const note = notes.find((n) => n.id === id);
      if (!note) return;
      note.blocks[0].text = "Sam: Let’s leave at 11 instead. I’ll bring lunch.";
      note.blocks[0].version++;
      note.revision++;
      note.updated_by = "sam";
      note.updated_at = new Date().toISOString();
      snapshot(note);
      emit();
    },
  };
}
