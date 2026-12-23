import type { NoteContent, NoteInline } from "./noteFormatting";
import { supabase } from "./supabase";

export type NoteBlock = {
  id: string;
  kind: "text" | "bullet" | "check" | "number" | "heading1" | "heading2";
  inline?: NoteInline[];
  text: string;
  checked: boolean;
  version: number;
  check_version: number;
};
export type Note = {
  id: string;
  household_id: string;
  title: string;
  title_version: number;
  blocks: NoteBlock[];
  revision: number;
  pinned_at: string | null;
  archived_at: string | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  content_updated_at: string;
};
export type NoteOperation =
  "title" | "edit" | "check" | "add" | "remove" | "pin" | "archive" | "restore";
export type NoteMutation = {
  id: string;
  operation: NoteOperation;
  expected: number;
  target: string | null;
  value: string | boolean | number | (NoteContent & { after?: string });
};
export type NoteRevision = {
  revision: number;
  actor_id: string;
  created_at: string;
  snapshot: Note;
};
export type NoteResult = { note: Note; conflict: boolean };
export type NotesService = {
  list(household: string, search: string, archived: boolean): Promise<Note[]>;
  get(id: string): Promise<Note | null>;
  create(
    household: string,
    id: string,
    blockId: string,
    text: string,
  ): Promise<Note>;
  mutate(id: string, mutation: NoteMutation): Promise<NoteResult>;
  history(id: string): Promise<NoteRevision[]>;
  subscribe(household: string, changed: () => void): () => void;
};
const fields =
  "id,household_id,title,title_version,blocks,revision,pinned_at,archived_at,created_by,updated_by,created_at,updated_at,content_updated_at";
function client() {
  if (!supabase) throw new Error("Notes are not configured.");
  return supabase;
}
export const notesService: NotesService = {
  async list(household, search, archived) {
    const membership = await client()
      .rpc("is_household_member", { p_household_id: household })
      .abortSignal(AbortSignal.timeout(15000));
    if (membership.error) throw membership.error;
    if (!membership.data) throw new Error("Household access ended");
    let query = client()
      .from("household_notes")
      .select(fields)
      .eq("household_id", household);
    query = archived
      ? query.not("archived_at", "is", null)
      : query.is("archived_at", null);
    if (search.trim())
      query = query.ilike(
        "search_text",
        `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`,
      );
    const { data, error } = await query
      .order("pinned_at", { ascending: true, nullsFirst: false })
      .order("content_updated_at", { ascending: false })
      .limit(100)
      .abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    return data as Note[];
  },
  async get(id) {
    const { data, error } = await client()
      .from("household_notes")
      .select(fields)
      .eq("id", id)
      .abortSignal(AbortSignal.timeout(15000))
      .maybeSingle();
    if (error) throw error;
    return data as Note | null;
  },
  async create(household, id, blockId, text) {
    const { data, error } = await client()
      .rpc("create_household_note", {
        p_household_id: household,
        p_id: id,
        p_block_id: blockId,
        p_text: text,
      })
      .abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    return data as Note;
  },
  async mutate(id, mutation) {
    const { data, error } = await client()
      .rpc("mutate_household_note", {
        p_id: id,
        p_mutation_id: mutation.id,
        p_operation: mutation.operation,
        p_expected: mutation.expected,
        p_target: mutation.target,
        p_value: mutation.value,
      })
      .abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    return data as NoteResult;
  },
  async history(id) {
    const { data, error } = await client()
      .from("household_note_revisions")
      .select("revision,actor_id,created_at,snapshot")
      .eq("note_id", id)
      .order("revision", { ascending: false })
      .limit(50)
      .abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    return data as NoteRevision[];
  },
  subscribe(household, changed) {
    const db = client();
    const channel = db
      .channel(`notes:${household}:${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "household_notes",
          filter: `household_id=eq.${household}`,
        },
        changed,
      )
      .subscribe();
    return () => {
      void db.removeChannel(channel);
    };
  },
};
export function noteTitle(note: Pick<Note, "title" | "blocks">) {
  return (
    note.title ||
    note.blocks
      .find((b) => b.text.trim())
      ?.text.split("\n")[0]
      .slice(0, 100) ||
    "Untitled note"
  );
}
export function newMutation(
  operation: NoteOperation,
  expected: number,
  value: NoteMutation["value"],
  target: string | null = null,
): NoteMutation {
  return { id: crypto.randomUUID(), operation, expected, target, value };
}
export function errorMessage(error: unknown) {
  return error && typeof error === "object" && "message" in error
    ? String(error.message)
    : "Couldn’t save. Check your connection and try again.";
}

// Only unsent edits are retained, scoped to the signed-in account and household.
// No saved notes or responses are cached. Recovery is offered only after an authorized read.
const draftPrefix = "nomarion-note-draft:";
export type NoteDraft = {
  text: string;
  expected: number;
  kind?: NoteBlock["kind"];
  inline?: NoteInline[];
  mutation?: NoteMutation;
};
const memoryDrafts = new Map<string, NoteDraft & { expires: number }>();
export function draftKey(
  user: string,
  household: string,
  note: string,
  target: string,
) {
  return `${draftPrefix}${user}:${household}:${note}:${target}`;
}
export function readDraft(key: string): NoteDraft | null {
  const memory = memoryDrafts.get(key);
  if (memory && memory.expires > Date.now()) return memory;
  memoryDrafts.delete(key);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (
      typeof value.text !== "string" ||
      typeof value.expected !== "number" ||
      !Number.isFinite(value.expires) ||
      value.expires < Date.now()
    ) {
      localStorage.removeItem(key);
      return null;
    }
    return value as NoteDraft;
  } catch {
    return null;
  }
}
export function writeDraft(key: string, draft: NoteDraft | null): boolean {
  if (draft)
    memoryDrafts.set(key, { ...draft, expires: Date.now() + 7 * 86400000 });
  else memoryDrafts.delete(key);
  try {
    if (draft)
      localStorage.setItem(
        key,
        JSON.stringify({ ...draft, expires: Date.now() + 7 * 86400000 }),
      );
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
export function clearNoteDrafts(
  user?: string,
  household?: string,
  note?: string,
) {
  const prefix = user
    ? `${draftPrefix}${user}:${household ? household + ":" : ""}${note ? note + ":" : ""}`
    : draftPrefix;
  for (const key of memoryDrafts.keys())
    if (key.startsWith(prefix)) memoryDrafts.delete(key);
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
}

export function orphanDrafts(user: string, note: Note) {
  const prefix = draftKey(user, note.household_id, note.id, "");
  try {
    return [...new Set([...Object.keys(localStorage), ...memoryDrafts.keys()])]
      .filter(
        (key) =>
          key.startsWith(prefix) &&
          key !== `${prefix}title` &&
          !note.blocks.some((block) => key === `${prefix}${block.id}`),
      )
      .map((key) => ({ key, draft: readDraft(key) }))
      .filter(
        (item): item is { key: string; draft: NoteDraft } => !!item.draft,
      );
  } catch {
    return [];
  }
}
