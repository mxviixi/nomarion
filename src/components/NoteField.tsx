import { NoteRichText, NoteFormattedText } from "./NoteRichText";
import type { NoteContent } from "../lib/noteFormatting";
import { useEffect, useState } from "react";
import { useNoteField } from "../lib/useNoteField";
import {
  draftKey,
  noteTitle,
  type Note,
  type NoteBlock,
  type NotesService,
} from "../lib/notes";

type Props = {
  note: Note;
  block?: NoteBlock;
  user: string;
  service: NotesService;
  onSaved: (note: Note) => void;
  onContinue?: (kind: NoteBlock["kind"], after?: string) => void;
  number?: number;
  busy?: boolean;
  onCheck?: (checked: boolean) => void;
  savedMessage?: string;
};
export function NoteField({
  note,
  block,
  user,
  service,
  onSaved,
  onContinue,
  number,
  busy,
  onCheck,
  savedMessage = "Saved to household",
}: Props) {
  const field = useNoteField({
    note,
    block,
    service,
    onSaved,
    draftKey: draftKey(user, note.household_id, note.id, block?.id ?? "title"),
  });
  const [resolution, setResolution] = useState("");
  const [richResolution, setRichResolution] = useState<NoteContent>({
    text: "",
    kind: "text",
  });
  const remote = block
    ? field.conflict?.blocks.find((b) => b.id === block.id)
    : undefined;
  const deleted = !!block && !!field.conflict && !remote;
  useEffect(() => {
    if (field.conflict) {
      setResolution(field.text);
      if (field.content) setRichResolution(field.content);
    }
  }, [field.conflict]);
  const label = block
    ? block.kind === "check"
      ? "Checklist item"
      : block.kind === "bullet"
        ? "List item"
        : "Paragraph"
    : "Note title";
  return (
    <div className={`note-field ${block ? "" : "note-title-field"}`}>
      {field.recovery && (
        <div className="note-recovery">
          <strong>Recover an unsaved edit?</strong>
          <p>{field.recovery.text.slice(0, 200)}</p>
          <button className="secondary" onClick={field.recover}>
            Recover edit
          </button>{" "}
          <button className="secondary" onClick={field.discard}>
            Discard recovered edit
          </button>
        </div>
      )}
      {block ? (
        <div className="note-edit-row">
          {field.content?.kind === "check" && (
            <input
              className="note-checkbox"
              type="checkbox"
              aria-label={`Complete ${field.text || "item"}`}
              checked={block.checked}
              disabled={busy || !!note.archived_at}
              onChange={(event) => {
                const checked = event.target.checked;
                void field.flush().then((ok) => {
                  if (ok) onCheck?.(checked);
                });
              }}
            />
          )}
          <NoteRichText
            label={label}
            readOnly={!!note.archived_at}
            value={field.content!}
            number={number}
            onChange={field.changeContent}
            onBlur={() => {
              void field.flush();
            }}
            onContinue={() => {
              if (!field.text.trim()) void field.endList();
              else
                void field.flush().then((ok) => {
                  if (ok)
                    onContinue?.(
                      field.content!.kind.startsWith("heading")
                        ? "text"
                        : field.content!.kind,
                      block.id,
                    );
                });
            }}
          />
        </div>
      ) : (
        <input
          className="note-title-input"
          aria-label={label}
          readOnly={!!note.archived_at}
          placeholder={noteTitle(note)}
          maxLength={200}
          value={field.text}
          onChange={(event) => field.change(event.target.value)}
          onBlur={() => {
            void field.flush();
          }}
        />
      )}
      {block && !field.conflict && (
        <NoteLinks
          text={field.text}
          inlineLinks={field.content?.inline?.flatMap((run) =>
            run.href ? [run.href] : [],
          )}
        />
      )}
      {!field.conflict && (
        <small className="note-save-state" role="status" aria-live="polite">
          {field.status === "Saved" ? savedMessage : field.status}
        </small>
      )}
      {field.storageWarning && (
        <p className="notice" role="alert">
          This browser couldn’t keep a recovery draft. Keep this page open until
          saved.
        </p>
      )}
      {field.error && (
        <div className="note-field-error" role="alert">
          <span>{field.error}</span>{" "}
          <button
            className="secondary"
            onClick={() => {
              void field.flush();
            }}
          >
            Retry saving
          </button>
        </div>
      )}
      {field.conflict && (
        <section
          className="note-conflict"
          aria-label="Resolve concurrent edit"
          role="alert"
        >
          <strong>
            {field.conflict.archived_at
              ? "This note was archived while you were editing."
              : deleted
                ? "This paragraph was removed while you were editing."
                : "Someone else edited this part of the note."}
          </strong>
          <p>Your writing is preserved above.</p>
          {!deleted && !field.conflict.archived_at && (
            <>
              <label>
                Latest shared version
                {block && remote ? (
                  <div className="note-history-text">
                    <NoteFormattedText value={remote} />
                  </div>
                ) : (
                  <textarea readOnly value={field.conflict.title} />
                )}
              </label>
              <label>
                Version to save
                {block ? (
                  <NoteRichText
                    label="Resolved paragraph"
                    value={richResolution}
                    onChange={setRichResolution}
                  />
                ) : (
                  <textarea
                    value={resolution}
                    maxLength={block ? 10000 : 200}
                    onChange={(event) => setResolution(event.target.value)}
                  />
                )}
              </label>
              <button
                onClick={() =>
                  block
                    ? field.resolveContent(richResolution)
                    : field.resolve(resolution)
                }
              >
                Save resolved version
              </button>
            </>
          )}
          <button className="secondary" onClick={field.useLatest}>
            Use latest shared version
          </button>
          <button
            className="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(field.text).catch(() => {});
            }}
          >
            Copy my text
          </button>
        </section>
      )}
    </div>
  );
}

function NoteLinks({
  text,
  inlineLinks = [],
}: {
  text: string;
  inlineLinks?: string[];
}) {
  const links = [
    ...new Set([
      ...inlineLinks,
      ...(text.match(/https?:\/\/[^\s<>"']+/g) ?? []),
    ]),
  ].slice(0, 8);
  return links.length ? (
    <div className="note-links" aria-label="Links in this paragraph">
      {links.map((link) => (
        <a key={link} href={link} target="_blank" rel="noopener noreferrer">
          {link}
        </a>
      ))}
    </div>
  ) : null;
}
