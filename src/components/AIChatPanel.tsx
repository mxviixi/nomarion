import { useEffect, useRef, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useHouseholds } from "../lib/households";
import { AIChat } from "./AIChat";
export function AIChatPanel() {
  const { current } = useHouseholds();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  useEffect(() => {
    setOpen(false);
  }, [current?.id, location.pathname]);
  if (
    !current ||
    location.pathname.startsWith("/ai") ||
    location.pathname.startsWith("/notes")
  )
    return null;
  const focus =
    location.pathname.match(
      /^\/apps\/(finance|home|health|travel|design)/,
    )?.[1] ?? "household";
  return (
    <>
      <button className="ai-launcher" onClick={() => setOpen(true)}>
        <MessageCircle size={20} /> Ask Nomarion
      </button>
      <dialog
        ref={dialog}
        className="ai-dialog"
        aria-label="Ask Nomarion"
        onClose={() => setOpen(false)}
      >
        <header>
          <button
            className="secondary ai-close"
            onClick={() => setOpen(false)}
            aria-label="Close assistant"
          >
            <X />
          </button>
        </header>
        {open && (
          <AIChat
            key={current.id}
            household={current.id}
            householdName={current.name}
            focus={focus}
          />
        )}
      </dialog>
    </>
  );
}
