import { NoteFormattingProvider, NoteFormattedText } from "./NoteRichText";
import { numberedPosition } from "../lib/noteFormatting";
import { type RefObject } from "react";
import {
  Archive,
  Check,
  MoreHorizontal,
  Pin,
  Plus,
  Trash2,
} from "lucide-react";
import { NoteField } from "./NoteField";
import { NoteRecovery } from "./NoteRecovery";
import { useNoteNavigation } from "../lib/noteNavigation";
import { relativeTime } from "../lib/noteDisplay";
import {
  draftKey,
  readDraft,
  newMutation,
  noteTitle,
  type Note,
  type NoteBlock,
  type NoteMutation,
  type NotesService,
} from "../lib/notes";
type Props = {
  selectedHere: Note;
  selectedRef: RefObject<Note | null>;
  household: string;
  householdName: string;
  user: string;
  busy: boolean;
  service: NotesService;
  memberName: (id: string) => string;
  act: (note: Note, mutation: NoteMutation, recoveryKey?: string) => void;
  merge: (note: Note) => void;
  add: (kind: NoteBlock["kind"], after?: string) => void;
  showHistory: () => Promise<void>;
  titleHeading: RefObject<HTMLHeadingElement>;
  savedMessage?: string;
};
export function NoteEditor({
  selectedHere,
  selectedRef,
  household,
  householdName,
  user,
  busy,
  service,
  memberName,
  act,
  merge,
  add,
  showHistory,
  titleHeading,
  savedMessage,
}: Props) {
  const guard = useNoteNavigation();
  return (
    <>
      <div className="note-toolbar">
        <span className="note-sharing">
          Everyone in {householdName} can view and edit
        </span>
        <details
          key={selectedHere.id}
          className="note-menu"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("button"))
              event.currentTarget.open = false;
          }}
        >
          <summary aria-label="Note options">
            <MoreHorizontal size={20} />
          </summary>
          <div>
            <button
              disabled={busy || !!selectedHere.archived_at}
              onClick={() =>
                act(
                  selectedHere,
                  newMutation(
                    "pin",
                    selectedHere.revision,
                    !selectedHere.pinned_at,
                  ),
                )
              }
            >
              <Pin size={16} />
              {selectedHere.pinned_at
                ? "Unpin for everyone"
                : "Pin for everyone"}
            </button>
            <button
              onClick={() => {
                void showHistory();
              }}
            >
              Version history
            </button>
            <button
              disabled={busy}
              onClick={() => {
                void guard.run(() =>
                  act(
                    selectedRef.current!,
                    newMutation(
                      "archive",
                      selectedRef.current!.revision,
                      !selectedRef.current!.archived_at,
                    ),
                  ),
                );
              }}
            >
              <Archive size={16} />
              {selectedHere.archived_at ? "Restore note" : "Archive note"}
            </button>
          </div>
        </details>
      </div>
      <h2 className="sr-only" tabIndex={-1} ref={titleHeading}>
        {noteTitle(selectedHere)}
      </h2>
      {selectedHere.archived_at && (
        <div className="note-archive-banner">
          Archived · Restore this note to edit it.
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              act(
                selectedHere,
                newMutation("archive", selectedHere.revision, false),
              )
            }
          >
            Restore note
          </button>
        </div>
      )}
      <NoteRecovery
        note={selectedHere}
        user={user}
        busy={busy}
        restore={(content, key) =>
          act(
            selectedHere,
            newMutation(
              "add",
              selectedHere.revision,
              content,
              crypto.randomUUID(),
            ),
            key,
          )
        }
      />
      <NoteFormattingProvider
        key={selectedHere.id}
        disabled={!!selectedHere.archived_at}
      >
        <div
          className={selectedHere.archived_at ? "note-archived-content" : ""}
        >
          <NoteField
            key={`${selectedHere.id}:title`}
            note={selectedHere}
            user={user}
            service={service}
            onSaved={merge}
            savedMessage={savedMessage}
          />
          {selectedHere.blocks
            .filter(
              (block) =>
                !(block.kind === "check" && block.checked) ||
                readDraft(draftKey(user, household, selectedHere.id, block.id)),
            )
            .map((block) => (
              <div
                className="note-block"
                id={`note-block-${block.id}`}
                key={block.id}
              >
                <NoteField
                  note={selectedHere}
                  block={block}
                  user={user}
                  service={service}
                  onSaved={merge}
                  savedMessage={savedMessage}
                  onContinue={add}
                  busy={busy}
                  onCheck={(checked) => {
                    const current = selectedRef.current;
                    const latest = current?.blocks.find(
                      (b) => b.id === block.id,
                    );
                    if (current && latest)
                      act(
                        current,
                        newMutation(
                          "check",
                          latest.check_version,
                          checked,
                          latest.id,
                        ),
                      );
                  }}
                  number={numberedPosition(
                    selectedHere.blocks,
                    selectedHere.blocks.findIndex((b) => b.id === block.id),
                  )}
                />
                <button
                  className="notes-icon-button note-remove"
                  aria-label={`Remove ${block.kind === "check" ? "item" : "paragraph"}`}
                  disabled={busy || !!selectedHere.archived_at}
                  onClick={() => {
                    void guard.run(() => {
                      const current = selectedRef.current!;
                      const latestBlock = current.blocks.find(
                        (b) => b.id === block.id,
                      );
                      if (
                        latestBlock &&
                        window.confirm(
                          "Remove this part of the note? You can recover it from version history.",
                        )
                      )
                        act(
                          current,
                          newMutation(
                            "remove",
                            latestBlock.version,
                            latestBlock.check_version,
                            latestBlock.id,
                          ),
                        );
                    });
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          {selectedHere.blocks.some((b) => b.kind === "check" && b.checked) && (
            <details className="note-completed">
              <summary>
                <Check size={16} /> Completed (
                {
                  selectedHere.blocks.filter(
                    (b) => b.kind === "check" && b.checked,
                  ).length
                }
                )
              </summary>
              {selectedHere.blocks
                .filter(
                  (b) =>
                    b.kind === "check" &&
                    b.checked &&
                    !readDraft(
                      draftKey(user, household, selectedHere.id, b.id),
                    ),
                )
                .map((block) => (
                  <div className="note-block" key={block.id}>
                    <input
                      className="note-checkbox"
                      type="checkbox"
                      aria-label={`Reopen ${block.text || "item"}`}
                      checked
                      disabled={busy || !!selectedHere.archived_at}
                      onChange={() =>
                        act(
                          selectedHere,
                          newMutation(
                            "check",
                            block.check_version,
                            false,
                            block.id,
                          ),
                        )
                      }
                    />
                    <span>
                      <NoteFormattedText value={block} />
                    </span>
                  </div>
                ))}
            </details>
          )}
        </div>
        {!selectedHere.archived_at && (
          <div className="note-add-controls">
            <button
              className="secondary"
              disabled={busy || selectedHere.blocks.length >= 300}
              onClick={() => add("text")}
            >
              <Plus size={16} /> Paragraph
            </button>
          </div>
        )}
      </NoteFormattingProvider>
      <footer className="note-attribution">
        {memberName(selectedHere.updated_by)} edited ·{" "}
        <time dateTime={selectedHere.updated_at}>
          {relativeTime(selectedHere.updated_at)}
        </time>
        <span>Changes save automatically</span>
      </footer>
    </>
  );
}
