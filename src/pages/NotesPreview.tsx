import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FileText, Grid2X2, MessageCircle, MoreHorizontal } from "lucide-react";
import { ThemeToggle } from "../components/ThemeToggle";
import { BrandMark } from "../components/BrandMark";
import {
  createNotesPreviewService,
  previewHousehold,
  previewUser,
} from "../lib/notesPreview";
import { NotesWorkspace } from "./NotesPage";
import { useOptionalLocalDemo } from "../lib/localDemo";

export function NotesPreview() {
  const fallback = useMemo(createNotesPreviewService, []);
  const demo = useOptionalLocalDemo();
  const preview = demo?.notes ?? fallback;
  const [offline, setOffline] = useState(false);
  const { noteId } = useParams();
  return (
    <div
      className={demo ? "notes-preview-embedded" : "shell notes-preview-shell"}
    >
      {!demo && (
        <aside>
          <Link to="/local/notes" className="logo">
            <BrandMark className="small" />
            <span>Nomarion</span>
          </Link>
          <div className="household-identity">
            <span>Household</span>
            <strong>Maple household</strong>
          </div>
          <nav>
            <span>
              <Grid2X2 />
              Apps
            </span>
            <Link className="active notes-nav-link" to="/local/notes">
              <FileText />
              Notes
            </Link>
            <span>
              <MessageCircle />
              Assistant
            </span>
          </nav>
          <div className="aside-actions">
            <ThemeToggle />
          </div>
        </aside>
      )}
      <div className={demo ? undefined : "content"}>
        {!demo && (
          <div className="notes-preview-controls">
            <span>Local preview · fictional household</span>
            <label>
              <input
                type="checkbox"
                checked={offline}
                onChange={(event) => {
                  setOffline(event.target.checked);
                  preview.setOffline(event.target.checked);
                }}
              />{" "}
              Simulate save failure
            </label>
            <button
              className="secondary"
              disabled={!noteId || noteId === "new"}
              onClick={() => preview.editAsPartner(noteId!)}
            >
              Partner edits paragraph
            </button>
            <ThemeToggle compact />
          </div>
        )}
        <NotesWorkspace
          household={previewHousehold}
          householdName="Maple household"
          user={previewUser}
          service={preview.service}
          memberName={(id) => (id === previewUser ? "Alex" : "Sam")}
          basePath="/local/notes"
          savedMessage={demo ? "Saved for this demo session" : undefined}
        />
      </div>
      {!demo && (
        <nav className="bottom-nav">
          <span>
            <Grid2X2 />
            Apps
          </span>
          <Link to="/local/notes" className="active notes-nav-link">
            <FileText />
            Notes
          </Link>
          <span>
            <MessageCircle />
            Assistant
          </span>
          <span>
            <MoreHorizontal />
            More
          </span>
        </nav>
      )}
    </div>
  );
}
