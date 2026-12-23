import type { NoteContent } from "../lib/noteFormatting";
import { useState } from "react";
import { orphanDrafts, writeDraft, type Note } from "../lib/notes";
export function NoteRecovery({
  user,
  note,
  busy,
  restore,
}: {
  user: string;
  note: Note;
  busy: boolean;
  restore: (content: NoteContent, key: string) => void;
}) {
  const [, refresh] = useState(0);
  return (
    <>
      {orphanDrafts(user, note).map(({ key, draft }) => (
        <div key={key} className="note-recovery">
          <strong>Unsaved writing from a removed paragraph</strong>
          <p>{draft.text}</p>
          <button
            className="secondary"
            disabled={busy || !!note.archived_at}
            onClick={() =>
              restore(
                {
                  text: draft.text,
                  kind: draft.kind ?? "text",
                  inline: draft.inline,
                },
                key,
              )
            }
          >
            Recover as a new paragraph
          </button>{" "}
          <button
            className="secondary"
            onClick={() => {
              writeDraft(key, null);
              refresh((value) => value + 1);
            }}
          >
            Discard recovered edit
          </button>
        </div>
      ))}
    </>
  );
}
