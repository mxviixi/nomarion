import { useState } from "react";
import { Link } from "react-router-dom";
import { Pin } from "lucide-react";
import { noteTitle, type Note, type NoteBlock } from "../lib/notes";
import { relativeTime } from "../lib/noteDisplay";

export function NoteRow({
  note,
  active,
  basePath,
  memberName,
  busy,
  onCheck,
}: {
  note: Note;
  active: boolean;
  basePath: string;
  memberName: (id: string) => string;
  busy: boolean;
  onCheck: (block: NoteBlock, checked: boolean) => void;
}) {
  const [previewIds] = useState(() =>
    note.blocks
      .filter((b) => b.kind === "check" && !b.checked)
      .slice(0, 3)
      .map((b) => b.id),
  );
  const preview =
    note.pinned_at && !note.archived_at
      ? previewIds
          .map((id) => note.blocks.find((b) => b.id === id))
          .filter((b): b is NoteBlock => !!b && b.kind === "check")
      : [];
  return (
    <article className={`note-row ${active ? "active" : ""}`}>
      <Link
        className="note-row-link"
        to={`${basePath}/${note.id}`}
        aria-current={active ? "page" : undefined}
      >
        <span className="note-row-title">
          {note.pinned_at && <Pin size={13} aria-label="Pinned for everyone" />}
          {noteTitle(note)}
        </span>
        <span className="note-row-preview">
          {note.blocks
            .find((b) => b.kind !== "check" && b.text.trim())
            ?.text.slice(0, 100)}
        </span>
        <span className="note-row-meta">
          {memberName(note.updated_by)} · {relativeTime(note.updated_at)}
        </span>
      </Link>
      {preview.length > 0 && (
        <div className="note-inline-checks">
          {preview.map((block) => (
            <label key={block.id}>
              <input
                type="checkbox"
                checked={block.checked}
                disabled={busy}
                onChange={(event) => onCheck(block, event.target.checked)}
              />
              <span className={block.checked ? "is-complete" : ""}>
                {block.text || "Untitled item"}
              </span>
            </label>
          ))}
          <Link to={`${basePath}/${note.id}`}>
            Open note
            {note.blocks.filter(
              (b) =>
                b.kind === "check" && !b.checked && !previewIds.includes(b.id),
            ).length > 0
              ? ` · ${note.blocks.filter((b) => b.kind === "check" && !b.checked && !previewIds.includes(b.id)).length} more`
              : ""}
          </Link>
        </div>
      )}
    </article>
  );
}
