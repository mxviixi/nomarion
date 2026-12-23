import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useHouseholds } from "../lib/households";
export function InvitePage() {
  const { token } = useParams();
  const { setCurrentId } = useHouseholds();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState(
    "Accept this invitation to add the household to your account.",
  );
  async function join() {
    if (!token || busy) return;
    setBusy(true);
    const { data, error } = await supabase!.rpc("accept_household_invite", {
      raw_token: token,
    });
    if (error) setMessage(error.message);
    else {
      setCurrentId(data as string);
      sessionStorage.removeItem("nomarion-return-to");
      setDone(true);
      setMessage("The household is now part of your account.");
    }
    setBusy(false);
  }
  return (
    <main className="invite-card">
      <p className="eyebrow">HOUSEHOLD INVITATION</p>
      <h1>{done ? "Welcome home" : "You’ve been invited."}</h1>
      <p>{message}</p>
      {done ? (
        <Link to="/">Open household</Link>
      ) : (
        <button className="primary" onClick={() => void join()} disabled={busy}>
          {busy ? "Joining…" : "Join household"}
        </button>
      )}
    </main>
  );
}
