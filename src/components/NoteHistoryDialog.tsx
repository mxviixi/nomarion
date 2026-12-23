import { NoteFormattedText } from "./NoteRichText";
import { numberedPosition } from "../lib/noteFormatting";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { groupHistory } from "../lib/noteDisplay";
import { noteTitle, type NoteRevision } from "../lib/notes";
type Props = {
  history: NoteRevision[] | null;
  historyLoading: boolean;
  historyError: string;
  memberName: (id: string) => string;
  disabled: boolean;
  onClose: () => void;
  onRestore: (revision: number) => void;
};
export function NoteHistoryDialog({
  history,
  historyLoading,
  historyError,
  memberName,
  disabled,
  onClose,
  onRestore,
}: Props) {
  const historyDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (history !== null) historyDialog.current?.showModal();
    else historyDialog.current?.close();
  }, [history !== null]);
  return (
    <dialog
      ref={historyDialog}
      className="note-history-dialog"
      aria-labelledby="note-history-title"
      onCancel={onClose}
    >
      <header>
        <h2 id="note-history-title">Version history</h2>
        <button
          className="notes-icon-button"
          aria-label="Close history"
          onClick={onClose}
        >
          <X />
        </button>
      </header>
      <p className="note-muted">
        Latest 50 saved revisions. Restoring creates a new version.
      </p>
      {historyLoading && <p role="status">Loading history…</p>}
      {historyError && <p role="alert">{historyError}</p>}
      {groupHistory(history ?? []).map((group) => (
        <details key={group[0].revision} className="note-history-session">
          <summary>
            {memberName(group[0].actor_id)} ·{" "}
            {new Date(group[0].created_at).toLocaleString()} · {group.length}{" "}
            {group.length === 1 ? "save" : "saves"}
          </summary>
          {group.map((revision) => (
            <section key={revision.revision}>
              <strong>
                Version {revision.revision} · {noteTitle(revision.snapshot)}
              </strong>
              <div className="note-history-text">
                {revision.snapshot.blocks.map((block, index) => (
                  <div
                    className={`note-history-block note-kind-${block.kind}`}
                    key={block.id}
                  >
                    {block.kind === "check"
                      ? block.checked
                        ? "☑ "
                        : "☐ "
                      : block.kind === "bullet"
                        ? "• "
                        : block.kind === "number"
                          ? `${numberedPosition(revision.snapshot.blocks, index)}. `
                          : ""}
                    <NoteFormattedText value={block} />
                  </div>
                ))}
              </div>
              <button
                className="secondary"
                disabled={disabled}
                onClick={() => onRestore(revision.revision)}
              >
                Restore this version
              </button>
            </section>
          ))}
        </details>
      ))}
    </dialog>
  );
}
